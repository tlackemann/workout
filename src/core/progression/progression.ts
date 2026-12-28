import type { ExerciseDef } from '../library/schema.ts';
import { loadIncrement, loadOptions, snapDown, snapNearest, snapUp, step } from '../loads.ts';
import type { Settings } from '../settings.ts';
import { repsToMatch } from './epley.ts';
import type { Exposure, Goal, LoggedSet, Target, TargetReason } from './types.ts';

const DAY_MS = 86_400_000;
export const STALE_AFTER_MS = 42 * DAY_MS;
const DELOAD_FACTOR = 0.9;
/** Extra reps allowed when no heavier weight is within reach (top of the stack, or too big a jump). */
const MAXED_REP_EXTENSION = 2;
/** The most reps past the top of the range a lifter is asked for to earn a big jump in weight. */
export const EARN_CAP = 8;
/** Loads and rep counts come out of float arithmetic; compare with a little slack. */
const EPSILON = 1e-6;

export interface TargetInput {
  readonly exercise: ExerciseDef;
  readonly repMin: number;
  readonly repMax: number;
  readonly sets: number;
  /** Most recent first. */
  readonly exposures: readonly Exposure[];
  readonly settings: Settings;
  readonly startLoad: number | null;
  readonly now: number;
}

type Context = Pick<TargetInput, 'exercise' | 'repMin' | 'repMax' | 'sets' | 'settings'>;

const fill = (count: number, reps: number) => Array.from({ length: count }, () => reps);

export function isComplete(exposure: Exposure): boolean {
  return exposure.plannedSets > 0 && exposure.sets.length >= exposure.plannedSets;
}

/** Missed the bottom of the range at the top load (a missed heavier attempt above it doesn't count). */
function failed(exposure: Exposure): boolean {
  return topSet(exposure).sets.some((s) => s.reps < exposure.repMin);
}

export interface TopSet {
  /** Heaviest load that met the bottom of the rep range (or the heaviest at all, if none did). */
  readonly load: number;
  /** Every set done at that load, in order. */
  readonly sets: readonly LoggedSet[];
}

/**
 * The best weight actually handled in an exposure. Sets are often ramped (first sets light,
 * then heavier), so the first set says little about what the lifter can do.
 */
