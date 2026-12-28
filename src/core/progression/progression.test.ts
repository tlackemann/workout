import { describe, expect, it } from 'vitest';
import { FINE_SETTINGS } from './fixtures.ts';
import { computeTarget } from './progression.ts';
import type { Exposure, Rating } from './types.ts';
import { indexLibrary, requireExercise } from '../library/index.ts';
import { DEFAULT_SETTINGS } from '../settings.ts';
import { LIBRARY } from '../../data/library.ts';

const lib = indexLibrary(LIBRARY);
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 7);

function exposure(load: number, reps: number[], daysAgo = 3, range: [number, number] = [5, 8]): Exposure {
  return {
    sessionId: `s-${daysAgo}`,
    date: NOW - daysAgo * DAY,
    repMin: range[0],
    repMax: range[1],
    plannedSets: reps.length,
    sets: reps.map((r) => ({ reps: r, load })),
    warmups: [],
  };
}

/** An exposure whose sets use different loads, e.g. ramping up mid-exercise. */
function mixed(sets: [load: number, reps: number][], plannedSets = sets.length, daysAgo = 3, range: [number, number] = [5, 8]): Exposure {
  return { ...exposure(0, [], daysAgo, range), plannedSets, sets: sets.map(([load, reps]) => ({ load, reps })) };
}

/** Plain double progression: a gym where every 5 lb step can be loaded. */
const base = {
  repMin: 5,
  repMax: 8,
  sets: 4,
  settings: FINE_SETTINGS,
  startLoad: null,
  now: NOW,
};

/** The home gym: 45, 25 and 10 lb plates only (the defaults). */
const home = { ...base, settings: DEFAULT_SETTINGS };

const rated = (rating: Rating, e: Exposure): Exposure => ({ ...e, rating });

describe('computeTarget — barbell', () => {
  const bench = requireExercise(lib, 'bench-press');

  it('first exposure uses the library start load at the bottom of the range', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [] });
    expect(t).toMatchObject({ load: 95, reps: [5, 5, 5, 5], reason: 'first', lastLoad: null });
  });

  it('first exposure honours a preferred start load, snapped down to loadable', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [], startLoad: 137 });
    expect(t.load).toBe(135);
  });

  it('adds one rep per set until every set tops out', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [exposure(135, [8, 7, 6, 5])] });
    expect(t).toMatchObject({ load: 135, reps: [8, 8, 7, 6], reason: 'add_reps', lastLoad: 135 });
  });

  it('adds the upper-body increment once all sets hit the top', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [exposure(135, [8, 8, 8, 8])] });
    expect(t).toMatchObject({ load: 140, reps: [5, 5, 5, 5], reason: 'progress' });
  });

  it('uses the lower-body increment for squats', () => {
    const squat = requireExercise(lib, 'back-squat');
    const t = computeTarget({ ...base, exercise: squat, exposures: [exposure(185, [8, 8, 8, 8])] });
    expect(t.load).toBe(195);
  });

  it('deloads 10% after two consecutive failed exposures', () => {
    const t = computeTarget({
      ...base,
      exercise: bench,
      exposures: [exposure(185, [5, 4, 4, 3], 3), exposure(185, [5, 5, 4, 4], 6)],
    });
    expect(t).toMatchObject({ load: 165, reps: [5, 5, 5, 5], reason: 'deload' });
  });

  it('does not deload after a single failure', () => {
    const t = computeTarget({
      ...base,
      exercise: bench,
      exposures: [exposure(185, [5, 4, 4, 3], 3), exposure(185, [6, 6, 5, 5], 6)],
    });
    expect(t.reason).toBe('add_reps');
    expect(t.load).toBe(185);
    expect(t.reps).toEqual([6, 5, 5, 5]);
  });

  it('drops 10% when the exercise is stale (> 6 weeks)', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [exposure(200, [8, 8, 8, 8], 50)] });
    expect(t).toMatchObject({ load: 180, reason: 'stale' });
  });

  it('ignores incomplete exposures (e.g. swapped out mid-exercise)', () => {
    const partial: Exposure = { ...exposure(225, [3]), plannedSets: 4 };
    const t = computeTarget({ ...base, exercise: bench, exposures: [partial, exposure(135, [8, 8, 8, 8], 7)] });
    expect(t.load).toBe(140);
  });
});

