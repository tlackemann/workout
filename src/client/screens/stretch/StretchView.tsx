import { MUSCLE_LABELS } from '../../../core/muscles.ts';
import { REGION_LABELS, type StretchDef } from '../../../core/stretch/schema.ts';
import { currentStep, elapsedMs, nextStep, phaseLengthMs, remainingMs, stretchCount, stretchNumber, stretchProgress } from '../../../core/stretch/selectors.ts';
import type { StretchMenuAction, StretchState } from '../../../core/stretch/state.ts';
import type { StretchStep } from '../../../core/stretch/types.ts';
import { useAppData } from '../../app/AppData.tsx';
import { ExerciseDemo, type DemoSubject } from '../../components/ExerciseDemo.tsx';
import { KeyLegend, type LegendItem } from '../../components/KeyLegend.tsx';
import { MuscleMap } from '../../components/MuscleMap.tsx';
import { Clock } from '../../components/Screen.tsx';
import { TimerRing } from '../../components/TimerRing.tsx';
import { MenuTouch, PrimaryTouch } from '../../components/TouchControls.tsx';
import { cx } from '../../lib/cx.ts';
import { formatClock } from '../../lib/format.ts';

/** Setup alternates the two photos briskly (how to get in); holds drift slowly between them. */
const SETUP_TEMPO = { down: 2, up: 2 } as const;
const HOLD_TEMPO = { down: 4, up: 4 } as const;

const HOLD_LABEL: Record<StretchDef['block'], string> = { warm: 'Move', roll: 'Roll', stretch: 'Hold' };

/** What the stretch player can be told to do, by the remote's keys or the phone's controls. */
export interface StretchControls {
  /** OK: start the hold now, or move on before it ends. */
  readonly primary: () => void;
  /** BACK: open the pause menu, or step back out of an overlay. */
  readonly back: () => void;
  readonly pickMenu: (action: StretchMenuAction) => void;
  readonly chooseEnd: (end: boolean) => void;
}

function phaseLabel(state: StretchState, step: StretchStep, def: StretchDef): string {
  if (state.phase === 'hold') return HOLD_LABEL[def.block];
  return step.side === 2 ? 'Switch sides' : 'Get into position';
}

function sideText(step: StretchStep): string {
  if (step.side === 1) return 'First side';
  if (step.side === 2) return 'Second side';
  return 'Both sides';
}

function SidePips(props: { readonly step: StretchStep; readonly holding: boolean }) {
  if (props.step.side === null) return null;
  return (
    <div className="flex items-center gap-3" data-testid="side-pips">
      {[1, 2].map((side) => {
        const done = side < (props.step.side ?? 0) || (side === props.step.side && props.holding);
        return (
          <span
            key={side}
            className={cx('inline-block h-8 w-8 rounded-full border-4', done ? 'border-transparent bg-stretch' : side === props.step.side ? 'border-text' : 'border-line')}
          />
        );
      })}
    </div>
  );
}

function UpNext(props: { readonly state: StretchState }) {
  const { stretches } = useAppData();
  const step = currentStep(props.state);
  const next = nextStep(props.state);
  if (!next) return <div className="text-[2rem] text-dim">Last one: nice work.</div>;
  const def = stretches.get(next.stretchId);
  const sameStretch = step?.stretchId === next.stretchId;
  return (
    <div className="rounded-[1.25rem] border-2 border-line px-8 py-5 phone:px-5 phone:py-3" data-testid="up-next">
      <div className="text-[1.75rem] font-semibold text-stretch">Up next</div>
      <div className="font-display text-[3rem] font-semibold leading-tight phone:text-[2.5rem]">{sameStretch ? 'Switch sides' : (def?.name ?? next.stretchId)}</div>
      {!sameStretch && def && <div className="text-[2rem] text-dim phone:hidden">{REGION_LABELS[def.region]}</div>}
    </div>
  );
}

function legendFor(state: StretchState): LegendItem[] {
  return state.phase === 'setup'
    ? [{ keys: 'OK', label: 'Start now' }, { keys: 'BACK', label: 'Menu' }]
    : [{ keys: 'OK', label: 'Next' }, { keys: 'BACK', label: 'Menu' }];
}

