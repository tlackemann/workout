import { useRef, useState } from 'react';
import { RATINGS, type Rating, type Target } from '../../core/progression/types.ts';
import { DAY_LABELS } from '../../core/days.ts';
import type { ExerciseSummary } from '../../core/summary.ts';
import { api } from '../app/api.ts';
import { useAppData } from '../app/AppData.tsx';
import { useRouter } from '../app/router.tsx';
import { paths } from '../app/routes.ts';
import { useAsync } from '../app/useAsync.ts';
import { useIdleReturn } from '../app/useIdleReturn.ts';
import { FocusButton } from '../components/FocusButton.tsx';
import { FocusGroup } from '../components/FocusGroup.tsx';
import { KeyLegend, type LegendItem } from '../components/KeyLegend.tsx';
import { PHONE_STICKY, PhoneBack } from '../components/PhoneBar.tsx';
import { StatTile } from '../components/StatTile.tsx';
import { Centered, Screen } from '../components/Screen.tsx';
import { cx } from '../lib/cx.ts';
import { formatClock, formatDate, formatVolume, formatWeight } from '../lib/format.ts';
import type { ExerciseDef } from '../../core/library/schema.ts';

export const IDLE_HOME_MS = 5 * 60_000;

/** Done: a corner button on the TV, the full-width bar under the thumb on a phone. */
export const DONE =
  'rounded-[1.25rem] bg-surface-2 px-12 py-4 font-display text-[2.5rem] font-semibold uppercase phone:flex phone:h-[7.5rem] phone:w-full phone:items-center phone:justify-center phone:text-[3rem]';

/** Easiest next session first: ◀ eases off, ▶ goes back toward business as usual. */
const RATING_ORDER = [...RATINGS].reverse();
const RATING_LABELS: Record<Rating, string> = { back: 'Step back', hold: 'Hold', good: 'Good' };
/** Never colour alone: the word says it, the colour only helps find it again. */
const RATING_TONE: Record<Rating, string> = {
  back: 'border-ready text-ready',
  hold: 'border-text text-text',
  good: 'border-good text-good',
};
const UNRATED_TONE = 'border-line text-faint';

const REASON_TAGS: Partial<Record<Target['reason'], string>> = {
  progress: ' ↑',
  deload: ' (deload)',
  promote: ' (level up)',
  hold: ' (hold)',
  back: ' (step back)',
};

const repsText = (reps: readonly number[]) => (reps.every((r) => r === reps[0]) ? `${reps.length} × ${reps[0]}` : reps.join('/'));

function nextText(next: Target | null, exercise: ExerciseDef | undefined): string {
  if (!next || !exercise) return '';
  const load = exercise.load.type === 'bodyweight' ? '' : ` @ ${formatWeight(next.load)}`;
  return `Next: ${repsText(next.reps)}${load}${REASON_TAGS[next.reason] ?? ''}`;
}

/** What the reps at this weight are building toward: "155 after 4 × 11". */
function goalText(next: Target | null): string {
  if (!next?.goal) return '';
  return `${formatWeight(next.goal.load)} after ${next.reps.length} × ${next.goal.reps}`;
}

const LEGEND_DONE: readonly LegendItem[] = [{ keys: 'OK', label: 'Home' }, { keys: '▲', label: 'Rate an exercise' }];
const LEGEND_ROW: readonly LegendItem[] = [{ keys: '◀ ▶', label: 'Step back · Hold · Good' }, { keys: '▲ ▼', label: 'Move' }];