describe('computeTarget — top set (ramped working sets)', () => {
  const bench = requireExercise(lib, 'bench-press');
  const squat = requireExercise(lib, 'back-squat');

  it('consolidates at the top load, holding the reps hit there, when the top was not done on every set', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [mixed([[95, 7], [95, 7], [115, 7], [115, 7]])] });
    expect(t).toMatchObject({ load: 115, reps: [7, 7, 7, 7], reason: 'consolidate', lastLoad: 115 });
  });

  it('consolidates on a single heavy last set', () => {
    const t = computeTarget({ ...base, exercise: squat, exposures: [mixed([[95, 7], [95, 7], [115, 7], [135, 7]])] });
    expect(t).toMatchObject({ load: 135, reps: [7, 7, 7, 7], reason: 'consolidate' });
  });

  it('holds the fewest reps achieved at the top load', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [mixed([[95, 8], [115, 7], [115, 6]])] , sets: 4 });
    expect(t).toMatchObject({ load: 115, reps: [6, 6, 6, 6], reason: 'consolidate' });
  });

  it('progresses reps at the top load when every planned set was done there (lighter lead-in ignored)', () => {
    const t = computeTarget({
      ...base,
      exercise: bench,
      exposures: [mixed([[95, 8], [115, 7], [115, 7], [115, 6], [115, 6]], 4)],
    });
    expect(t).toMatchObject({ load: 115, reps: [8, 8, 7, 7], reason: 'add_reps', lastLoad: 115 });
  });

  it('adds weight from the top load, not the first set', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [mixed([[95, 8], [115, 8], [115, 8], [115, 8], [115, 8]], 4)] });
    expect(t).toMatchObject({ load: 120, reps: [5, 5, 5, 5], reason: 'progress' });
  });

  it('ignores a heavier set that missed the bottom of the range when picking the top', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [mixed([[115, 8], [115, 8], [115, 8], [135, 3]])] });
    expect(t).toMatchObject({ load: 115, reps: [8, 8, 8, 8], reason: 'consolidate', lastLoad: 115 });
  });

  it('does not count a missed heavier attempt as a failed session', () => {
    const attempt = (daysAgo: number) => mixed([[115, 8], [115, 8], [115, 8], [135, 3]], 4, daysAgo);
    const t = computeTarget({ ...base, exercise: bench, exposures: [attempt(3), attempt(6)] });
    expect(t.reason).not.toBe('deload');
    expect(t.load).toBe(115);
  });

  it('falls back to the heaviest set when no set reached the bottom of the range', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [mixed([[95, 4], [115, 3], [115, 3], [115, 3]])] });
    expect(t).toMatchObject({ load: 115, reps: [5, 5, 5, 5], lastLoad: 115 });
  });

  it('deloads from the top load after two failed exposures', () => {
    const t = computeTarget({
      ...base,
      exercise: bench,
      exposures: [mixed([[135, 5], [185, 5], [185, 4], [185, 3]], 4, 3), mixed([[135, 5], [185, 5], [185, 4], [185, 4]], 4, 6)],
    });
    expect(t).toMatchObject({ load: 165, reason: 'deload', lastLoad: 185 });
  });

  it('drops 10% from the top load when stale', () => {
    const t = computeTarget({ ...base, exercise: bench, exposures: [mixed([[135, 8], [200, 8], [200, 8], [200, 8]], 4, 50)] });
    expect(t).toMatchObject({ load: 180, reason: 'stale', lastLoad: 200 });
  });
});

describe('computeTarget — stack', () => {
  const press = requireExercise(lib, 'leg-extension');
  const settings = {
    ...DEFAULT_SETTINGS,
    stations: { ...DEFAULT_SETTINGS.stations, 'mx.leg_ext': { min: 10, max: 200, step: 10 } },
  };

  it('adds one plate when topped out', () => {
    const t = computeTarget({ ...base, settings, repMin: 8, repMax: 12, sets: 3, exercise: press, exposures: [exposure(150, [12, 12, 12], 3, [8, 12])] });
    expect(t).toMatchObject({ load: 160, reps: [8, 8, 8], reason: 'progress' });
  });

  it('extends the rep range by 2 when the stack is maxed', () => {
    const t = computeTarget({ ...base, settings, repMin: 8, repMax: 12, sets: 3, exercise: press, exposures: [exposure(200, [12, 12, 11], 3, [8, 12])] });
    expect(t).toMatchObject({ load: 200, reps: [13, 13, 12], reason: 'add_reps' });
  });

  it('consolidates on a maxed stack using the extended rep range', () => {
    const t = computeTarget({ ...base, settings, repMin: 8, repMax: 12, sets: 3, exercise: press, exposures: [mixed([[190, 12], [200, 13], [200, 14]], 3, 3, [8, 12])] });
    expect(t).toMatchObject({ load: 200, reps: [13, 13, 13], reason: 'consolidate' });
  });

  it('flags maxed once the extended range is topped out too', () => {
    const t = computeTarget({ ...base, settings, repMin: 8, repMax: 12, sets: 3, exercise: press, exposures: [exposure(200, [14, 14, 14], 3, [8, 12])] });
    expect(t).toMatchObject({ load: 200, reps: [14, 14, 14], reason: 'maxed' });
  });
});