export function StretchView(props: {
  readonly state: StretchState;
  readonly now: number;
  readonly offline: boolean;
  readonly controls: StretchControls;
}) {
  const { stretches } = useAppData();
  const { state, now, controls } = props;
  const step = currentStep(state);
  const def = step && stretches.get(step.stretchId);
  if (!step || !def) return null;

  const holding = state.phase === 'hold';
  const subject: DemoSubject = { id: def.id, name: def.name, tempo: holding ? HOLD_TEMPO : SETUP_TEMPO };
  const remaining = remainingMs(state, now);
  const length = phaseLengthMs(state);
  const progress = remaining !== null && length ? 1 - remaining / length : null;
  const color = holding ? 'text-stretch' : 'text-ready';
  const muscles = [...def.muscles.primary, ...def.muscles.secondary].map((m) => MUSCLE_LABELS[m]).join(' · ');

  return (
    // Phone: one screen tall, as the lifting player (see PlayerView).
    <main className="safe flex h-full flex-col phone:h-dvh phone:[touch-action:none]" data-testid="stretch-player" data-phase={state.phase} data-step={state.index}>
      <header className="flex items-baseline justify-between text-[1.75rem] phone:items-center phone:gap-3">
        <span className="font-display text-[2.5rem] font-semibold uppercase tracking-wide text-dim phone:min-w-0 phone:truncate">
          Stretch · {stretchNumber(state)} of {stretchCount(state.plan.steps)}
        </span>
        <span className="flex items-baseline gap-8 phone:shrink-0 phone:items-center phone:gap-2">
          {props.offline && (
            <span className="text-ready">
              Offline<span className="phone:hidden">: will save when back</span>
            </span>
          )}
          <span className="tabular text-dim phone:hidden">{formatClock(Math.max(0, now - state.startedAt), false)} elapsed</span>
          <span className="phone:hidden">
            <Clock />
          </span>
          <MenuTouch onPress={controls.back} />
        </span>
      </header>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-stretch" style={{ width: `${Math.round(stretchProgress(state) * 100)}%` }} />
      </div>

      <div className="mt-8 grid min-h-0 flex-1 grid-cols-[55fr_45fr] gap-12 phone:mt-4 phone:flex phone:flex-col phone:justify-between phone:gap-4 phone:overflow-y-auto phone:[touch-action:pan-y]">
        {/* Phone: the pose takes the spare height (up to its own 3:2 shape); how to do it stays underneath, a stretch is all form. */}
        <section className="flex min-h-0 flex-col gap-6 overflow-hidden phone:min-h-[20rem] phone:flex-1 phone:gap-3">
          <div className="relative phone:max-h-[calc((100vw-4rem)*2/3)] phone:min-h-0 phone:flex-1">
            <ExerciseDemo exercise={subject} mirrored={step.side === 2} className="phone:aspect-auto phone:h-full" />
            <MuscleMap
              primary={def.muscles.primary}
              secondary={def.muscles.secondary}
              className="absolute bottom-4 right-4 h-[12rem] w-[13rem] rounded-[1rem] bg-bg/85 p-3 phone:hidden"
            />
          </div>
          <ul className="space-y-1 text-[2.25rem] phone:shrink-0 phone:text-[2rem]" data-testid="cues">
            {def.cues.map((cue) => (
              <li key={cue} className="flex gap-4">
                <span className={color}>›</span>
                {cue}
              </li>
            ))}
          </ul>
        </section>

        <section className="flex min-h-0 flex-col gap-6 phone:shrink-0 phone:gap-4">
          <div>
            <div className={cx('font-display text-[2.75rem] font-bold uppercase tracking-[0.2em] phone:text-[2rem]', color)} data-testid="phase-label">
              {phaseLabel(state, step, def)}
            </div>
            <h1 className="font-display text-[5rem] font-bold leading-[0.95] phone:text-[3.75rem]" data-testid="stretch-name">
              {def.name}
            </h1>
            <div className="mt-3 flex items-center gap-6 text-[2rem] text-dim phone:gap-4">
              <SidePips step={step} holding={holding} />
              <span data-testid="side">{sideText(step)}</span>
            </div>
          </div>
          <div className="flex items-center gap-10 phone:gap-6">
            <TimerRing
              className="w-[23rem] shrink-0 phone:w-[16rem]"
              progress={progress}
              label={remaining !== null ? formatClock(remaining) : formatClock(elapsedMs(state, now), false)}
              caption={holding ? HOLD_LABEL[def.block] : 'Get ready'}
              colorClass={color}
            />
            <div className="min-w-0 text-[2rem] text-dim">
              <div className="font-display text-[3rem] font-semibold text-text phone:text-[2.5rem]">{REGION_LABELS[def.region]}</div>
              <div>{muscles}</div>
              <div className="tabular mt-2">
                {HOLD_LABEL[def.block]} {step.holdSec} s
              </div>
            </div>
          </div>
          {holding ? <UpNext state={state} /> : null}
        </section>
      </div>
      {holding ? (
        <PrimaryTouch label="Next" tone="hold" onPress={controls.primary} />
      ) : (
        <PrimaryTouch label="Start now" tone="ready" onPress={controls.primary} />
      )}
      <div className="mt-6 phone:hidden">
        <KeyLegend items={legendFor(state)} />
      </div>
    </main>
  );
}
