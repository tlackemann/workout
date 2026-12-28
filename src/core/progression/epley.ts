/** Epley estimated one-rep max. */
export function estimate1rm(load: number, reps: number): number {
  if (load <= 0 || reps <= 0) return 0;
  return load * (1 + reps / 30);
}

/**
 * How many reps at `from` are as hard as `reps` at `to`, by estimated one-rep max.
 * Not rounded: round up to be sure the other weight is no harder, down to be sure it is no easier.
 */
export function repsToMatch(from: number, to: number, reps: number): number {
  if (from <= 0) return Infinity;
  return 30 * ((to / from) * (1 + reps / 30) - 1);
}
