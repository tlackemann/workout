import type { ExerciseDef } from '../../../core/library/schema.ts';
import type { PlanItem, PlanSet } from '../../../core/plan.ts';
import { completedSets, currentItem, currentSet, elapsedMs, phaseLengthMs, remainingMs, totalSets, upNext } from '../../../core/session/selectors.ts';
import type { MenuAction, Phase, SessionState } from '../../../core/session/types.ts';
import { DAY_LABELS } from '../../../core/days.ts';
import { useAppData } from '../../app/AppData.tsx';
import { ExerciseDemo } from '../../components/ExerciseDemo.tsx';
import { KeyLegend, type LegendItem } from '../../components/KeyLegend.tsx';
import { loadHint } from '../../components/LoadInfo.tsx';
import { MuscleMap } from '../../components/MuscleMap.tsx';
import { Clock } from '../../components/Screen.tsx';
import { TimerRing } from '../../components/TimerRing.tsx';
import { MenuTouch, PrimaryTouch, StepTouch, type TouchTone } from '../../components/TouchControls.tsx';
import { cx } from '../../lib/cx.ts';
import { formatClock, formatLoad, formatWeight } from '../../lib/format.ts';

const PHASE: Record<Phase, { label: string; text: string; bg: string }> = {
  intro: { label: 'Get ready', text: 'text-ready', bg: 'bg-ready' },
  work: { label: 'Work', text: 'text-work', bg: 'bg-work' },
  rest: { label: 'Rest', text: 'text-rest', bg: 'bg-rest' },
  done: { label: 'Done', text: 'text-good', bg: 'bg-good' },
};

/**
 * Everything the player can be told to do. The remote's keys and the phone's on-screen
 * controls both call these (see Player.tsx), so they can't drift apart.
 */
export interface PlayerControls {
  /** OK: start now / set done / start the next set. */
  readonly primary: () => void;
  /** BACK: open the pause menu, or step back out of an overlay. */
  readonly back: () => void;
  /** ◀ ▶: the next lighter or heavier loadable weight. */
  readonly stepLoad: (direction: 1 | -1, repeat?: boolean) => void;
  /** ▲ ▼ while resting: the reps actually done. */
  readonly stepReps: (delta: 1 | -1) => void;
  readonly pickMenu: (action: MenuAction) => void;
  readonly pickSwap: (item: PlanItem) => void;
  readonly chooseEnd: (end: boolean) => void;
}

/** The phone's big button, per phase: the label the remote legend gives OK. */
const PRIMARY: Record<Phase, { readonly label: string; readonly tone: TouchTone }> = {
  intro: { label: 'Start now', tone: 'ready' },
  work: { label: 'Set done', tone: 'work' },
  rest: { label: 'Start next set', tone: 'rest' },
  done: { label: 'Done', tone: 'work' },
};

function setLabel(item: PlanItem, setIndex: number): string {
  const set = item.sets[setIndex];
  if (!set) return '';
  if (set.kind === 'warmup') return 'Warm-up';
  const workingIndex = item.sets.slice(0, setIndex + 1).filter((s) => s.kind === 'working').length;
  return `Set ${workingIndex} of ${item.workingSets}`;
}

function repsLabel(item: PlanItem, set: PlanSet): string {
  return item.amrap && set.kind === 'working' ? `${set.targetReps}+` : `${set.targetReps}`;
}

function SetPips(props: { readonly state: SessionState; readonly item: PlanItem; readonly itemIndex: number }) {
  const { state, item } = props;
  const isDone = (i: number) => state.logs.some((l) => l.position === item.position && l.setIndex === i);
  const isSkipped = (i: number) => state.skipped.some((s) => s.position === item.position && s.setIndex === i);
  const isCurrent = (i: number) => state.cursor.item === props.itemIndex && state.cursor.set === i;
  const phase = PHASE[state.phase];
  return (
    <div className="flex items-center gap-3" data-testid="set-pips">
      {item.sets.map((set, i) => (
        <span
          key={i}
          className={cx(
            'inline-block border-4',
            set.kind === 'warmup' ? 'h-5 w-5 rounded-md' : 'h-8 w-8 rounded-full',
            isDone(i) && `${phase.bg} border-transparent`,
            isSkipped(i) && 'border-line opacity-40',
            isCurrent(i) && !isDone(i) && 'border-text',
            !isDone(i) && !isSkipped(i) && !isCurrent(i) && 'border-line',
          )}
        />
      ))}
    </div>
  );
}