describe('computeTarget — bodyweight', () => {
  const pushup = requireExercise(lib, 'pushup');

  it('progresses reps with zero load', () => {
    const t = computeTarget({ ...base, repMin: 10, repMax: 15, sets: 3, exercise: pushup, exposures: [exposure(0, [12, 11, 10], 3, [10, 15])] });
    expect(t).toMatchObject({ load: 0, reps: [13, 12, 11], reason: 'add_reps', promote: false });
  });

  it('asks for promotion once the top of the range is reached', () => {
    const t = computeTarget({ ...base, repMin: 10, repMax: 15, sets: 3, exercise: pushup, exposures: [exposure(0, [15, 15, 15], 3, [10, 15])] });
    expect(t).toMatchObject({ load: 0, reps: [15, 15, 15], reason: 'promote', promote: true });
  });
});

describe('computeTarget — home gym plates (10 lb is the smallest plate)', () => {
  const bench = requireExercise(lib, 'bench-press');
  const press = requireExercise(lib, 'standing-military-press');
  const squat = requireExercise(lib, 'back-squat');
  const curl = requireExercise(lib, 'ez-curl');

  it('keeps adding reps past the usual top of the range when the next weight is 20 lb away', () => {
    const t = computeTarget({ ...home, exercise: bench, exposures: [exposure(135, [8, 8, 8, 8])] });
    // 155 × 5 is as hard as 135 × 11 (by estimated one-rep max): that is the top of the range at 135.
    expect(t).toMatchObject({ load: 135, reps: [9, 9, 9, 9], reason: 'add_reps', goal: { load: 155, reps: 11 } });
  });

  it('jumps to the next loadable weight once every set has earned it', () => {
    const almost = computeTarget({ ...home, exercise: bench, exposures: [exposure(135, [11, 11, 10, 11])] });
    expect(almost).toMatchObject({ load: 135, reps: [11, 11, 11, 11], reason: 'add_reps' });
    const earned = computeTarget({ ...home, exercise: bench, exposures: [exposure(135, [11, 11, 11, 11])] });
    expect(earned).toMatchObject({ load: 155, reps: [5, 5, 5, 5], reason: 'progress', lastLoad: 135, goal: { load: 175, reps: 10 } });
  });

  it('asks for more reps the bigger the jump is relative to the weight', () => {
    const t = computeTarget({ ...home, exercise: press, exposures: [exposure(65, [8, 8, 8, 8])] });
    expect(t).toMatchObject({ load: 65, reps: [9, 9, 9, 9], goal: { load: 85, reps: 16 } });
    const s = computeTarget({ ...home, exercise: squat, exposures: [exposure(155, [5, 5, 5, 5])] });
    expect(s).toMatchObject({ load: 155, reps: [6, 6, 6, 6], goal: { load: 175, reps: 10 } });
  });

  it('never plans a weight the plates cannot make', () => {
    const loadable = [45, 65, 85, 95, 115, 135, 155, 175, 185, 205, 225];
    for (const load of loadable.slice(0, -1)) {
      for (const reps of [5, 8, 11, 16, 20]) {
        const t = computeTarget({ ...home, exercise: bench, exposures: [exposure(load, [reps, reps, reps, reps])] });
        expect(loadable, `${load} × ${reps}`).toContain(t.load);
      }
    }
  });

  it('does not plan a jump that extra reps cannot reasonably earn', () => {
    // EZ bar 45 → 65 would take 25 reps: the reps stop two past the range instead, as on a maxed stack.
    const range = { ...home, exercise: curl, repMin: 8, repMax: 12, sets: 3 };
    const adding = computeTarget({ ...range, exposures: [exposure(45, [12, 12, 12], 3, [8, 12])] });
    expect(adding).toMatchObject({ load: 45, reps: [13, 13, 13], reason: 'add_reps', goal: null });
    const topped = computeTarget({ ...range, exposures: [exposure(45, [14, 14, 14], 3, [8, 12])] });
    expect(topped).toMatchObject({ load: 45, reps: [14, 14, 14], reason: 'maxed', goal: null });
    // Loading the next weight by hand still counts: the plan follows it.
    const byHand = computeTarget({ ...range, exposures: [mixed([[45, 14], [65, 8], [65, 8]], 3, 3, [8, 12])] });
    expect(byHand).toMatchObject({ load: 65, reps: [8, 8, 8], reason: 'consolidate' });
  });

  it('deloads to the nearest loadable weight, not a third lighter', () => {
    const failing = (load: number) => [exposure(load, [5, 4, 4, 3], 3), exposure(load, [5, 5, 4, 4], 6)];
    // 10% off 185 is 166.5: 175 is nearer than 155.
    expect(computeTarget({ ...home, exercise: bench, exposures: failing(185) })).toMatchObject({ load: 175, reps: [5, 5, 5, 5], reason: 'deload' });
    // 10% off 65 is 58.5, and the only lighter weight is the empty bar: stay, at the bottom of the range.
    expect(computeTarget({ ...home, exercise: press, exposures: failing(65) })).toMatchObject({ load: 65, reps: [5, 5, 5, 5], reason: 'deload' });
    const stale = computeTarget({ ...home, exercise: bench, exposures: [exposure(135, [8, 8, 8, 8], 50)] });
    expect(stale).toMatchObject({ load: 115, reps: [5, 5, 5, 5], reason: 'stale' });
  });

  it('settles just below a weight that can no longer be loaded', () => {
    // Logged with 5 lb plates that are not in the gym any more.
    const t = computeTarget({ ...home, exercise: bench, exposures: [exposure(140, [8, 7, 6, 6])] });
    expect(t).toMatchObject({ load: 135, reps: [8, 7, 6, 6], reason: 'consolidate', lastLoad: 140 });
    const p = computeTarget({ ...home, exercise: press, exposures: [exposure(70, [8, 8, 8, 8])] });
    expect(p).toMatchObject({ load: 65, reps: [8, 8, 8, 8], reason: 'consolidate', lastLoad: 70 });
  });
});