export function topSet(exposure: Pick<Exposure, 'sets' | 'repMin'>): TopSet {
  const qualifying = exposure.sets.filter((s) => s.reps >= exposure.repMin);
  const pool = qualifying.length > 0 ? qualifying : exposure.sets;
  const load = Math.max(0, ...pool.map((s) => s.load));
  return { load, sets: exposure.sets.filter((s) => s.load === load) };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function result(load: number, reps: number[], reason: TargetReason, lastLoad: number | null): Target {
  return { load, reps, reason, promote: reason === 'promote', lastLoad, goal: null };
}

/** Per-set +1 rep, clamped into [repMin, repMax]. */
function addReps(done: readonly LoggedSet[], sets: number, repMin: number, repMax: number): number[] {
  return Array.from({ length: sets }, (_, i) => clamp((done[i]?.reps ?? repMin) + 1, repMin, repMax));
}

function toppedOut(done: readonly LoggedSet[], sets: number, repMax: number): boolean {
  return done.length >= sets && done.slice(0, sets).every((s) => s.reps >= repMax);
}

/** The reps done at the top load, set by set; a set not done there repeats the fewest held. */
function heldReps(top: TopSet, sets: number, min: number, max: number): number[] {
  const fewest = Math.min(...top.sets.map((s) => s.reps));
  return Array.from({ length: sets }, (_, i) => clamp(top.sets[i]?.reps ?? fewest, min, max));
}

const isLoadable = (load: number, options: readonly number[]) => options.some((o) => Math.abs(o - load) < EPSILON);

/** About 10% lighter: the closest loadable weight to that, never heavier than what was lifted. */
function lighter(load: number, options: readonly number[]): number {
  return Math.min(snapNearest(load * DELOAD_FACTOR, options), snapDown(load, options));
}

interface Rung {
  /** The weight that comes after `load` (the same weight when there is none). */
  readonly next: number;
  /** Reps every set must reach at this weight: to move up, or where the reps stop when it can't. */
  readonly top: number;
  /** False when there is no heavier weight, or it is too far to earn within EARN_CAP. */
  readonly climbs: boolean;
}

/**
 * Where a weight stands on the way up. The rep range can absorb a small jump (5 lb on a bar, most
 * stack plates). A big one (20 lb is the next loadable total with only 10 lb plates) has to be
 * earned first: the top of the range stretches until the next weight at `repMin` is no harder
 * than what is already being done, by estimated one-rep max.
 */
function rungAt(load: number, options: readonly number[], ctx: Context): Rung {
  const { exercise, repMin, repMax, settings } = ctx;
  const next = snapUp(load + loadIncrement(exercise, settings), options);
  if (next <= load) return { next: load, top: repMax + MAXED_REP_EXTENSION, climbs: false };
  const need = load > 0 ? Math.ceil(repsToMatch(load, next, repMin) - EPSILON) : repMax;
  if (need > repMax + EARN_CAP) return { next, top: repMax + MAXED_REP_EXTENSION, climbs: false };
  return { next, top: Math.max(repMax, need), climbs: true };
}

/** Double progression: chase reps to the top of the range, then add weight. */
export function computeTarget(input: TargetInput): Target {
  const target = decide(input);
  return { ...target, goal: goalAt(target.load, input) };
}

function goalAt(load: number, input: TargetInput): Goal | null {
  if (input.exercise.load.type === 'bodyweight') return null;
  const rung = rungAt(load, loadOptions(input.exercise, input.settings), input);
  return rung.climbs ? { load: rung.next, reps: rung.top } : null;
}

function decide(input: TargetInput): Target {
  const { exercise, repMin, repMax, sets, settings, now } = input;
  const options = loadOptions(exercise, settings);
  const complete = input.exposures.filter(isComplete);
  const last = complete[0];

  if (!last) {
    const start = input.startLoad ?? exercise.startLoad;
    return result(snapDown(start, options), fill(sets, repMin), 'first', null);
  }

  const top = topSet(last);
  const lastLoad = top.load;
  const bodyweight = exercise.load.type === 'bodyweight';
  if (now - last.date > STALE_AFTER_MS) {
    return result(lighter(lastLoad, options), fill(sets, repMin), 'stale', lastLoad);
  }

  // Lifted at a weight the plates can't make any more (the inventory changed): settle just below it.
  if (!bodyweight && !isLoadable(lastLoad, options)) {
    return result(snapDown(lastLoad, options), heldReps(top, sets, repMin, repMax), 'consolidate', lastLoad);
  }

  // The lifter's own word on the last session outranks everything computed from its numbers.
  if (last.rating === 'hold') return hold(top, options, input);
  if (last.rating === 'back') return stepBack(top, options, input);

  const recent = complete.slice(0, 2);
  if (recent.length === 2 && recent.every(failed)) {
    return result(lighter(lastLoad, options), fill(sets, repMin), 'deload', lastLoad);
  }

  if (bodyweight) {
    return toppedOut(last.sets, sets, repMax)
      ? result(0, fill(sets, repMax), 'promote', lastLoad)
      : result(0, addReps(last.sets, sets, repMin, repMax), 'add_reps', lastLoad);
  }

  return progressLoaded(top, options, { exercise, repMin, repMax, sets, settings });
}

/** The most reps a set is ever asked for at this weight. */
function topReps(load: number, options: readonly number[], ctx: Context): number {
  return ctx.exercise.load.type === 'bodyweight' ? ctx.repMax : rungAt(load, options, ctx).top;
}

/** Rated "hold": the same weight for the reps that were done, nothing added. */
function hold(top: TopSet, options: readonly number[], ctx: Context): Target {
  const reps = heldReps(top, ctx.sets, ctx.repMin, topReps(top.load, options, ctx));
  return result(top.load, reps, 'hold', top.load);
}

/**
 * Rated "step back": about one rep easier than last time. Above the bottom of the range that is
 * one rep fewer per set. At the bottom there is no rep to give up, so it is the next lighter
 * weight, at one rep under what would match the weight just lifted.
 */
function stepBack(top: TopSet, options: readonly number[], ctx: Context): Target {
  const { repMin, sets } = ctx;
  const load = top.load;
  const reps = heldReps(top, sets, repMin, topReps(load, options, ctx));
  if (reps.some((r) => r > repMin)) return result(load, reps.map((r) => Math.max(repMin, r - 1)), 'back', load);

  const below = ctx.exercise.load.type === 'bodyweight' ? load : step(load, -1, options);
  if (below >= load) return result(load, fill(sets, repMin), 'back', load);
  // Reps actually done count, even when they fell short of the range.
  const done = Math.min(repMin, ...top.sets.map((s) => s.reps));
  const matching = Math.floor(repsToMatch(below, load, done) + EPSILON);
  return result(below, fill(sets, clamp(matching - 1, repMin, topReps(below, options, ctx))), 'back', load);
}

/** Double progression on the top load; a top load not yet held for every set is consolidated first. */
function progressLoaded(top: TopSet, options: readonly number[], ctx: Context): Target {
  const { repMin, sets } = ctx;
  const lastLoad = top.load;
  const rung = rungAt(lastLoad, options, ctx);

  if (top.sets.length < sets) {
    const held = Math.min(...top.sets.map((s) => s.reps));
    return result(lastLoad, fill(sets, clamp(held, repMin, rung.top)), 'consolidate', lastLoad);
  }

  if (toppedOut(top.sets, sets, rung.top)) {
    return rung.climbs
      ? result(rung.next, fill(sets, repMin), 'progress', lastLoad)
      : result(lastLoad, fill(sets, rung.top), 'maxed', lastLoad);
  }
  return result(lastLoad, addReps(top.sets, sets, repMin, rung.top), 'add_reps', lastLoad);
}