/**
 * A value with − / + on either side in phone mode (a full-width row: thumbs, not a D-pad).
 * On the TV the buttons don't render and the row is exactly the text it always was.
 */
const STEPPER_ROW = 'phone:flex phone:basis-full phone:items-center phone:justify-between phone:gap-4';

function Target(props: {
  readonly exercise: ExerciseDef;
  readonly item: PlanItem;
  readonly setIndex: number;
  readonly load: number;
  readonly controls: PlayerControls;
}) {
  const { settings } = useAppData();
  const set = props.item.sets[props.setIndex];
  if (!set) return null;
  const hint = loadHint(props.exercise, props.load, settings);
  const last = props.item.lastLoad;
  const adjustable = props.exercise.load.type !== 'bodyweight';
  return (
    // In phone mode the parts lay out in the row around the timer: set and reps beside it, weight below.
    <div data-testid="target" className="phone:contents">
      <div className="phone:min-w-0 phone:flex-1">
        <div className="text-[2rem] font-medium text-dim">{setLabel(props.item, props.setIndex)}</div>
        <div className="tabular font-display text-[5.5rem] font-bold leading-none">
          {repsLabel(props.item, set)} <span className="text-[2.5rem] font-medium text-dim">reps</span>
        </div>
      </div>
      <div className={cx('tabular font-display text-[3.75rem] font-semibold leading-tight', STEPPER_ROW, !adjustable && 'phone:justify-center')} data-testid="load">
        {adjustable && <StepTouch direction={-1} label="Less weight" onStep={() => props.controls.stepLoad(-1)} testId="touch-load-less" />}
        <span>{formatLoad(props.load, props.exercise.load)}</span>
        {adjustable && <StepTouch direction={1} label="More weight" onStep={() => props.controls.stepLoad(1)} testId="touch-load-more" />}
      </div>
      {hint && <div className="text-[1.875rem] text-dim phone:basis-full phone:text-center">{hint}</div>}
      {last !== null && last !== props.load && set.kind === 'working' && adjustable && (
        <div className="text-[1.5rem] text-faint phone:basis-full phone:text-center phone:text-[1.75rem]">Last time {formatWeight(last)}</div>
      )}
    </div>
  );
}

function LogPanel(props: { readonly state: SessionState; readonly exercise: ExerciseDef; readonly item: PlanItem; readonly controls: PlayerControls }) {
  const draft = props.state.draft;
  if (!draft) return null;
  const bodyweight = props.exercise.load.type === 'bodyweight';
  const { controls } = props;
  return (
    // As Target: in phone mode the label sits beside the timer and each value gets its own stepper row.
    <div data-testid="log-panel" className="phone:contents">
      <div className="text-[2rem] font-medium text-dim phone:min-w-0 phone:flex-1">Logged: {setLabel(props.item, draft.cursor.set)}</div>
      <div className={cx('flex items-baseline gap-4', STEPPER_ROW)}>
        <StepTouch direction={-1} label="Fewer reps" onStep={() => controls.stepReps(-1)} testId="touch-reps-less" />
        <span className="font-display text-[2rem] text-faint phone:hidden">▲▼</span>
        <span className="flex items-baseline gap-4">
          <span className="tabular font-display text-[5.5rem] font-bold leading-none phone:text-[4.5rem]" data-testid="log-reps">{draft.reps}</span>
          <span className="text-[2.5rem] text-dim">reps</span>
        </span>
        <StepTouch direction={1} label="More reps" onStep={() => controls.stepReps(1)} testId="touch-reps-more" />
      </div>
      {!bodyweight && (
        <div className={cx('flex items-baseline gap-4', STEPPER_ROW)}>
          <StepTouch direction={-1} label="Less weight" onStep={() => controls.stepLoad(-1)} testId="touch-load-less" />
          <span className="font-display text-[2rem] text-faint phone:hidden">◀▶</span>
          <span className="tabular font-display text-[3.75rem] font-semibold" data-testid="log-load">{formatLoad(draft.load, props.exercise.load)}</span>
          <StepTouch direction={1} label="More weight" onStep={() => controls.stepLoad(1)} testId="touch-load-more" />
        </div>
      )}
    </div>
  );
}

