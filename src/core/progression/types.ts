export interface LoggedSet {
  readonly reps: number;
  readonly load: number;
}

/**
 * How the lifter rated an exercise after doing it. It steers that exercise's next session only:
 * `good` progresses as usual, `hold` repeats what was done, `back` makes it a little easier.
 */
export const RATINGS = ['good', 'hold', 'back'] as const;
export type Rating = (typeof RATINGS)[number];

/** One past session's working sets for a single exercise. */
export interface Exposure {
  readonly sessionId: string;
  readonly date: number;
  readonly repMin: number;
  readonly repMax: number;
  readonly plannedSets: number;
  readonly sets: readonly LoggedSet[];
  /** Warm-up sets logged before the working sets, in order. */
  readonly warmups: readonly LoggedSet[];
  /** Unrated counts as `good`. */
  readonly rating?: Rating | null;
}

/** exerciseId → exposures, most recent first. */
export type ExerciseHistory = Readonly<Record<string, readonly Exposure[]>>;

export const TARGET_REASONS = ['first', 'progress', 'add_reps', 'consolidate', 'deload', 'stale', 'maxed', 'promote', 'hold', 'back'] as const;
/**
 * `consolidate`: last time the top load wasn't held for every set, so do all sets there.
 * `maxed`: no heavier weight within reach (top of the stack, or the next one is too big a jump).
 * `hold` / `back`: the lifter rated the last session that way.
 */
export type TargetReason = (typeof TARGET_REASONS)[number];

/** Where the reps at a weight are heading: once every set reaches `reps`, the weight goes to `load`. */
export interface Goal {
  readonly load: number;
  readonly reps: number;
}

export interface Target {
  readonly load: number;
  readonly reps: readonly number[];
  readonly reason: TargetReason;
  /** Bodyweight exercise topped out: ready for the next variant in its chain. */
  readonly promote: boolean;
  readonly lastLoad: number | null;
  /** Null when no heavier weight is within reach (and for bodyweight). */
  readonly goal: Goal | null;
}