describe('computeTarget — stacks with a big step', () => {
  const pushdown = requireExercise(lib, 'triceps-pushdown');
  const raise = requireExercise(lib, 'cable-lateral-raise');

  it('earns a plate that is a fifth of the weight with extra reps', () => {
    const range = { ...home, exercise: pushdown, repMin: 8, repMax: 12, sets: 3 };
    const adding = computeTarget({ ...range, exposures: [exposure(50, [12, 12, 12], 3, [8, 12])] });
    expect(adding).toMatchObject({ load: 50, reps: [13, 13, 13], reason: 'add_reps', goal: { load: 60, reps: 16 } });
    const earned = computeTarget({ ...range, exposures: [exposure(50, [16, 16, 16], 3, [8, 12])] });
    expect(earned).toMatchObject({ load: 60, reps: [8, 8, 8], reason: 'progress' });
  });

  it('stops at two reps past the range when the next plate doubles the weight', () => {
    const range = { ...home, exercise: raise, repMin: 12, repMax: 15, sets: 3 };
    const adding = computeTarget({ ...range, exposures: [exposure(10, [15, 15, 15], 3, [12, 15])] });
    expect(adding).toMatchObject({ load: 10, reps: [16, 16, 16], reason: 'add_reps', goal: null });
    const topped = computeTarget({ ...range, exposures: [exposure(10, [17, 17, 17], 3, [12, 15])] });
    expect(topped).toMatchObject({ load: 10, reps: [17, 17, 17], reason: 'maxed' });
  });
});