function UpNext(props: { readonly state: SessionState }) {
  const { library, settings } = useAppData();
  const next = upNext(props.state);
  if (!next) return <div className="text-[2rem] text-dim phone:mt-auto">Last set: nice work.</div>;
  const exercise = library.get(next.item.exerciseId);
  if (!exercise) return null;
  const hint = loadHint(exercise, next.load, settings);
  return (
    // Phone: pushed to the bottom of the rest screen, right above the button that starts it.
    <div className="rounded-[1.25rem] border-2 border-line px-8 py-5 phone:mt-auto phone:px-5 phone:py-3" data-testid="up-next">
      <div className="text-[1.75rem] font-semibold text-rest">Up next</div>
      <div className="font-display text-[3rem] font-semibold leading-tight phone:text-[2.5rem]">{exercise.name}</div>
      <div className="tabular text-[2rem] text-dim">
        {setLabel(next.item, next.setIndex)} · {repsLabel(next.item, next.set)} × {formatLoad(next.load, exercise.load)}
      </div>
      {hint && <div className="text-[1.75rem] text-dim phone:hidden">{hint}</div>}
    </div>
  );
}

function legendFor(state: SessionState, bodyweight: boolean): LegendItem[] {
  const load = bodyweight ? [] : [{ keys: '◀ ▶', label: 'Weight' }];
  if (state.phase === 'rest') return [{ keys: 'OK', label: 'Start next set' }, { keys: '▲ ▼', label: 'Reps' }, ...load, { keys: 'BACK', label: 'Menu' }];
  if (state.phase === 'intro') return [{ keys: 'OK', label: 'Start now' }, ...load, { keys: 'BACK', label: 'Menu' }];
  return [{ keys: 'OK', label: 'Set done' }, ...load, { keys: 'BACK', label: 'Menu' }];
}