function ExerciseRow(props: {
  readonly exercise: ExerciseSummary;
  readonly def: ExerciseDef | undefined;
  /** What is shown: the saved rating, or the one being saved. */
  readonly rating: Rating | null;
  readonly onRate: (rating: Rating) => void;
  readonly onFocused: () => void;
}) {
  const { exercise: ex, def } = props;
  const working = ex.sets.filter((s) => s.kind === 'working');
  const shown = props.rating ?? 'good';
  const goal = goalText(ex.next);
  const content = (
    <>
      <span className="w-[24rem] shrink-0 truncate font-display text-[2.5rem] font-semibold phone:order-1 phone:w-auto phone:min-w-0 phone:flex-1 phone:shrink phone:whitespace-normal phone:leading-tight">{def?.name ?? ex.exerciseId}</span>
      <span className="tabular min-w-0 flex-1 truncate text-[1.875rem] text-dim phone:order-3 phone:flex-none phone:basis-full phone:whitespace-normal">
        {working.map((s) => (def?.load.type === 'bodyweight' ? `${s.reps}` : `${formatWeight(s.load)}×${s.reps}`)).join('  ·  ')}
      </span>
      {ex.isPr && <span className="shrink-0 rounded-full bg-good px-5 text-[1.5rem] font-semibold uppercase text-bg phone:order-2 phone:text-[1.75rem]">PR</span>}
      <span className="tabular shrink-0 text-right text-[1.875rem] leading-tight phone:order-4 phone:basis-full phone:text-left" data-testid={`next-${ex.exerciseId}`}>
        {nextText(ex.next, def)}
        {goal && <span className="block text-[1.5rem] text-faint phone:text-[1.75rem]">{goal}</span>}
      </span>
    </>
  );
  // Nothing to rate when only warm-ups were logged.
  if (working.length === 0) {
    return <li className={ROW}>{content}</li>;
  }

  const index = RATING_ORDER.indexOf(shown);
  const step = (direction: 1 | -1) => {
    // ▶ on an unrated exercise says "good" out loud; past either end nothing happens.
    const to = RATING_ORDER[index + direction] ?? (props.rating === null && direction === 1 ? 'good' : undefined);
    if (to) props.onRate(to);
  };
  return (
    <li>
      <FocusButton
        flat
        focusKey={`rate-${ex.position}`}
        testId={`rate-${ex.exerciseId}`}
        label={`${def?.name ?? ex.exerciseId}: ${props.rating ? RATING_LABELS[props.rating] : 'not rated'}`}
        onFocused={props.onFocused}
        onArrow={(direction) => {
          if (direction !== 'left' && direction !== 'right') return true;
          step(direction === 'right' ? 1 : -1);
          return false;
        }}
        className={ROW}
      >
        {content}
        {/* TV: one value, moved with ◀ ▶. */}
        <span
          data-testid={`rating-${ex.exerciseId}`}
          data-rating={props.rating ?? 'none'}
          className={cx(
            'w-[11rem] shrink-0 rounded-full border-2 py-1 text-center text-[1.625rem] font-semibold phone:hidden',
            props.rating ? RATING_TONE[props.rating] : UNRATED_TONE,
          )}
        >
          {RATING_LABELS[shown]}
        </span>
        {/* Phone: all three under the thumb. Plain buttons, which the D-pad never reaches. */}
        <span className="hidden gap-2 phone:order-5 phone:mt-2 phone:flex phone:basis-full">
          {RATING_ORDER.map((rating) => (
            <button
              key={rating}
              type="button"
              aria-pressed={props.rating === rating}
              data-testid={`rate-${ex.exerciseId}-${rating}`}
              onClick={() => props.onRate(rating)}
              className={cx(
                'tap h-[5.5rem] flex-1 rounded-[1rem] border-2 text-[1.875rem] font-semibold',
                props.rating === rating ? RATING_TONE[rating] : UNRATED_TONE,
              )}
            >
              {RATING_LABELS[rating]}
            </button>
          ))}
        </span>
      </FocusButton>
    </li>
  );
}

const ROW =
  'flex items-center gap-8 rounded-[1rem] bg-surface px-8 py-3 phone:flex-wrap phone:gap-x-3 phone:gap-y-1 phone:px-5 phone:py-4';

