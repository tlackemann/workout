import { pause as pauseNavigation, resume as resumeNavigation } from '@noriginmedia/norigin-spatial-navigation';
import { useCallback, useEffect, useState } from 'react';
import type { StretchMenuAction, StretchState } from '../../../core/stretch/state.ts';
import type { StretchSessionDto } from '../../app/api.ts';
import { useRouter } from '../../app/router.tsx';
import { paths } from '../../app/routes.ts';
import { useWakeLock } from '../../app/useWakeLock.ts';
import { unlockAudio } from '../../audio/cues.ts';
import { Centered } from '../../components/Screen.tsx';
import { SheetTouch } from '../../components/TouchControls.tsx';
import type { RemoteAction } from '../../input/keymap.ts';
import { useRemoteKeys } from '../../input/useRemoteKeys.ts';
import { ConfirmEnd, PauseMenu } from '../player/Overlays.tsx';
import { useBackGuard } from '../player/useBackGuard.ts';
import { STRETCH_END_COPY, stretchMenuItems, stretchNotice } from './stretchMenu.ts';
import { StretchView, type StretchControls } from './StretchView.tsx';
import { useStretchCues } from './useStretchCues.ts';
import { useStretchSession } from './useStretchSession.ts';

const wrap = (i: number, n: number) => (n === 0 ? 0 : (i + n) % n);
const FINISHED = ['completed', 'ended_early'];

export function StretchPlayer(props: { readonly id: string }) {
  const { navigate } = useRouter();
  const onFinished = useCallback(
    (dto: StretchSessionDto) => navigate(FINISHED.includes(dto.status) ? paths.stretchDone(dto.id) : paths.home(), { replace: true }),
    [navigate],
  );
  const { state, dispatch, status, error, saveStatus, now } = useStretchSession(props.id, onFinished);
  const [menuIndex, setMenuIndex] = useState(0);
  const [endSelected, setEndSelected] = useState(false);

  useEffect(() => {
    pauseNavigation();
    return () => resumeNavigation();
  }, []);

  useEffect(() => {
    if (status === 'gone') navigate(paths.home(), { replace: true });
  }, [status, navigate]);

  useEffect(() => {
    setMenuIndex(0);
    setEndSelected(false);
  }, [state?.overlay]);

  const running = status === 'ready' && state?.phase !== 'done';
  useStretchCues(state);
  useBackGuard(
    useCallback(() => dispatch({ type: 'BACK', now: Date.now() }), [dispatch]),
    running,
  );
  const keepAwake = useWakeLock(running);

  /** Keys and the phone's on-screen controls both go through these (as in the lifting player). */
  function intent<Args extends readonly unknown[]>(run: (at: number, ...args: Args) => void) {
    return (...args: Args) => {
      if (!state || state.phase === 'done') return;
      unlockAudio();
      keepAwake();
      run(Date.now(), ...args);
    };
  }

  const controls: StretchControls = {
    primary: intent((at) => dispatch({ type: 'OK', now: at })),
    back: intent((at) => dispatch({ type: 'BACK', now: at })),
    pickMenu: intent((at, action: StretchMenuAction) => dispatch({ type: 'MENU', action, now: at })),
    chooseEnd: intent((at, end: boolean) => dispatch({ type: 'MENU', action: end ? 'confirmEnd' : 'cancel', now: at })),
  };

  function onMenu(s: StretchState, action: RemoteAction) {
    const items = stretchMenuItems(s);
    if (action === 'UP' || action === 'DOWN') setMenuIndex((i) => wrap(i + (action === 'DOWN' ? 1 : -1), items.length));
    else if (action === 'OK') controls.pickMenu(items[menuIndex]?.action ?? 'resume');
    else if (action === 'BACK' || action === 'PLAYPAUSE') controls.back();
  }

  function onConfirm(action: RemoteAction) {
    if (action === 'LEFT' || action === 'RIGHT' || action === 'UP' || action === 'DOWN') setEndSelected((v) => !v);
    else if (action === 'OK') controls.chooseEnd(endSelected);
    else if (action === 'BACK') controls.back();
  }

  const goHome = () => navigate(paths.home(), { replace: true });

  useRemoteKeys((action) => {
    if (!state) {
      // Loading or failed: Back is the only way out.
      if (action === 'BACK') goHome();
      return;
    }
    switch (state.overlay) {
      case 'none':
        if (action === 'OK') controls.primary();
        else if (action === 'BACK' || action === 'PLAYPAUSE') controls.back();
        return;
      case 'menu':
        return onMenu(state, action);
      case 'confirmEnd':
        return onConfirm(action);
    }
  });

  if (status === 'error') {
    return (
      <Centered>
        <p className="font-display text-[4rem] font-semibold">Couldn’t load this stretch session</p>
        <p className="text-dim">{error}</p>
        <p className="text-faint phone:hidden">Press BACK to go home.</p>
        <SheetTouch label="Back to Home" onPress={goHome} testId="player-home" />
      </Centered>
    );
  }
  if (!state) return <Centered><p className="text-dim">Loading stretches…</p></Centered>;
  if (state.phase === 'done') {
    return (
      <Centered>
        <p className="font-display text-[6rem] font-bold uppercase text-stretch">Stretch complete</p>
        <p className="text-dim">{saveStatus === 'offline' ? 'Waiting for the server to save…' : 'Saving…'}</p>
      </Centered>
    );
  }

  return (
    <>
      <StretchView state={state} now={now} offline={saveStatus === 'offline'} controls={controls} />
      {state.overlay === 'menu' && (
        <PauseMenu items={stretchMenuItems(state)} index={menuIndex} notice={stretchNotice(state.notice)} onPick={controls.pickMenu} onDismiss={controls.back} />
      )}
      {state.overlay === 'confirmEnd' && (
        <ConfirmEnd endSelected={endSelected} copy={STRETCH_END_COPY} onChoose={controls.chooseEnd} onDismiss={controls.back} />
      )}
    </>
  );
}
