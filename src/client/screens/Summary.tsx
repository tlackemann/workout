import type { Target } from '../../core/progression/types.ts';
import { DAY_LABELS } from '../../core/days.ts';
import { api } from '../app/api.ts';
import { useAppData } from '../app/AppData.tsx';
import { useRouter } from '../app/router.tsx';
import { paths } from '../app/routes.ts';
import { useAsync } from '../app/useAsync.ts';
import { useIdleReturn } from '../app/useIdleReturn.ts';
import { FocusButton } from '../components/FocusButton.tsx';
import { KeyLegend } from '../components/KeyLegend.tsx';
import { PHONE_STICKY, PhoneBack } from '../components/PhoneBar.tsx';
import { StatTile } from '../components/StatTile.tsx';
import { Centered, Screen } from '../components/Screen.tsx';
import { formatClock, formatDate, formatVolume, formatWeight } from '../lib/format.ts';
import type { ExerciseDef } from '../../core/library/schema.ts';

export const IDLE_HOME_MS = 5 * 60_000;

/** Done: a corner button on the TV, the full-width bar under the thumb on a phone. */
export const DONE =
  'rounded-[1.25rem] bg-surface-2 px-12 py-4 font-display text-[2.5rem] font-semibold uppercase phone:flex phone:h-[7.5rem] phone:w-full phone:items-center phone:justify-center phone:text-[3rem]';

function nextText(next: Target | null, exercise: ExerciseDef | undefined): string {
  if (!next || !exercise) return '';
  const reps = next.reps.every((r) => r === next.reps[0]) ? `${next.reps.length} × ${next.reps[0]}` : next.reps.join('/');
  const load = exercise.load.type === 'bodyweight' ? '' : ` @ ${formatWeight(next.load)}`;
  const tag = next.reason === 'progress' ? ' ↑' : next.reason === 'deload' ? ' (deload)' : next.reason === 'promote' ? ' (level up)' : '';
  return `Next: ${reps}${load}${tag}`;
}

export function Summary(props: { readonly id: string }) {
  const { navigate } = useRouter();
  const { library } = useAppData();
  const loaded = useAsync(() => Promise.all([api.session(props.id), api.summary(props.id)]), [props.id]);
  const goHome = () => navigate(paths.home(), { replace: true });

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

  return (
    <Screen
      testId="summary"
      title={`${DAY_LABELS[session.day]} · ${formatDate(session.endedAt ?? session.createdAt)}`}
      aside={session.status === 'ended_early' ? <span className="text-ready">Ended early</span> : undefined}
    >
      <h1 className="mb-8 font-display text-[6rem] font-bold uppercase leading-none text-good phone:mb-5 phone:text-[4.5rem]">Workout complete</h1>
      <div className="mb-8 grid grid-cols-4 gap-6 phone:mb-5 phone:grid-cols-2 phone:gap-3">
        <StatTile label="Time" value={formatClock(summary.durationSec * 1000, false)} />
        <StatTile label="Volume" value={formatVolume(summary.volume)} />
        <StatTile label="Working sets" value={`${summary.workingSets}`} />
        <StatTile label="PRs" value={`${prs}`} />
      </div>
      <ul className="min-h-0 flex-1 space-y-3 overflow-hidden phone:flex-none phone:overflow-visible phone:pb-8" data-testid="summary-list">
        {summary.exercises.map((ex) => {
          const def = library.get(ex.exerciseId);
          const working = ex.sets.filter((s) => s.kind === 'working');
          return (
            <li key={ex.exerciseId} className="flex items-center gap-8 rounded-[1rem] bg-surface px-8 py-3 phone:flex-wrap phone:gap-x-3 phone:gap-y-1 phone:px-5 phone:py-4">
              <span className="w-[24rem] truncate font-display text-[2.5rem] font-semibold phone:order-1 phone:w-auto phone:min-w-0 phone:flex-1 phone:whitespace-normal phone:leading-tight">{def?.name ?? ex.exerciseId}</span>
              <span className="tabular flex-1 text-[1.875rem] text-dim phone:order-3 phone:flex-none phone:basis-full">
                {working.map((s) => (def?.load.type === 'bodyweight' ? `${s.reps}` : `${formatWeight(s.load)}×${s.reps}`)).join('  ·  ')}
              </span>
              {ex.isPr && <span className="rounded-full bg-good px-5 text-[1.5rem] font-semibold uppercase text-bg phone:order-2 phone:text-[1.75rem]">PR</span>}
              <span className="tabular text-[1.875rem] phone:order-4 phone:basis-full">{nextText(ex.next, def)}</span>
            </li>
          );
        })}
      </ul>
      <div className={`mt-6 flex items-center justify-between ${PHONE_STICKY}`}>
        <FocusButton autoFocus onPress={goHome} testId="summary-done" className={DONE}>
          Done
        </FocusButton>
        <KeyLegend items={[{ keys: 'OK', label: 'Home' }]} />
      </div>
    </Screen>
  );
}