export function PlayerView(props: {
  readonly state: SessionState;
  readonly now: number;
  readonly saving: string;
  readonly controls: PlayerControls;
}) {
  const { library } = useAppData();
  const { state, now, controls } = props;
  const item = currentItem(state);
  const set = currentSet(state);
  const exercise = item && library.get(item.exerciseId);
  if (!item || !set || !exercise) return null;

  const next = state.phase === 'rest' ? upNext(state) : null;
  const demoItem = next && next.item.position !== item.position ? next.item : item;
  const demo = library.get(demoItem.exerciseId) ?? exercise;
  const phase = PHASE[state.phase];
  const remaining = remainingMs(state, now);
  const length = phaseLengthMs(state);
  const progress = remaining !== null && length ? 1 - remaining / length : null;
  const timerLabel = remaining !== null ? formatClock(remaining) : formatClock(elapsedMs(state, now), false);
  const done = completedSets(state);
  const total = totalSets(state);

  return (
    // Phone: exactly one screen tall, nothing to scroll by accident (a pull-down must not reload mid-set).
    <main className="safe flex h-full flex-col phone:h-dvh phone:[touch-action:none]" data-testid="player" data-phase={state.phase}>
      <header className="flex items-baseline justify-between text-[1.75rem] phone:items-center phone:gap-3">
        <span className="font-display text-[2.5rem] font-semibold uppercase tracking-wide text-dim phone:min-w-0 phone:truncate">
          {DAY_LABELS[state.plan.day]} · <span className="phone:hidden">Exercise </span>
          {state.cursor.item + 1} of {state.plan.items.length}
        </span>
        <span className="flex items-baseline gap-8 phone:shrink-0 phone:items-center phone:gap-2">
          {props.saving === 'offline' && (
            <span className="text-ready">
              Offline<span className="phone:hidden">: saving locally</span>
            </span>
          )}
          <span className="tabular text-dim phone:hidden">{formatClock(now - state.startedAt, false)} elapsed</span>
          <span className="phone:hidden">
            <Clock />
          </span>
          <MenuTouch onPress={controls.back} />
        </span>
      </header>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
        <div className={cx('h-full rounded-full', phase.bg)} style={{ width: `${Math.round((done / Math.max(1, total)) * 100)}%` }} />
      </div>

      {/* Phone: one column. This middle part takes what the header and the button leave, and scrolls if a small screen can't hold it. */}
      <div className="mt-8 grid min-h-0 flex-1 grid-cols-[55fr_45fr] gap-12 phone:mt-4 phone:flex phone:flex-col phone:justify-between phone:gap-4 phone:overflow-y-auto phone:[touch-action:pan-y]">
        {/*
          The photo is the part that gives: it takes the spare height, up to its own 3:2 shape
          (beyond that the room goes between it and the controls, which stay by the thumb).
          While resting it steps aside for the log controls.
        */}
        <section
          className={cx(
            'flex min-h-0 flex-col gap-6 overflow-hidden phone:max-h-[calc((100vw-4rem)*2/3)] phone:min-h-[9rem] phone:flex-1',
            state.phase === 'rest' && 'phone:hidden',
          )}
        >
          <div className="relative phone:h-full">
            <ExerciseDemo exercise={demo} className="phone:aspect-auto phone:h-full" />
            <MuscleMap
              primary={demo.muscles.primary}
              secondary={demo.muscles.secondary}
              className="absolute bottom-4 right-4 h-[12rem] w-[13rem] rounded-[1rem] bg-bg/85 p-3 phone:hidden"
            />
            {demo !== exercise && (
              <span className="absolute left-4 top-4 rounded-full bg-rest px-6 py-1 text-[1.75rem] font-semibold text-bg">Up next</span>
            )}
          </div>
          <ul className="space-y-1 text-[2.25rem] phone:hidden" data-testid="cues">
            {demo.cues.map((cue) => (
              <li key={cue} className="flex gap-4">
                <span className={phase.text}>›</span>
                {cue}
              </li>
            ))}
          </ul>
        </section>

        <section className={cx('flex min-h-0 flex-col gap-6 phone:shrink-0 phone:gap-4', state.phase === 'rest' && 'phone:flex-1')}>
          <div>
            <div className={cx('font-display text-[2.75rem] font-bold uppercase tracking-[0.2em] phone:text-[2rem]', phase.text)} data-testid="phase-label">
              {phase.label}
            </div>
            <h1 className="font-display text-[5rem] font-bold leading-[0.95] phone:text-[3.75rem]" data-testid="exercise-name">
              {exercise.name}
            </h1>
            <div className="mt-4 phone:mt-3">
              <SetPips state={state} item={item} itemIndex={state.cursor.item} />
            </div>
          </div>
          <div className="flex items-center gap-10 phone:flex-wrap phone:gap-x-6 phone:gap-y-3">
            <TimerRing
              className={cx('w-[23rem] shrink-0', state.phase === 'rest' ? 'phone:w-[min(22rem,22dvh)]' : 'phone:w-[16rem]')}
              progress={progress}
              label={timerLabel}
              caption={state.phase === 'work' ? 'Set time' : 'Left'}
              colorClass={phase.text}
            />
            {state.phase === 'rest' ? (
              <LogPanel state={state} exercise={exercise} item={item} controls={controls} />
            ) : (
              <Target exercise={exercise} item={item} setIndex={state.cursor.set} load={state.load} controls={controls} />
            )}
          </div>
          {state.phase === 'rest' && <UpNext state={state} />}
        </section>
      </div>
      <PrimaryTouch label={PRIMARY[state.phase].label} tone={PRIMARY[state.phase].tone} onPress={controls.primary} />
      <div className="mt-6 phone:hidden">
        <KeyLegend items={legendFor(state, exercise.load.type === 'bodyweight')} />
      </div>
    </main>
  );
}
