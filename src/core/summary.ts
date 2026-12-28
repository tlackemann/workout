import type { Library } from './library/index.ts';
import { estimate1rm } from './progression/epley.ts';
import { computeTarget } from './progression/progression.ts';
import type { Exposure, ExerciseHistory, Rating, Target } from './progression/types.ts';
import type { SetLog, SetRef } from './session/types.ts';
import type { Settings } from './settings.ts';

export { estimate1rm };

export interface ExerciseSummary {
  readonly exerciseId: string;
  /** Where the exercise sat in the session's plan: with the session id, what a rating is filed under. */
  readonly position: number;
  readonly sets: readonly SetLog[];
  readonly bestE1rm: number;
  readonly isPr: boolean;
  /** How the lifter rated it; null until they do (which counts as good). */
  readonly rating: Rating | null;
  readonly next: Target | null;
}

export interface SessionSummary {
  readonly durationSec: number;
  readonly volume: number;
  readonly workingSets: number;
  readonly skippedSets: number;
  readonly exercises: readonly ExerciseSummary[];
}

export interface SummaryInput {
  readonly logs: readonly SetLog[];
  readonly skipped: readonly SetRef[];
  readonly startedAt: number;
  readonly endedAt: number;
  /** History *before* this session, most recent first per exercise. */
  readonly history: ExerciseHistory;
  readonly library: Library;
  readonly settings: Settings;
  readonly now: number;
  /** This session's ratings, by plan position. */
  readonly ratings?: ReadonlyMap<number, Rating>;
}

/** Best Epley e1RM across a group of sets (0 for bodyweight / no sets). */
export const bestE1rm = (sets: readonly { readonly reps: number; readonly load: number }[]): number =>
  sets.reduce((best, s) => Math.max(best, estimate1rm(s.load, s.reps)), 0);

function exposureFrom(working: readonly SetLog[], warmups: readonly SetLog[], now: number, rating: Rating | null): Exposure | null {
  const first = working[0];
  if (!first) return null;
  return {
    sessionId: 'current',
    date: now,
    repMin: first.repMin,
    repMax: first.repMax,
    plannedSets: first.plannedSets,
    sets: working.map((s) => ({ reps: s.reps, load: s.load })),
    warmups: warmups.map((s) => ({ reps: s.reps, load: s.load })),
    rating,
  };
}

function summarizeExercise(exerciseId: string, sets: readonly SetLog[], input: SummaryInput): ExerciseSummary {
  const working = sets.filter((s) => s.kind === 'working');
  const past = input.history[exerciseId] ?? [];
  const best = bestE1rm(working);
  const prevBest = Math.max(0, ...past.map((e) => bestE1rm(e.sets)));
  const exercise = input.library.get(exerciseId);
  // Ratings are filed where the working sets were logged (an exercise sits at one plan position).
  const position = (working[0] ?? sets[0])?.position ?? 0;
  const rating = input.ratings?.get(position) ?? null;
  const current = exposureFrom(working, sets.filter((s) => s.kind === 'warmup'), input.now, rating);
  const next =
    exercise && current
      ? computeTarget({
          exercise,
          repMin: current.repMin,
          repMax: current.repMax,
          sets: current.plannedSets,
          exposures: [current, ...past],
          settings: input.settings,
          startLoad: null,
          now: input.now,
        })
      : null;
  return { exerciseId, position, sets, bestE1rm: best, isPr: past.length > 0 && best > prevBest, rating, next };
}

export function summarize(input: SummaryInput): SessionSummary {
  const working = input.logs.filter((l) => l.kind === 'working');
  const order = [...new Set(input.logs.map((l) => l.exerciseId))];
  return {
    durationSec: Math.max(0, Math.round((input.endedAt - input.startedAt) / 1000)),
    volume: working.reduce((sum, l) => sum + l.reps * l.load, 0),
    workingSets: working.length,
    skippedSets: input.skipped.length,
    exercises: order.map((id) => summarizeExercise(id, input.logs.filter((l) => l.exerciseId === id), input)),
  };
}
