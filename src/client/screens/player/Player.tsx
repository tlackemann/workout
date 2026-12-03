import { pause as pauseNavigation, resume as resumeNavigation } from '@noriginmedia/norigin-spatial-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadOptions, step } from '../../../core/loads.ts';
import type { PlanItem } from '../../../core/plan.ts';
import { actionItemIndex } from '../../../core/session/cursor.ts';
import { currentItem } from '../../../core/session/selectors.ts';
import type { MenuAction, SessionState } from '../../../core/session/types.ts';
import { api } from '../../app/api.ts';
import { useAppData } from '../../app/AppData.tsx';
import { useRouter } from '../../app/router.tsx';
import { paths } from '../../app/routes.ts';
import { useWakeLock } from '../../app/useWakeLock.ts';
import { unlockAudio } from '../../audio/cues.ts';
import { Centered } from '../../components/Screen.tsx';
import { SheetTouch } from '../../components/TouchControls.tsx';
import type { RemoteAction } from '../../input/keymap.ts';
import { useRemoteKeys } from '../../input/useRemoteKeys.ts';
import { menuItems } from './menuItems.ts';
import { ConfirmEnd, PauseMenu, SwapPicker, workoutNotice } from './Overlays.tsx';
import { PlayerView, type PlayerControls } from './PlayerView.tsx';
import { useBackGuard } from './useBackGuard.ts';
import { useCueAudio } from './useCueAudio.ts';
import { usePlayerSession } from './usePlayerSession.ts';

/** Held ◀▶ repeats fast; one weight step per this many ms keeps it controllable. */
const REPEAT_STEP_MS = 120;

interface Alternatives {
  readonly data: readonly PlanItem[] | null;
  readonly error: string | null;
}

const wrap = (i: number, n: number) => (n === 0 ? 0 : (i + n) % n);

function useAlternatives(id: string, state: SessionState | null): Alternatives {
  // During the changeover rest, Swap targets the upcoming exercise (what's on screen).
  const position = state?.overlay === 'swap' ? state.plan.items[actionItemIndex(state)]?.position : undefined;
  const [alts, setAlts] = useState<Alternatives>({ data: null, error: null });
  useEffect(() => {
    if (position === undefined) return undefined;
    let cancelled = false;
    setAlts({ data: null, error: null });
    api
      .alternatives(id, position)
      .then((data) => !cancelled && setAlts({ data, error: null }))
      .catch((err: unknown) => !cancelled && setAlts({ data: null, error: err instanceof Error ? err.message : 'Could not load alternatives' }));
    return () => {
      cancelled = true;
    };
  }, [id, position]);
  return alts;
}

