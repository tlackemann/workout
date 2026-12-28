import { describe, expect, it } from 'vitest';
import { estimate1rm, summarize } from './summary.ts';
import { indexLibrary } from './library/index.ts';
import { FINE_SETTINGS } from './progression/fixtures.ts';
import { DEFAULT_SETTINGS } from './settings.ts';
import type { SetLog } from './session/types.ts';
import { LIBRARY } from '../data/library.ts';

const library = indexLibrary(LIBRARY);
const NOW = Date.UTC(2026, 10, 7);

function log(setIndex: number, reps: number, load: number, kind: 'warmup' | 'working' = 'working'): SetLog {
  return {
    position: 0, setIndex, exerciseId: 'bench-press', kind, reps, load,
    targetReps: 5, targetLoad: load, repMin: 5, repMax: 8, plannedSets: 2, loggedAt: NOW,
  };
}

describe('estimate1rm', () => {
  it('uses Epley and ignores bodyweight / zero-rep sets', () => {
    expect(estimate1rm(100, 10)).toBeCloseTo(133.33, 1);
    expect(estimate1rm(0, 10)).toBe(0);
    expect(estimate1rm(100, 0)).toBe(0);
  });
});

describe('summarize', () => {
  const logs = [log(0, 10, 45, 'warmup'), log(1, 8, 135), log(2, 8, 135)];

  it('totals working volume and counts sets', () => {
    const s = summarize({ logs, skipped: [], startedAt: NOW - 3_600_000, endedAt: NOW, history: {}, library, settings: DEFAULT_SETTINGS, now: NOW });
    expect(s.volume).toBe(8 * 135 * 2);
    expect(s.workingSets).toBe(2);
    expect(s.durationSec).toBe(3600);
  });

  it('flags a PR against history and computes the next target', () => {
    const history = {
      'bench-press': [{ sessionId: 'old', date: NOW - 7 * 86_400_000, repMin: 5, repMax: 8, plannedSets: 2, sets: [{ reps: 8, load: 125 }, { reps: 8, load: 125 }], warmups: [] }],
    };
    const s = summarize({ logs, skipped: [], startedAt: NOW - 1000, endedAt: NOW, history, library, settings: FINE_SETTINGS, now: NOW });
    const bench = s.exercises[0]!;
    expect(bench.isPr).toBe(true);
    expect(bench.next).toMatchObject({ load: 140, reason: 'progress' });
  });

  it('says what the reps are building toward when the next weight is a big jump', () => {
    const s = summarize({ logs, skipped: [], startedAt: NOW - 1000, endedAt: NOW, history: {}, library, settings: DEFAULT_SETTINGS, now: NOW });
    // 135 → 155 is the next weight 10 lb plates can make: 11 reps at 135 match 155 × 5.
    expect(s.exercises[0]!.next).toMatchObject({ load: 135, reps: [9, 9], reason: 'add_reps', goal: { load: 155, reps: 11 } });
  });

  it('files a rating under the plan position and lets it steer the next target', () => {
    const base = { logs, skipped: [], startedAt: NOW - 1000, endedAt: NOW, history: {}, library, settings: DEFAULT_SETTINGS, now: NOW };
    const unrated = summarize(base).exercises[0]!;
    expect(unrated).toMatchObject({ position: 0, rating: null });
    const held = summarize({ ...base, ratings: new Map([[0, 'hold' as const]]) }).exercises[0]!;
    expect(held).toMatchObject({ rating: 'hold', next: { load: 135, reps: [8, 8], reason: 'hold' } });
    const eased = summarize({ ...base, ratings: new Map([[0, 'back' as const]]) }).exercises[0]!;
    expect(eased).toMatchObject({ rating: 'back', next: { load: 135, reps: [7, 7], reason: 'back' } });
    // A rating of another position is somebody else's.
    expect(summarize({ ...base, ratings: new Map([[3, 'back' as const]]) }).exercises[0]!.next).toEqual(unrated.next);
  });

  it('does not flag a PR on the first ever exposure', () => {
    const s = summarize({ logs, skipped: [], startedAt: NOW - 1000, endedAt: NOW, history: {}, library, settings: DEFAULT_SETTINGS, now: NOW });
    expect(s.exercises[0]!.isPr).toBe(false);
  });
});