export function Summary(props: { readonly id: string }) {
  const { navigate } = useRouter();
  const { library } = useAppData();
  const loaded = useAsync(() => Promise.all([api.session(props.id), api.summary(props.id)]), [props.id]);
  const goHome = () => navigate(paths.home(), { replace: true });
  // Ratings on their way to the server, shown at once: a second ◀ must start from the first.
  const [saving, setSaving] = useState<ReadonlyMap<number, Rating>>(new Map());
  const [rateError, setRateError] = useState<string | null>(null);
  const [onRow, setOnRow] = useState(false);
  const latest = useRef(0);

  useIdleReturn(goHome, IDLE_HOME_MS);

  if (loaded.error) {
    return (
      <Centered>
        <p className="text-dim">{loaded.error}</p>
        <PhoneBack onPress={goHome} />
      </Centered>
    );
  }
  if (!loaded.data) return <Centered><p className="text-dim">Loading summary…</p></Centered>;
  const [session, summary] = loaded.data;
  const prs = summary.exercises.filter((e) => e.isPr).length;

  const rate = (position: number, rating: Rating) => {
    const request = ++latest.current;
    setSaving((current) => new Map(current).set(position, rating));
    setRateError(null);
    api
      .rate(props.id, position, rating)
      .then((fresh) => {
        // Only the last answer counts: it holds every rating saved before it.
        if (request !== latest.current) return;
        loaded.setData([session, fresh]);
        setSaving(new Map());
      })
      .catch((error: unknown) => {
        if (request !== latest.current) return;
        setSaving(new Map());
        setRateError(error instanceof Error ? error.message : 'Couldn’t save the rating');
      });
  };

  return (
    <Screen
      testId="summary"
      title={`${DAY_LABELS[session.day]} · ${formatDate(session.endedAt ?? session.createdAt)}`}
      aside={session.status === 'ended_early' ? <span className="text-ready">Ended early</span> : undefined}
    >
      <h1 className="mb-8 font-display text-[6rem] font-bold uppercase leading-none text-good phone:mb-5 phone:text-[4.5rem]">Workout complete</h1>
      <div className="mb-5 grid grid-cols-4 gap-6 phone:grid-cols-2 phone:gap-3">
        <StatTile label="Time" value={formatClock(summary.durationSec * 1000, false)} />
        <StatTile label="Volume" value={formatVolume(summary.volume)} />
        <StatTile label="Working sets" value={`${summary.workingSets}`} />
        <StatTile label="PRs" value={`${prs}`} />
      </div>
      {/* The list scrolls with focus. Its padding leaves room for the focus ring, and the scroll padding keeps a focused row clear of the bottom fade. */}
      <FocusGroup focusKey="summary-rows" className="fade-bottom -mx-4 min-h-0 flex-1 scroll-pb-24 scroll-pt-4 overflow-hidden px-4 pb-24 pt-3 phone:flex-none phone:overflow-visible phone:pb-8 phone:pt-0">
        <ul className="space-y-3" data-testid="summary-list">
          {summary.exercises.map((ex) => (
            <ExerciseRow
              key={ex.exerciseId}
              exercise={ex}
              def={library.get(ex.exerciseId)}
              rating={saving.get(ex.position) ?? ex.rating}
              onRate={(rating) => rate(ex.position, rating)}
              onFocused={() => setOnRow(true)}
            />
          ))}
        </ul>
      </FocusGroup>
      {rateError && <p className="mt-2 text-[1.75rem] text-work" role="alert">{rateError}</p>}
      <div className={`mt-6 flex items-center justify-between ${PHONE_STICKY}`}>
        <FocusButton autoFocus onPress={goHome} onFocused={() => setOnRow(false)} testId="summary-done" className={DONE}>
          Done
        </FocusButton>
        <KeyLegend items={onRow ? LEGEND_ROW : LEGEND_DONE} />
      </div>
    </Screen>
  );
}
