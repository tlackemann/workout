import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { generate, type GenerateInput } from './generate.ts';
import { alternatives } from './alternatives.ts';
import { BUDGET_SEC } from './estimate.ts';
import { indexLibrary } from '../library/index.ts';
import { FINE_SETTINGS } from '../progression/fixtures.ts';
import { DEFAULT_SETTINGS } from '../settings.ts';
import { EQUIPMENT_TAGS, isEligible } from '../equipment.ts';
import { DAYS } from '../days.ts';
import { LIBRARY } from '../../data/library.ts';
import { TEMPLATES } from '../../data/templates.ts';

const library = indexLibrary(LIBRARY);
const NOW = Date.UTC(2026, 10, 7);

function input(overrides: Partial<GenerateInput> = {}): GenerateInput {
  return {
    day: 'push',
    length: 'standard',
    seed: 1234,
    now: NOW,
    settings: DEFAULT_SETTINGS,
    prefs: {},
    history: {},
    recent: [],
    library,
    templates: TEMPLATES,
    ...overrides,
  };
}

const ids = (plan: ReturnType<typeof generate>) => plan.items.map((i) => i.exerciseId);

describe('generate', () => {
  it('is deterministic for the same seed', () => {
    expect(generate(input())).toEqual(generate(input()));
  });

  it('puts the default anchors first', () => {
    expect(ids(generate(input())).slice(0, 2)).toEqual(['bench-press', 'standing-military-press']);
    expect(ids(generate(input({ day: 'pull' }))).slice(0, 2)).toEqual(['barbell-row', 'wide-lat-pulldown']);
    expect(ids(generate(input({ day: 'legs' }))).slice(0, 2)).toEqual(['back-squat', 'romanian-deadlift']);
  });

  it('honours an anchor override from settings', () => {
    const settings = { ...DEFAULT_SETTINGS, anchors: { ...DEFAULT_SETTINGS.anchors, legs: { 'legs.a2': 'deadlift' } } };
    expect(ids(generate(input({ day: 'legs', settings })))[1]).toBe('deadlift');
  });

  it('falls back and flags substitution when an anchor’s equipment is off', () => {
    const settings = { ...DEFAULT_SETTINGS, equipment: DEFAULT_SETTINGS.equipment.filter((t) => t !== 'barbell') };
    const plan = generate(input({ settings }));
    expect(plan.items[0]).toMatchObject({ exerciseId: 'machine-chest-press', substituted: true });
  });

  it('plans a ramped anchor at its top set and warms up from the logged opener', () => {
    const history = {
      'bench-press': [
        {
          sessionId: 'last',
          date: NOW - 2 * 86_400_000,
          repMin: 5,
          repMax: 8,
          plannedSets: 4,
          sets: [95, 95, 115, 115].map((load) => ({ load, reps: 7 })),
          warmups: [{ load: 65, reps: 10 }, { load: 65, reps: 3 }, { load: 95, reps: 1 }],
        },
      ],
    };
    const sets = (item: { readonly sets: readonly { kind: string; targetLoad: number; targetReps: number }[] }, kind: string) =>
      item.sets.filter((s) => s.kind === kind).map((s) => `${s.targetLoad}x${s.targetReps}`);
    const bench = generate(input({ history, settings: FINE_SETTINGS })).items.find((i) => i.exerciseId === 'bench-press')!;
    expect(bench).toMatchObject({ reason: 'consolidate', lastLoad: 115 });
    expect(sets(bench, 'working')).toEqual(['115x7', '115x7', '115x7', '115x7']);
    expect(sets(bench, 'warmup')).toEqual(['65x10', '80x3', '95x1']);
    // With only 10 lb plates there is no 80: the ramp keeps the steps that can be loaded.
    const home = generate(input({ history })).items.find((i) => i.exerciseId === 'bench-press')!;
    expect(sets(home, 'working')).toEqual(['115x7', '115x7', '115x7', '115x7']);
    expect(sets(home, 'warmup')).toEqual(['65x10', '95x1']);
  });

  it('adds warm-up sets to barbell anchors only', () => {
    const plan = generate(input({ history: { 'bench-press': [] } }));
    const bench = plan.items[0]!;
    expect(bench.sets.some((s) => s.kind === 'warmup')).toBe(true);
    for (const item of plan.items.filter((i) => i.role === 'accessory')) {
      expect(item.sets.every((s) => s.kind === 'working')).toBe(true);
    }
  });

  it('never picks banned exercises', () => {
    const prefs = { 'triceps-pushdown': { favorite: false, banned: true, startLoad: null } };
    for (let seed = 1; seed < 40; seed++) {
      expect(ids(generate(input({ seed, prefs })))).not.toContain('triceps-pushdown');
    }
  });

  it('prefers favourites', () => {
    const prefs = { 'close-grip-ez-press': { favorite: true, banned: false, startLoad: null } };
    let hits = 0;
    for (let seed = 1; seed <= 40; seed++) if (ids(generate(input({ seed, prefs }))).includes('close-grip-ez-press')) hits++;
    expect(hits).toBeGreaterThan(28);
  });

  it('avoids repeating last session’s accessories', () => {
    const count = (recent: string[][]) => {
      let n = 0;
      for (let seed = 1; seed <= 60; seed++) if (ids(generate(input({ seed, recent }))).includes('triceps-pushdown')) n++;
      return n;
    };
    expect(count([['triceps-pushdown']])).toBeLessThan(count([]));
  });

  it('drops a slot that has nothing eligible and reports it', () => {
    const settings = { ...DEFAULT_SETTINGS, equipment: DEFAULT_SETTINGS.equipment.filter((t) => t !== 'mx.leg_ext') };
    const plan = generate(input({ day: 'legs', length: 'long', settings }));
    expect(plan.droppedSlots).toContain('legs.quad-iso');
    expect(ids(plan)).not.toContain('leg-extension');
  });

  it('quick sessions only contain priority 1–2 slots', () => {
    const plan = generate(input({ length: 'quick' }));
    const slots = TEMPLATES.push.slots.filter((s) => s.priority <= 2).map((s) => s.id);
    for (const item of plan.items) expect(slots).toContain(item.slotId);
  });

  it('trims accessories to fit the time budget but keeps anchors', () => {
    for (const day of DAYS) {
      for (const length of ['quick', 'standard', 'long'] as const) {
        const plan = generate(input({ day, length }));
        const anchors = plan.items.filter((i) => i.role === 'anchor');
        expect(anchors).toHaveLength(2);
        if (plan.items.length > 2) expect(plan.estimatedSec).toBeLessThanOrEqual(BUDGET_SEC[length]);
      }
    }
  });

  it('gives different accessory picks for different seeds', () => {
    const plans = new Set(Array.from({ length: 10 }, (_, seed) => ids(generate(input({ seed: seed + 1 }))).join(',')));
    expect(plans.size).toBeGreaterThan(1);
  });

  it('promotes a topped-out bodyweight exercise to the next variant', () => {
    const settings = { ...DEFAULT_SETTINGS, equipment: DEFAULT_SETTINGS.equipment.filter((t) => t !== 'mx.pec_fly') };
    const history = {
      'pushup-handles': [
        { sessionId: 'a', date: NOW - 3 * 86_400_000, repMin: 10, repMax: 15, plannedSets: 3, sets: [15, 15, 15].map((reps) => ({ reps, load: 0 })), warmups: [] },
      ],
    };
    const plan = generate(input({ length: 'long', settings, history }));
    const chest = plan.items.find((i) => i.slotId === 'push.chest-iso');
    expect(chest?.exerciseId).toBe('decline-pushup');
  });

  it('property: any equipment subset yields eligible, unique plans and never throws', () => {
    fc.assert(
      fc.property(
        fc.subarray([...EQUIPMENT_TAGS]),
        fc.constantFrom(...DAYS),
        fc.constantFrom('quick' as const, 'standard' as const, 'long' as const),
        fc.integer({ min: 1, max: 2 ** 31 }),
        (equipment, day, length, seed) => {
          const settings = { ...DEFAULT_SETTINGS, equipment };
          const plan = generate(input({ day, length, seed, settings }));
          const have = new Set<string>(equipment);
          const exerciseIds = ids(plan);
          expect(new Set(exerciseIds).size).toBe(exerciseIds.length);
          for (const id of exerciseIds) expect(isEligible(library.get(id)!.requires, have)).toBe(true);
          expect(plan.items.map((i) => i.position)).toEqual(plan.items.map((_, i) => i));
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('variety', () => {
  const slotOrder = (plan: ReturnType<typeof generate>) => plan.items.map((i) => i.slotId).join(',');
  const seeds = Array.from({ length: 30 }, (_, i) => i + 1);

  it('keeps anchors first and pinned slots (finisher, core) last', () => {
    for (const seed of seeds) {
      const push = generate(input({ seed, length: 'long' }));
      expect(push.items.slice(0, 2).map((i) => i.role)).toEqual(['anchor', 'anchor']);
      // Pinned slots keep the template's order: push-ups to failure, then abs.
      expect(push.items.slice(-2).map((i) => i.slotId)).toEqual(['push.finisher', 'push.core']);
      const legs = generate(input({ seed, day: 'legs', length: 'long' }));
      expect(ids(legs).slice(0, 2)).toEqual(['back-squat', 'romanian-deadlift']);
      if (legs.items.some((i) => i.slotId === 'legs.core')) expect(legs.items.at(-1)?.slotId).toBe('legs.core');
    }
  });

  it('shuffles the accessory order between sessions', () => {
    for (const day of DAYS) {
      const orders = new Set(seeds.slice(0, 20).map((seed) => slotOrder(generate(input({ day, seed })))));
      expect(orders.size, day).toBeGreaterThan(2);
    }
  });

  it('renumbers positions to match the shuffled order', () => {
    const plan = generate(input({ seed: 99, length: 'long' }));
    expect(plan.items.map((i) => i.position)).toEqual(plan.items.map((_, i) => i));
  });

  it('keeps the picks themselves independent of the ordering shuffle', () => {
    for (const seed of seeds.slice(0, 10)) {
      const plan = generate(input({ seed }));
      const bySlot = new Map(plan.items.map((i) => [i.slotId, i.exerciseId]));
      expect(bySlot.size).toBe(plan.items.length);
    }
  });

  it('penalises recency in steps: last session most, three sessions ago least', () => {
    const count = (recent: string[][]) =>
      seeds.concat(seeds.map((s) => s + 100)).filter((seed) => ids(generate(input({ seed, recent }))).includes('triceps-pushdown')).length;
    const last = count([['triceps-pushdown'], [], []]);
    const threeAgo = count([[], [], ['triceps-pushdown']]);
    const never = count([]);
    expect(last).toBeLessThan(threeAgo);
    expect(threeAgo).toBeLessThanOrEqual(never);
  });

  it('reaches beyond the slot’s list when every candidate was trained last session', () => {
    // Hamstrings & glutes lists the seated curl and the kickback; once both were just done, a widened hinge rotates in.
    const listed = ['seated-leg-curl', 'cable-kickback'];
    let rotated = 0;
    for (const seed of seeds) {
      const plan = generate(input({ seed, day: 'legs', recent: [listed] }));
      const hams = plan.items.find((i) => i.slotId === 'legs.hams');
      if (hams && !listed.includes(hams.exerciseId)) rotated++;
    }
    expect(rotated).toBeGreaterThan(25);
    const fresh = generate(input({ day: 'legs' })).items.find((i) => i.slotId === 'legs.hams');
    expect(listed).toContain(fresh?.exerciseId);
  });

  it('lets a same-family variation in rather than repeat last session’s pick', () => {
    // The lat pulldown anchor blocks the other pulldowns by family, leaving one strict option.
    let rotated = 0;
    for (const seed of seeds) {
      const plan = generate(input({ seed, day: 'pull', recent: [['straight-arm-pulldown']] }));
      const lats = plan.items.find((i) => i.slotId === 'pull.vertical-2');
      if (lats && lats.exerciseId !== 'straight-arm-pulldown') rotated++;
    }
    expect(rotated).toBeGreaterThan(25);
  });

  it('never widens into a second lift from a family already in the plan (no deadlift after RDL)', () => {
    for (const seed of seeds) {
      const plan = generate(input({ seed, day: 'legs', length: 'long', recent: [['seated-leg-curl', 'good-morning']] }));
      const families = plan.items.map((i) => library.get(i.exerciseId)!.family);
      expect(families.filter((f) => f === 'deadlift'), String(seed)).toHaveLength(1);
    }
  });
});

describe('cable attachments in the rotation', () => {
  const seeds = Array.from({ length: 30 }, (_, i) => i + 1);
  const CRUNCHES = ['cable-crunch', 'seated-cable-crunch', 'standing-cable-crunch', 'cable-twist-crunch', 'cable-reverse-crunch', 'ab-crunch-machine'];
  const without = (...tags: string[]) => ({ ...DEFAULT_SETTINGS, equipment: DEFAULT_SETTINGS.equipment.filter((t) => !tags.includes(t)) });

  it('closes Standard Push and Pull days with a weighted crunch, inside the time budget', () => {
    for (const day of ['push', 'pull'] as const) {
      for (const seed of seeds) {
        const plan = generate(input({ day, seed }));
        const last = plan.items.at(-1)!;
        expect(last.slotId, `${day} ${seed}`).toBe(`${day}.core`);
        expect(CRUNCHES).toContain(last.exerciseId);
        expect(last.sets.map((s) => s.targetReps)).toEqual([10, 10, 10]);
        expect(plan.trimmedSlots).toEqual([]);
        expect(plan.estimatedSec).toBeLessThanOrEqual(BUDGET_SEC.standard);
      }
    }
  });

  it('keeps abs in Long days and out of Quick ones', () => {
    for (const day of ['push', 'pull', 'legs'] as const) {
      expect(generate(input({ day, length: 'long' })).items.at(-1)?.slotId).toBe(`${day}.core`);
      expect(generate(input({ day, length: 'quick' })).items.some((i) => i.slotId.endsWith('.core'))).toBe(false);
    }
    // Legs is the longest day: its core slot stays a Long-only extra.
    expect(generate(input({ day: 'legs' })).items.some((i) => i.slotId === 'legs.core')).toBe(false);
  });

  it('rotates through the crunch variations', () => {
    const picks = new Set(seeds.map((seed) => generate(input({ seed })).items.at(-1)!.exerciseId));
    expect(picks.size).toBeGreaterThan(3);
  });

  it('takes turns between the leg curl and the cable kickback on Legs, Quick included', () => {
    const picks: string[] = [];
    let repeats = 0;
    for (let run = 0; run < 20; run++) {
      let recent: string[][] = [];
      let previous: string | null = null;
      for (let session = 0; session < 8; session++) {
        const plan = generate(input({ day: 'legs', length: 'quick', seed: run * 1000 + session, recent }));
        expect(plan.items).toHaveLength(4);
        const pick = plan.items.find((i) => i.slotId === 'legs.hams')!.exerciseId;
        if (pick === previous) repeats++;
        picks.push(pick);
        previous = pick;
        recent = [ids(plan), ...recent].slice(0, 3);
      }
    }
    expect(repeats).toBe(0);
    const share = (id: string) => picks.filter((p) => p === id).length / picks.length;
    expect(share('seated-leg-curl')).toBeGreaterThan(0.4);
    expect(share('cable-kickback')).toBeGreaterThan(0.4);
  });

  it('brings kickbacks and hip adduction into the Standard glute slot', () => {
    const picks = new Set(
      seeds.concat(seeds.map((s) => s + 100)).map((seed) => generate(input({ day: 'legs', seed })).items.find((i) => i.slotId === 'legs.glutes')?.exerciseId),
    );
    expect(picks).toContain('cable-hip-adduction');
    // The kickback is one exercise: never in both the hamstring and the glute slot of a day.
    for (const seed of seeds) {
      const plan = ids(generate(input({ day: 'legs', length: 'long', seed })));
      expect(plan.filter((id) => id === 'cable-kickback').length).toBeLessThanOrEqual(1);
    }
  });

  it('plans nothing that needs a strap that is switched off', () => {
    const noAnkle = without('cable.ankle_strap');
    for (const seed of seeds) {
      for (const day of ['push', 'pull', 'legs'] as const) {
        const plan = ids(generate(input({ day, length: 'long', seed, settings: noAnkle })));
        for (const id of ['cable-kickback', 'cable-hip-adduction', 'cable-reverse-crunch']) expect(plan).not.toContain(id);
      }
    }
    // No ab strap and no rope: the machine crunch still closes the day.
    const machineOnly = without('cable.ab_strap', 'cable.ankle_strap');
    expect(generate(input({ settings: machineOnly })).items.at(-1)).toMatchObject({ slotId: 'push.core', exerciseId: 'ab-crunch-machine' });
  });
});

describe('alternatives', () => {
  it('returns up to 5 eligible options, excluding the current exercise and the rest of the plan', () => {
    const plan = generate(input());
    const triceps = plan.items.find((i) => i.slotId === 'push.triceps')!;
    const alts = alternatives({ ...input(), plan, position: triceps.position });
    expect(alts.length).toBeGreaterThan(0);
    expect(alts.length).toBeLessThanOrEqual(5);
    const planIds = new Set(ids(plan));
    for (const alt of alts) {
      expect(planIds.has(alt.exerciseId)).toBe(false);
      expect(alt.slotId).toBe('push.triceps');
      expect(alt.sets.length).toBeGreaterThan(0);
    }
  });

  it('returns an empty list for an unknown position', () => {
    const plan = generate(input());
    expect(alternatives({ ...input(), plan, position: 999 })).toEqual([]);
  });
});

describe('bodyweight promotion over time', () => {
  it('keeps you on the variant you have been training even after the old one goes stale', () => {
    const settings = { ...DEFAULT_SETTINGS, equipment: DEFAULT_SETTINGS.equipment.filter((t) => t !== 'mx.pec_fly' && t !== 'pushup_handles') };
    const day = 86_400_000;
    const exposure = (daysAgo: number, reps: number[]) => ({ sessionId: `s${daysAgo}`, date: NOW - daysAgo * day, repMin: 10, repMax: 15, plannedSets: reps.length, sets: reps.map((r) => ({ reps: r, load: 0 })), warmups: [] });
    const history = {
      // pec-fly and handles are off, so chest-iso starts from the next candidate in the chain family.
      'incline-pushup': [exposure(60, [15, 15, 15])],
      pushup: [exposure(3, [12, 12, 11]), exposure(10, [11, 11, 10])],
    };
    const templates = { ...TEMPLATES, push: { ...TEMPLATES.push, slots: TEMPLATES.push.slots.map((s) => (s.id === 'push.chest-iso' ? { ...s, candidates: ['incline-pushup'] } : s)) } };
    const plan = generate(input({ length: 'long', settings, history, templates }));
    const chest = plan.items.find((i) => i.slotId === 'push.chest-iso');
    expect(chest?.exerciseId).toBe('pushup');
    expect(chest?.sets.map((s) => s.targetReps)).toEqual([13, 13, 12]);
  });
});
