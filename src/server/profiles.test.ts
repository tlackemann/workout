import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from './app.ts';
import { openDb, type DbHandle } from './db/client.ts';
import { createStore, type Repositories, type Store } from './repositories/index.ts';
import type { BaseDeps } from './services/deps.ts';
import type { HomeDto } from './services/sessionService.ts';
import type { SessionDto } from './services/sessionDto.ts';
import type { StretchSessionDto } from './services/stretchDto.ts';
import { indexLibrary } from '../core/library/index.ts';
import { MAX_PROFILES, PROFILE_HEADER, type ProfileSummary } from '../core/profile.ts';
import { reduce } from '../core/session/reducer.ts';
import type { SessionState, SetLog } from '../core/session/types.ts';
import { DEFAULT_SETTINGS, type Prefs, type Settings } from '../core/settings.ts';
import type { StatsDto } from '../core/stats/index.ts';
import { indexStretches } from '../core/stretch/schema.ts';
import { LIBRARY } from '../data/library.ts';
import { STRETCH_TEMPLATE } from '../data/stretchTemplate.ts';
import { STRETCHES } from '../data/stretches.ts';
import { TEMPLATES } from '../data/templates.ts';

const TOM = 1;

let handle: DbHandle;
let store: Store;
let app: App;
let clock: number;
let ids: number;
let media: { bundled: string; overrides: string };

function makeDeps(): BaseDeps {
  return {
    store,
    backup: handle.backup,
    library: indexLibrary(LIBRARY),
    templates: TEMPLATES,
    stretchLibrary: indexStretches(STRETCHES),
    stretchTemplate: STRETCH_TEMPLATE,
    now: () => clock,
    newId: () => `id-${++ids}`,
    newSeed: () => 1000 + ids,
  };
}

function boot(path = ':memory:') {
  handle = openDb(path, 'drizzle', { now: () => clock });
  store = createStore(handle.db);
  app = createApp(makeDeps(), { media, rateLimit: { limit: 10_000, windowMs: 60_000 } });
}

beforeEach(() => {
  clock = Date.UTC(2026, 11, 2, 12);
  ids = 0;
  const root = mkdtempSync(join(tmpdir(), 'gymtv-profiles-'));
  media = { bundled: join(root, 'bundled'), overrides: join(root, 'overrides') };
  boot();
});

afterEach(() => handle.close());

interface Reply<T> {
  readonly status: number;
  readonly success: boolean;
  readonly data: T;
  readonly error: string | null;
  readonly cache: string | null;
}