export function Player(props: { readonly id: string }) {
  const { navigate } = useRouter();
  const { library, settings } = useAppData();
  const onFinished = useCallback(() => navigate(paths.summary(props.id), { replace: true }), [navigate, props.id]);
  const { state, dispatch, status, error, saveStatus, now } = usePlayerSession(props.id, onFinished);
  const [menuIndex, setMenuIndex] = useState(0);
  const [swapIndex, setSwapIndex] = useState(0);
  const [endSelected, setEndSelected] = useState(false);
  const lastStep = useRef(0);
  const alternatives = useAlternatives(props.id, state);

  useEffect(() => {
    pauseNavigation();
    return () => resumeNavigation();
  }, []);

  useEffect(() => {
    if (status === 'gone') navigate(paths.home(), { replace: true });
  }, [status, navigate]);

  useEffect(() => {
    setMenuIndex(0);
    setSwapIndex(0);
    setEndSelected(false);
  }, [state?.overlay]);

  const running = status === 'ready' && state?.phase !== 'done';
  useCueAudio(state);
  useBackGuard(
    useCallback(() => dispatch({ type: 'BACK', now: Date.now() }), [dispatch]),
    running,
  );
  const keepAwake = useWakeLock(running);

  function stepLoad(s: SessionState, direction: 1 | -1, repeat: boolean, at: number) {
    if (repeat && at - lastStep.current < REPEAT_STEP_MS) return;
    lastStep.current = at;
    const item = currentItem(s);
    const exercise = item && library.get(item.exerciseId);
    if (!exercise || exercise.load.type === 'bodyweight') return;
    const current = s.phase === 'rest' && s.draft ? s.draft.load : s.load;
    dispatch({ type: 'SET_LOAD', load: step(current, direction, loadOptions(exercise, settings)), now: at });
  }

  /**
   * What the player can be told to do. The remote's keys and the phone's on-screen controls both
   * go through these, so a tap can never behave differently from the key it stands in for.
   * Each one is also a user gesture: sound is unlocked and the screen lock is renewed on the way.
   */
  function intent<Args extends readonly unknown[]>(run: (s: SessionState, at: number, ...args: Args) => void) {
    return (...args: Args) => {
      if (!state || state.phase === 'done') return;
      unlockAudio();
      keepAwake();
      run(state, Date.now(), ...args);
    };
  }

  const controls: PlayerControls = {
    primary: intent((_s, at) => dispatch({ type: 'OK', now: at })),
    back: intent((_s, at) => dispatch({ type: 'BACK', now: at })),
    stepLoad: intent((s, at, direction: 1 | -1, repeat = false) => stepLoad(s, direction, repeat, at)),
    stepReps: intent((s, at, delta: 1 | -1) => {
      if (s.phase === 'rest') dispatch({ type: 'ADJ_REPS', delta, now: at });
    }),
    pickMenu: intent((_s, at, action: MenuAction) => dispatch({ type: 'MENU', action, now: at })),
    pickSwap: intent((_s, at, item: PlanItem) => dispatch({ type: 'SWAP_APPLY', item, now: at })),
    chooseEnd: intent((_s, at, end: boolean) => dispatch({ type: 'MENU', action: end ? 'confirmEnd' : 'cancel', now: at })),
  };

  const isArrow = (action: RemoteAction) => action === 'LEFT' || action === 'RIGHT' || action === 'UP' || action === 'DOWN';
  const moveBy = (action: RemoteAction) => (action === 'DOWN' ? 1 : -1);

  function onMain(s: SessionState, action: RemoteAction, repeat: boolean) {
    if (action === 'OK') controls.primary();
    else if (action === 'BACK' || action === 'PLAYPAUSE') controls.back();
    else if (action === 'LEFT' || action === 'RIGHT') controls.stepLoad(action === 'RIGHT' ? 1 : -1, repeat);
    else if (s.phase === 'rest') controls.stepReps(action === 'UP' ? 1 : -1);
  }

  function onMenu(s: SessionState, action: RemoteAction) {
    const items = menuItems(s);
    if (action === 'UP' || action === 'DOWN') setMenuIndex((i) => wrap(i + moveBy(action), items.length));
    else if (action === 'OK') controls.pickMenu(items[menuIndex]?.action ?? 'resume');
    else if (action === 'BACK' || action === 'PLAYPAUSE') controls.back();
  }

  function onSwap(action: RemoteAction) {
    const list = alternatives.data ?? [];
    const picked = list[swapIndex];
    if (action === 'UP' || action === 'DOWN') setSwapIndex((i) => wrap(i + moveBy(action), list.length));
    else if (action === 'OK' && picked) controls.pickSwap(picked);
    else if (action === 'BACK') controls.back();
  }

  function onConfirm(action: RemoteAction) {
    if (isArrow(action)) setEndSelected((v) => !v);
    else if (action === 'OK') controls.chooseEnd(endSelected);
    else if (action === 'BACK') controls.back();
  }

  const goHome = () => navigate(paths.home(), { replace: true });

  useRemoteKeys((action, { repeat }) => {
    if (!state) {
      // Loading or failed: Back is the only way out.
      if (action === 'BACK') goHome();
      return;
    }
    switch (state.overlay) {
      case 'none':
        return onMain(state, action, repeat);
      case 'menu':
        return onMenu(state, action);
      case 'swap':
        return onSwap(action);
      case 'confirmEnd':
        return onConfirm(action);
    }
  });

  if (status === 'error') {
    return (
      <Centered>
        <p className="font-display text-[4rem] font-semibold">Couldn’t load this workout</p>
        <p className="text-dim">{error}</p>
        <p className="text-faint phone:hidden">Press BACK to go home.</p>
        <SheetTouch label="Back to Home" onPress={goHome} testId="player-home" />
      </Centered>
    );
  }
  if (!state) return <Centered><p className="text-dim">Loading workout…</p></Centered>;
  if (state.phase === 'done') {
    return (
      <Centered>
        <p className="font-display text-[6rem] font-bold uppercase text-good">Workout complete</p>
        <p className="text-dim">{saveStatus === 'offline' ? 'Waiting for the server to save…' : 'Saving…'}</p>
      </Centered>
    );
  }

  return (
    <>
      <PlayerView state={state} now={now} saving={saveStatus} controls={controls} />
      {state.overlay === 'menu' && (
        <PauseMenu items={menuItems(state)} index={menuIndex} notice={workoutNotice(state.notice)} onPick={controls.pickMenu} onDismiss={controls.back} />
      )}
      {state.overlay === 'swap' && (
        <SwapPicker alternatives={alternatives.data} error={alternatives.error} index={swapIndex} onPick={controls.pickSwap} onBack={controls.back} />
      )}
      {state.overlay === 'confirmEnd' && <ConfirmEnd endSelected={endSelected} onChoose={controls.chooseEnd} onDismiss={controls.back} />}
    </>
  );
}