describe('computeTarget — rated by the lifter', () => {
  const bench = requireExercise(lib, 'bench-press');
  const squat = requireExercise(lib, 'back-squat');
  const pushup = requireExercise(lib, 'pushup');
  const bw = { ...home, exercise: pushup, repMin: 10, repMax: 15, sets: 3 };

  it('good, or no rating, progresses as usual', () => {
    const plain = computeTarget({ ...home, exercise: bench, exposures: [exposure(135, [6, 7, 7, 5])] });
    const good = computeTarget({ ...home, exercise: bench, exposures: [rated('good', exposure(135, [6, 7, 7, 5]))] });
    expect(good).toEqual(plain);
    expect(good).toMatchObject({ load: 135, reps: [7, 8, 8, 6], reason: 'add_reps' });
  });

  it('hold repeats the weight and the reps that were done', () => {
    const t = computeTarget({ ...home, exercise: bench, exposures: [rated('hold', exposure(135, [6, 7, 7, 5]))] });
    expect(t).toMatchObject({ load: 135, reps: [6, 7, 7, 5], reason: 'hold', lastLoad: 135, goal: { load: 155, reps: 11 } });
  });

  it('hold keeps the weight even when the jump was earned', () => {
    const t = computeTarget({ ...home, exercise: bench, exposures: [rated('hold', exposure(135, [11, 11, 11, 11]))] });
    expect(t).toMatchObject({ load: 135, reps: [11, 11, 11, 11], reason: 'hold' });
    const fine = computeTarget({ ...base, exercise: bench, exposures: [rated('hold', exposure(135, [8, 8, 8, 8]))] });
    expect(fine).toMatchObject({ load: 135, reps: [8, 8, 8, 8], reason: 'hold' });
  });

  it('hold never asks for fewer reps than the range starts at', () => {
    const t = computeTarget({ ...home, exercise: bench, exposures: [rated('hold', exposure(135, [5, 4, 4, 3]))] });
    expect(t).toMatchObject({ load: 135, reps: [5, 5, 5, 5], reason: 'hold' });
  });

  it('hold does not level up a bodyweight exercise', () => {
    const t = computeTarget({ ...bw, exposures: [rated('hold', exposure(0, [15, 15, 15], 3, [10, 15]))] });
    expect(t).toMatchObject({ load: 0, reps: [15, 15, 15], reason: 'hold', promote: false });
  });

  it('step back takes a rep off every set', () => {
    const t = computeTarget({ ...home, exercise: bench, exposures: [rated('back', exposure(135, [6, 7, 7, 5]))] });
    expect(t).toMatchObject({ load: 135, reps: [5, 6, 6, 5], reason: 'back', lastLoad: 135 });
    const body = computeTarget({ ...bw, exposures: [rated('back', exposure(0, [12, 11, 10], 3, [10, 15]))] });
    expect(body).toMatchObject({ load: 0, reps: [11, 10, 10], reason: 'back', promote: false });
  });

  it('step back at the bottom of the range drops to the next lighter weight, a rep under its equal', () => {
    // 155 × 5 is about 135 × 10: one rep easier is 135 × 9.
    const t = computeTarget({ ...home, exercise: squat, exposures: [rated('back', exposure(155, [5, 5, 5, 5]))] });
    expect(t).toMatchObject({ load: 135, reps: [9, 9, 9, 9], reason: 'back', lastLoad: 155, goal: { load: 155, reps: 11 } });
    // With 5 lb steps the lighter weight is close, so it stays at the bottom of the range.
    const fine = computeTarget({ ...base, exercise: bench, exposures: [rated('back', exposure(135, [5, 5, 5, 5]))] });
    expect(fine).toMatchObject({ load: 130, reps: [5, 5, 5, 5], reason: 'back', lastLoad: 135 });
  });

  it('step back counts reps that fell short of the range', () => {
    // 155 × 3 is about 135 × 7.
    const t = computeTarget({ ...home, exercise: squat, exposures: [rated('back', exposure(155, [5, 4, 4, 3]))] });
    expect(t).toMatchObject({ load: 135, reps: [6, 6, 6, 6], reason: 'back' });
  });

  it('step back has nowhere to go below the empty bar or the bottom of a bodyweight range', () => {
    const bar = computeTarget({ ...home, exercise: bench, exposures: [rated('back', exposure(45, [5, 5, 5, 5]))] });
    expect(bar).toMatchObject({ load: 45, reps: [5, 5, 5, 5], reason: 'back' });
    const body = computeTarget({ ...bw, exposures: [rated('back', exposure(0, [10, 10, 10], 3, [10, 15]))] });
    expect(body).toMatchObject({ load: 0, reps: [10, 10, 10], reason: 'back' });
  });

  it('a rating steers the next session only', () => {
    const exposures = [exposure(135, [6, 7, 7, 5], 3), rated('back', exposure(135, [7, 8, 8, 6], 6))];
    expect(computeTarget({ ...home, exercise: bench, exposures })).toMatchObject({ load: 135, reps: [7, 8, 8, 6], reason: 'add_reps' });
  });

  it('outranks an automatic deload, but not a long layoff', () => {
    const failing = [rated('hold', exposure(185, [5, 4, 4, 3], 3)), exposure(185, [5, 5, 4, 4], 6)];
    expect(computeTarget({ ...home, exercise: bench, exposures: failing })).toMatchObject({ load: 185, reason: 'hold' });
    const old = [rated('hold', exposure(135, [8, 8, 8, 8], 50))];
    expect(computeTarget({ ...home, exercise: bench, exposures: old })).toMatchObject({ load: 115, reason: 'stale' });
  });
});