/** `as`: the profile id sent in the header (a number, a raw string, or null for no header). */
async function call<T = unknown>(method: string, path: string, as: number | string | null, body?: unknown): Promise<Reply<T>> {
  const res = await app.request(path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(as === null ? {} : { [PROFILE_HEADER]: String(as) }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as { success: boolean; data: T; error: string | null };
  return { status: res.status, ...json, cache: res.headers.get('cache-control') };
}

async function addProfile(name: string, copyFrom?: number): Promise<number> {
  const res = await call<ProfileSummary>('POST', '/api/profiles', null, { name, copyFrom });
  expect(res.status).toBe(201);
  return res.data.id;
}

function completeAll(state: SessionState): SessionState {
  let s = state;
  let t = clock;
  while (s.phase !== 'done') {
    t += 1000;
    s = reduce(s, { type: 'OK', now: t });
  }
  return s;
}

/** Plan, start and finish a quick workout as `profile`, every target logged as hit. */
async function finishWorkout(profile: number, day = 'push'): Promise<SessionDto> {
  const planned = await call<SessionDto>('POST', '/api/sessions', profile, { day, length: 'quick' });
  const started = await call<SessionDto>('POST', `/api/sessions/${planned.data.id}/start`, profile, {});
  const done = completeAll(started.data.state!);
  const saved = await call<SessionDto>('PUT', `/api/sessions/${planned.data.id}/state`, profile, { state: done });
  expect(saved.data.status).toBe('completed');
  return saved.data;
}

const log = (overrides: Partial<SetLog> = {}): SetLog => ({
  position: 0,
  setIndex: 0,
  exerciseId: 'bench-press',
  kind: 'working',
  reps: 8,
  load: 135,
  targetReps: 8,
  targetLoad: 135,
  repMin: 6,
  repMax: 10,
  plannedSets: 1,
  loggedAt: clock,
  ...overrides,
});

describe('repositories are scoped to one profile', () => {
  let tom: Repositories;
  let sam: Repositories;

  beforeEach(() => {
    const samId = store.profiles.create('Sam', clock).id;
    tom = store.forProfile(TOM);
    sam = store.forProfile(samId);
    tom.sessions.create({ id: 'lift', day: 'push', status: 'completed', length: 'quick', seed: 1, planJson: '{}', schemaVersion: 1, createdAt: clock, startedAt: clock, endedAt: clock });
    tom.setLogs.upsertMany('lift', [log()]);
    tom.ratings.set('lift', { position: 0, exerciseId: 'bench-press', rating: 'hold', ratedAt: clock });
    tom.stretch.create({ id: 'stretch', status: 'completed', length: 'quick', seed: 1, planJson: '{}', createdAt: clock, startedAt: clock, endedAt: clock });
    tom.prefs.set('bench-press', { favorite: true, banned: false, startLoad: 95 }, clock);
  });

  const reads: readonly [string, (repos: Repositories) => unknown, unknown][] = [
    ['sessions.findById', (r) => r.sessions.findById('lift'), null],
    ['sessions.findByStatus', (r) => r.sessions.findByStatus('completed'), []],
    ['sessions.list', (r) => r.sessions.list(10), []],
    ['sessions.recentFinished (any day)', (r) => r.sessions.recentFinished(null, 10), []],
    ['sessions.recentFinished (one day)', (r) => r.sessions.recentFinished('push', 10), []],
    ['sessions.finishedFacts', (r) => r.sessions.finishedFacts(), []],
    ['setLogs.forSession', (r) => r.setLogs.forSession('lift'), []],
    ['setLogs.history', (r) => r.setLogs.history(), {}],
    ['setLogs.history (excluding one)', (r) => r.setLogs.history('other'), {}],
    ['setLogs.finishedWorkingSets', (r) => r.setLogs.finishedWorkingSets(), []],
    ['ratings.forSession', (r) => r.ratings.forSession('lift'), new Map()],
    ['ratings.all', (r) => r.ratings.all(), []],
    ['stretch.findById', (r) => r.stretch.findById('stretch'), null],
    ['stretch.findByStatus', (r) => r.stretch.findByStatus('completed'), []],
    ['stretch.listFinished', (r) => r.stretch.listFinished(10), []],
    ['stretch.finishedEndTimes', (r) => r.stretch.finishedEndTimes(), []],
    ['prefs.all', (r) => r.prefs.all(), {}],
    ['a transaction', (r) => r.transaction((inner) => inner.sessions.findById('lift')), null],
    ['a transaction (set logs)', (r) => r.transaction((inner) => inner.setLogs.history()), {}],
  ];

  it.each(reads)('%s shows the owner their data and nobody else', (_name, read, empty) => {
    expect(read(sam)).toEqual(empty);
    expect(read(tom)).not.toEqual(empty);
  });

  it('writes by id don’t reach another profile’s rows', () => {
    expect(sam.sessions.update('lift', { status: 'abandoned' })).toBeNull();
    sam.sessions.remove('lift');
    expect(sam.stretch.update('stretch', { status: 'abandoned' })).toBeNull();
    sam.stretch.remove('stretch');
    expect(() => sam.setLogs.upsertMany('lift', [log({ reps: 1 })])).toThrow(/does not belong/);
    expect(() => sam.ratings.set('lift', { position: 0, exerciseId: 'bench-press', rating: 'back', ratedAt: clock })).toThrow(/does not belong/);

    expect(tom.sessions.findById('lift')?.status).toBe('completed');
    expect(tom.stretch.findById('stretch')?.status).toBe('completed');
    expect(tom.setLogs.forSession('lift')).toMatchObject([{ reps: 8 }]);
    expect(tom.ratings.forSession('lift')).toEqual(new Map([[0, 'hold']]));
    expect(tom.setLogs.history()['bench-press']?.[0]?.rating).toBe('hold');
  });

  it('keeps favourites and bans per profile, even for the same exercise', () => {
    sam.prefs.set('bench-press', { favorite: false, banned: true, startLoad: null }, clock);
    expect(tom.prefs.all()['bench-press']).toEqual({ favorite: true, banned: false, startLoad: 95 });
    expect(sam.prefs.all()['bench-press']).toEqual({ favorite: false, banned: true, startLoad: null });
  });

  it('shares the gym settings and keeps the personal ones apart', () => {
    tom.settings.save({ ...DEFAULT_SETTINGS, barWeight: 35, equipment: ['barbell'], changeoverSec: 60, defaultLength: 'long' }, clock);
    expect(sam.settings.get()).toMatchObject({ barWeight: 35, equipment: ['barbell'], changeoverSec: 30, defaultLength: 'standard' });

    sam.settings.save({ ...sam.settings.get(), barWeight: 45, changeoverSec: 15 }, clock);
    expect(tom.settings.get()).toMatchObject({ barWeight: 45, equipment: ['barbell'], changeoverSec: 60, defaultLength: 'long' });
  });
});

describe('profiles API', () => {
  it('starts with Tom alone', async () => {
    const res = await call<ProfileSummary[]>('GET', '/api/profiles', null);
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject([{ id: TOM, name: 'Tom', workouts: 0, stretches: 0, lastTrainedAt: null }]);
  });

  it('adds a profile with a tidied name and an empty history', async () => {
    await finishWorkout(TOM);
    const res = await call<ProfileSummary>('POST', '/api/profiles', null, { name: '  sAM ' });
    expect(res.status).toBe(201);
    expect(res.data).toMatchObject({ id: 2, name: 'Sam', workouts: 0, stretches: 0, lastTrainedAt: null, createdAt: clock });

    const list = await call<ProfileSummary[]>('GET', '/api/profiles', null);
    expect(list.data.map((p) => [p.name, p.workouts])).toEqual([['Tom', 1], ['Sam', 0]]);
    expect(list.data[0]!.lastTrainedAt).toBeGreaterThan(clock);
  });

  it('counts stretch sessions in a profile’s summary', async () => {
    const planned = await call<StretchSessionDto>('POST', '/api/stretch', TOM, { length: 'quick' });
    await call('POST', `/api/stretch/${planned.data.id}/start`, TOM, {});
    clock += 60_000;
    await call('POST', `/api/stretch/${planned.data.id}/finish`, TOM, { endedEarly: true, completed: [0], skipped: [] });
    const list = await call<ProfileSummary[]>('GET', '/api/profiles', null);
    expect(list.data[0]).toMatchObject({ workouts: 0, stretches: 1, lastTrainedAt: clock });
  });

  it('rejects names that are empty, too long, punctuated or already taken', async () => {
    for (const name of ['', '   ', 'A'.repeat(13), 'Sam!', 7]) {
      expect((await call('POST', '/api/profiles', null, { name })).status).toBe(400);
    }
    const taken = await call('POST', '/api/profiles', null, { name: 'TOM' });
    expect(taken).toMatchObject({ status: 409, error: 'There’s already a profile called Tom' });
    expect((await call<ProfileSummary[]>('GET', '/api/profiles', null)).data).toHaveLength(1);
  });

  it(`stops at ${MAX_PROFILES} profiles`, async () => {
    for (let i = 2; i <= MAX_PROFILES; i++) await addProfile(`Lifter ${i}`);
    const res = await call('POST', '/api/profiles', null, { name: 'One More' });
    expect(res).toMatchObject({ status: 409, error: `You can have up to ${MAX_PROFILES} profiles` });
  });

  it('starts a new profile from another’s personal settings, but not their history or favourites', async () => {
    await call('PUT', '/api/settings', TOM, { ...DEFAULT_SETTINGS, changeoverSec: 60, audio: { enabled: true, volume: 0.3, keepAlive: true } });
    await call('PUT', '/api/exercises/bench-press/prefs', TOM, { favorite: true, banned: false, startLoad: 95 });
    await finishWorkout(TOM);

    const sam = await addProfile('Sam', TOM);
    expect((await call<Settings>('GET', '/api/settings', sam)).data).toMatchObject({ changeoverSec: 60, audio: { volume: 0.3, keepAlive: true } });
    expect((await call<Prefs>('GET', '/api/prefs', sam)).data).toEqual({});
    expect((await call<SessionDto[]>('GET', '/api/sessions', sam)).data).toEqual([]);

    // Independent from then on.
    await call('PUT', '/api/settings', sam, { ...DEFAULT_SETTINGS, changeoverSec: 15 });
    expect((await call<Settings>('GET', '/api/settings', TOM)).data.changeoverSec).toBe(60);
  });

  it('starts from the defaults when there is nobody to copy', async () => {
    await call('PUT', '/api/settings', TOM, { ...DEFAULT_SETTINGS, changeoverSec: 60 });
    const sam = await addProfile('Sam');
    const ghost = await addProfile('Ghost', 99);
    expect((await call<Settings>('GET', '/api/settings', sam)).data.changeoverSec).toBe(30);
    expect((await call<Settings>('GET', '/api/settings', ghost)).data.changeoverSec).toBe(30);
  });

  it('won’t delete the last profile, or one that doesn’t exist', async () => {
    expect(await call('DELETE', `/api/profiles/${TOM}`, null, {})).toMatchObject({ status: 409, error: 'The last profile can’t be deleted' });
    expect((await call('DELETE', '/api/profiles/42', null, {})).status).toBe(404);
    expect((await call('DELETE', '/api/profiles/abc', null, {})).status).toBe(400);
    // Writes must be JSON, like every other mutation.
    expect((await app.request('/api/profiles/1', { method: 'DELETE' })).status).toBe(415);
  });

  it('deletes a profile with everything it owns and nothing else', async () => {
    const sam = await addProfile('Sam', TOM);
    await finishWorkout(TOM);
    await finishWorkout(sam);
    await call('PUT', '/api/exercises/bench-press/prefs', sam, { favorite: true, banned: false, startLoad: null });
    await call('PUT', '/api/settings', sam, { ...DEFAULT_SETTINGS, barWeight: 35, changeoverSec: 15 });
    const stretch = await call<StretchSessionDto>('POST', '/api/stretch', sam, { length: 'quick' });
    const rows = (table: string) => (handle.db.get(sql.raw(`SELECT count(*) AS n FROM ${table}`)) as { n: number }).n;
    const tomSets = store.forProfile(TOM).setLogs.history();
    expect(rows('sessions')).toBe(2);

    expect(await call('DELETE', `/api/profiles/${sam}`, null, {})).toMatchObject({ status: 200, data: { id: sam } });

    expect((await call<ProfileSummary[]>('GET', '/api/profiles', null)).data.map((p) => p.name)).toEqual(['Tom']);
    expect(rows('sessions')).toBe(1);
    expect(rows('stretch_sessions')).toBe(0);
    expect(rows('profile_exercise_prefs')).toBe(0);
    // Hers was the only personal settings row (Tom never changed his from the defaults).
    expect(rows('profile_settings')).toBe(0);
    expect(rows('gym_settings')).toBe(1);
    expect(store.forProfile(TOM).setLogs.history()).toEqual(tomSets);
    expect(rows('set_logs')).toBe(Object.values(tomSets).flat().reduce((n, e) => n + e.sets.length + e.warmups.length, 0));
    // The gym is shared: what Sam set for it stays; Tom's personal settings were never hers to change.
    expect((await call<Settings>('GET', '/api/settings', TOM)).data).toMatchObject({ barWeight: 35, changeoverSec: 30 });
    // Her id is gone for good, also for a device that still remembers it.
    expect(await call('GET', `/api/stretch/${stretch.data.id}`, sam)).toMatchObject({ status: 404, data: { code: 'profile_not_found' } });
    expect(await addProfile('Ann')).toBe(sam + 1);
  });

  it('copies the database aside before deleting a profile', async () => {
    handle.close();
    const dir = mkdtempSync(join(tmpdir(), 'gymtv-profiles-db-'));
    boot(join(dir, 'workout.db'));
    const sam = await addProfile('Sam Smith');
    await finishWorkout(sam);

    await call('DELETE', `/api/profiles/${sam}`, null, {});
    const backups = readdirSync(join(dir, 'backups'));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^workout-before-deleting-sam-smith-\d{8}-\d{6}\.db$/);

    // The copy still has her.
    const copy = openDb(join(dir, 'backups', backups[0]!), 'drizzle');
    expect(createStore(copy.db).profiles.list().map((p) => p.name)).toEqual(['Tom', 'Sam Smith']);
    expect(createStore(copy.db).forProfile(sam).sessions.list(10)).toHaveLength(1);
    copy.close();
  });
});

describe('which profile a request acts as', () => {
  it('needs no header while Tom is the only profile (a TV on the old bundle)', async () => {
    const res = await call<HomeDto>('GET', '/api/sessions/home', null);
    expect(res).toMatchObject({ status: 200, data: { nextDay: 'push' } });
    await finishWorkout(TOM);
    expect((await call<SessionDto[]>('GET', '/api/sessions', null)).data).toHaveLength(1);
  });

  it('refuses to guess once there are two', async () => {
    await addProfile('Sam');
    expect(await call('GET', '/api/sessions/home', null)).toMatchObject({ status: 400, success: false, data: { code: 'profile_required' } });
    expect((await call('POST', '/api/sessions', null, { day: 'push' })).status).toBe(400);
    expect((await call('PUT', '/api/settings', null, DEFAULT_SETTINGS)).status).toBe(400);
  });

  it('says so when the profile is gone', async () => {
    const res = await call('GET', '/api/settings', 99);
    expect(res).toMatchObject({ status: 404, error: 'Profile not found', data: { code: 'profile_not_found' } });
  });

  it('treats a header that isn’t an id as a mistake, never as "no header"', async () => {
    for (const bad of ['undefined', 'null', 'abc', '0', '-1', '1.5', '1 OR 1=1']) {
      const res = await call('GET', '/api/settings', bad);
      expect(res).toMatchObject({ status: 400, error: 'Invalid profile id', data: null });
    }
  });

  it('never applies to profiles, media or health, whatever the header says', async () => {
    mkdirSync(join(media.bundled, 'Barbell_Bench_Press_-_Medium_Grip'), { recursive: true });
    writeFileSync(join(media.bundled, 'Barbell_Bench_Press_-_Medium_Grip', '0.webp'), 'frame');
    await addProfile('Sam');
    for (const header of [null, 99, 'abc']) {
      expect((await call('GET', '/api/profiles', header)).status).toBe(200);
      expect((await call('GET', '/api/health', header)).status).toBe(200);
      const image = await app.request('/api/media/bench-press/0', { headers: header === null ? {} : { [PROFILE_HEADER]: String(header) } });
      expect(image.status).toBe(200);
      expect(image.headers.get('cache-control')).toMatch(/max-age/);
    }
  });

  it('marks profile data as not cacheable', async () => {
    expect((await call('GET', '/api/settings', TOM)).cache).toBe('no-store');
    expect((await call('GET', '/api/sessions/home', TOM)).cache).toBe('no-store');
  });
});

describe('two profiles side by side', () => {
  let sam: number;
  beforeEach(async () => {
    sam = await addProfile('Sam');
  });

  it('gives each their own rotation, history and stats', async () => {
    const lift = await finishWorkout(TOM, 'push');

    expect((await call<HomeDto>('GET', '/api/sessions/home', TOM)).data).toMatchObject({ nextDay: 'pull', last: { day: 'push' } });
    expect((await call<HomeDto>('GET', '/api/sessions/home', sam)).data).toMatchObject({ nextDay: 'push', last: null, active: null });

    expect((await call<SessionDto[]>('GET', '/api/sessions', TOM)).data.map((s) => s.id)).toEqual([lift.id]);
    expect((await call<SessionDto[]>('GET', '/api/sessions', sam)).data).toEqual([]);

    expect((await call<StatsDto>('GET', '/api/stats', TOM)).data.workouts).toBe(1);
    expect((await call<StatsDto>('GET', '/api/stats', sam)).data).toMatchObject({ workouts: 0, lifts: [] });

    const exerciseId = lift.state!.logs[0]!.exerciseId;
    expect((await call<unknown[]>('GET', `/api/exercises/${exerciseId}/history`, TOM)).data).toHaveLength(1);
    expect((await call<unknown[]>('GET', `/api/exercises/${exerciseId}/history`, sam)).data).toEqual([]);
  });

  it('plans from each profile’s own logs', async () => {
    await finishWorkout(TOM, 'push');
    clock += 3 * 86_400_000;
    const tomNext = await call<SessionDto>('POST', '/api/sessions', TOM, { day: 'push', length: 'quick' });
    const samFirst = await call<SessionDto>('POST', '/api/sessions', sam, { day: 'push', length: 'quick' });
    const bench = (dto: SessionDto) => dto.plan.items.find((i) => i.exerciseId === 'bench-press')!;
    expect(bench(tomNext.data).reason).toBe('add_reps');
    expect(bench(samFirst.data)).toMatchObject({ reason: 'first', lastLoad: null });
  });

  it('keeps one person’s planning and starting from sweeping away the other’s', async () => {
    const tomPlan = await call<SessionDto>('POST', '/api/sessions', TOM, { day: 'push', length: 'quick' });
    const samPlan = await call<SessionDto>('POST', '/api/sessions', sam, { day: 'pull', length: 'quick' });
    // Sam planning didn't replace Tom's plan...
    expect((await call<SessionDto>('GET', `/api/sessions/${tomPlan.data.id}`, TOM)).data.status).toBe('planned');

    await call('POST', `/api/sessions/${tomPlan.data.id}/start`, TOM, {});
    await call('POST', `/api/sessions/${samPlan.data.id}/start`, sam, {});
    // ...and Sam starting didn't abandon Tom's workout.
    expect((await call<HomeDto>('GET', '/api/sessions/home', TOM)).data.active?.id).toBe(tomPlan.data.id);
    expect((await call<HomeDto>('GET', '/api/sessions/home', sam)).data.active?.id).toBe(samPlan.data.id);

    const tomStretch = await call<StretchSessionDto>('POST', '/api/stretch', TOM, { length: 'quick' });
    const samStretch = await call<StretchSessionDto>('POST', '/api/stretch', sam, { length: 'quick' });
    await call('POST', `/api/stretch/${tomStretch.data.id}/start`, TOM, {});
    await call('POST', `/api/stretch/${samStretch.data.id}/start`, sam, {});
    expect((await call<StretchSessionDto>('GET', `/api/stretch/${tomStretch.data.id}`, TOM)).data.status).toBe('active');
    expect((await call<HomeDto>('GET', '/api/sessions/home', sam)).data.stretch.activeId).toBe(samStretch.data.id);
  });

  it('answers 404 for another profile’s workout, whatever is tried with it', async () => {
    const lift = await finishWorkout(TOM, 'push');
    const planned = await call<SessionDto>('POST', '/api/sessions', TOM, { day: 'pull', length: 'quick' });
    const stretch = await call<StretchSessionDto>('POST', '/api/stretch', TOM, { length: 'quick' });
    const attempts: readonly [string, string, unknown?][] = [
      ['GET', `/api/sessions/${lift.id}`],
      ['GET', `/api/sessions/${lift.id}/summary`],
      ['PUT', `/api/sessions/${lift.id}/items/0/rating`, { rating: 'back' }],
      ['DELETE', `/api/sessions/${lift.id}`, {}],
      ['PUT', `/api/sessions/${lift.id}/state`, { state: lift.state }],
      ['POST', `/api/sessions/${planned.data.id}/start`, {}],
      ['POST', `/api/sessions/${planned.data.id}/reroll`, {}],
      ['GET', `/api/sessions/${planned.data.id}/items/0/alternatives`],
      ['PUT', `/api/sessions/${planned.data.id}/items/0`, { exerciseId: 'bench-press' }],
      ['GET', `/api/stretch/${stretch.data.id}`],
      ['POST', `/api/stretch/${stretch.data.id}/start`, {}],
      ['POST', `/api/stretch/${stretch.data.id}/reroll`, {}],
      ['POST', `/api/stretch/${stretch.data.id}/finish`, { endedEarly: true, completed: [], skipped: [] }],
      ['DELETE', `/api/stretch/${stretch.data.id}`, {}],
    ];
    for (const [method, path, body] of attempts) {
      const res = await call(method, path, sam, body);
      expect([method, path, res.status]).toEqual([method, path, 404]);
    }
    // Nothing of Tom's moved.
    expect((await call<SessionDto>('GET', `/api/sessions/${lift.id}`, TOM)).data.status).toBe('completed');
    expect((await call<SessionDto>('GET', `/api/sessions/${planned.data.id}`, TOM)).data.status).toBe('planned');
    expect((await call<StretchSessionDto>('GET', `/api/stretch/${stretch.data.id}`, TOM)).data.status).toBe('planned');
  });

  it('keeps favourites, bans and personal settings apart, and the gym in common', async () => {
    await call('PUT', '/api/exercises/bench-press/prefs', TOM, { favorite: false, banned: true, startLoad: null });
    expect((await call<Prefs>('GET', '/api/prefs', sam)).data).toEqual({});
    // Tom's ban doesn't take bench press out of Sam's plan.
    const samPlan = await call<SessionDto>('POST', '/api/sessions', sam, { day: 'push', length: 'quick' });
    const tomPlan = await call<SessionDto>('POST', '/api/sessions', TOM, { day: 'push', length: 'quick' });
    expect(samPlan.data.plan.items.map((i) => i.exerciseId)).toContain('bench-press');
    expect(tomPlan.data.plan.items.map((i) => i.exerciseId)).not.toContain('bench-press');

    await call('PUT', '/api/settings', TOM, { ...DEFAULT_SETTINGS, barWeight: 35, defaultLength: 'long', stretch: { holdSec: 60, setupSec: 10 } });
    expect((await call<Settings>('GET', '/api/settings', sam)).data).toMatchObject({
      barWeight: 35,
      defaultLength: 'standard',
      stretch: { holdSec: 30, setupSec: 10 },
    });
  });
});
