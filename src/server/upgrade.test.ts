import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb, type DbHandle } from './db/client.ts';
import { createStore } from './repositories/index.ts';
import { RECOVERY_TAGS } from '../core/equipment.ts';
import { DEFAULT_SETTINGS, migrateSettings, resolveSettings } from '../core/settings.ts';

const MIGRATIONS = 'drizzle';
/** The schema the deployed app runs today. */
const PRE_PROFILES = ['0000_init', '0001_stretch_sessions'];
const NOW = Date.UTC(2026, 11, 2, 12);

interface JournalEntry {
  readonly tag: string;
  readonly when: number;
}

const journal = (JSON.parse(readFileSync(join(MIGRATIONS, 'meta/_journal.json'), 'utf8')) as { entries: JournalEntry[] }).entries;
const statements = (tag: string) =>
  readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean);

let open: DbHandle | null = null;
afterEach(() => {
  open?.close();
  open = null;
});

/** The schema the deployed app runs now: profiles, no exercise ratings yet. */
const PRE_RATINGS = [...PRE_PROFILES, '0002_profiles'];

/** A database file as an older app left it (pre-profiles unless told otherwise): its schema, stamped migrations, real-looking rows. */
function legacyDb(
  settingsBlob: unknown | null,
  seed: (db: Database.Database) => void = () => {},
  applied: readonly string[] = PRE_PROFILES,
): { path: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'gymtv-upgrade-'));
  const path = join(dir, 'workout.db');
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  for (const tag of applied) for (const statement of statements(tag)) db.exec(statement);
  db.exec('CREATE TABLE IF NOT EXISTS __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)');
  for (const entry of journal.filter((e) => applied.includes(e.tag))) {
    db.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)').run(entry.tag, entry.when);
  }
  if (settingsBlob !== null) db.prepare('INSERT INTO settings (id, json, updated_at) VALUES (1, ?, 111)').run(JSON.stringify(settingsBlob));
  seed(db);
  db.close();
  return { path, dir };
}

function seedHistory(db: Database.Database) {
  const pref = db.prepare('INSERT INTO exercise_prefs (exercise_id, favorite, banned, start_load, updated_at) VALUES (?, ?, ?, ?, ?)');
  pref.run('bench-press', 1, 0, 135, 5);
  pref.run('dips', 0, 1, null, 6);
  const session = db.prepare(
    'INSERT INTO sessions (id, day, status, length, seed, plan_json, schema_version, created_at, started_at, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  session.run('s1', 'push', 'completed', 'standard', 1, '{}', 1, 1000, 1100, 2000);
  session.run('s2', 'pull', 'active', 'quick', 2, '{}', 1, 3000, 3100, null);
  const log = db.prepare(
    'INSERT INTO set_logs (session_id, position, set_index, exercise_id, kind, reps, load, target_reps, target_load, rep_min, rep_max, planned_sets, logged_at) VALUES (?, 0, ?, ?, ?, 8, 135, 8, 135, 6, 10, 3, ?)',
  );
  for (let i = 0; i < 3; i++) log.run('s1', i, 'bench-press', 'working', 1500 + i);
  log.run('s2', 0, 'barbell-row', 'working', 3500);
  db.prepare(
    "INSERT INTO stretch_sessions (id, status, length, seed, plan_json, created_at, started_at, ended_at) VALUES ('t1', 'completed', 'quick', 3, '{}', 4000, 4100, 5000)",
  ).run();
}

/** The driver's own message (drizzle wraps it as the cause of "Failed to run the query"). */
function failure(run: () => unknown): string {
  try {
    run();
    return '';
  } catch (error) {
    const cause = error instanceof Error ? (error.cause ?? error) : error;
    return cause instanceof Error ? cause.message : String(cause);
  }
}

const count = (handle: DbHandle, table: string) =>
  (handle.db.get(sql.raw(`SELECT count(*) AS n FROM ${table}`)) as { n: number }).n;

const CUSTOM = {
  ...DEFAULT_SETTINGS,
  equipment: ['barbell', 'rack', 'foam_roller'],
  barWeight: 35,
  plates: [{ weight: 45, pairs: 2 }],
  changeoverSec: 45,
  defaultLength: 'quick',
  anchors: { push: { 'push.press': 'overhead-press' }, pull: {}, legs: {} },
  audio: { enabled: true, volume: 0.4, keepAlive: true },
  stretch: { holdSec: 45, setupSec: 15 },
};

describe('upgrading a pre-profiles database', () => {
  it('makes everything Tom’s without losing a row', () => {
    const { path } = legacyDb(CUSTOM, seedHistory);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    const store = createStore(open.db);

    expect(store.profiles.list()).toMatchObject([{ id: 1, name: 'Tom' }]);
    expect(open.db.all(sql.raw('SELECT id, profile_id FROM sessions ORDER BY id'))).toEqual([
      { id: 's1', profile_id: 1 },
      { id: 's2', profile_id: 1 },
    ]);
    expect(open.db.all(sql.raw('SELECT id, profile_id FROM stretch_sessions'))).toEqual([{ id: 't1', profile_id: 1 }]);
    expect(count(open, 'set_logs')).toBe(4);

    const tom = store.forProfile(1);
    expect(tom.prefs.all()).toEqual({
      'bench-press': { favorite: true, banned: false, startLoad: 135 },
      dips: { favorite: false, banned: true, startLoad: null },
    });
    expect(tom.sessions.findById('s1')?.status).toBe('completed');
    expect(tom.setLogs.forSession('s1')).toHaveLength(3);
    expect(tom.stretch.findById('t1')?.status).toBe('completed');
  });

  it('gives Tom exactly the settings the old app returned', () => {
    const { path } = legacyDb(CUSTOM);
    const before = resolveSettings(migrateSettings(CUSTOM).value);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    expect(createStore(open.db).forProfile(1).settings.get()).toEqual(before);
    expect(before.barWeight).toBe(35);
    expect(before.stretch).toEqual({ holdSec: 45, setupSec: 15 });
  });

  it('still applies the stretch upgrade to a database that never got it, once', () => {
    const { stretch: _omit, ...preStretch } = DEFAULT_SETTINGS;
    const { path } = legacyDb({ ...preStretch, equipment: ['barbell'] });
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    const tom = createStore(open.db).forProfile(1);
    expect(tom.settings.get().equipment).toEqual(['barbell', ...RECOVERY_TAGS]);
    expect(tom.settings.get().stretch).toEqual(DEFAULT_SETTINGS.stretch);

    // Gear he turns off afterwards stays off on the next boot.
    tom.settings.save({ ...tom.settings.get(), equipment: ['barbell'] }, NOW);
    open.close();
    open = openDb(path, MIGRATIONS, { now: () => NOW + 1 });
    expect(createStore(open.db).forProfile(1).settings.get().equipment).toEqual(['barbell']);
  });

  it('leaves the old tables untouched as a backup', () => {
    const { path } = legacyDb(CUSTOM, seedHistory);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    expect(open.db.all(sql.raw('SELECT id, json, updated_at FROM settings'))).toEqual([{ id: 1, json: JSON.stringify(CUSTOM), updated_at: 111 }]);
    expect(count(open, 'exercise_prefs')).toBe(2);
  });

  it('copies the database aside before migrating, and only then', () => {
    const { path, dir } = legacyDb(CUSTOM, seedHistory);
    const notes: string[] = [];
    open = openDb(path, MIGRATIONS, { now: () => NOW, log: (m) => notes.push(m) });
    const backups = readdirSync(join(dir, 'backups'));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^workout-before-migration-.*\.db$/);
    expect(notes.join('\n')).toMatch(/backups/);

    // The copy is the database as it was: old schema, all rows.
    const copy = new Database(join(dir, 'backups', backups[0]!), { readonly: true });
    expect((copy.prepare('SELECT count(*) AS n FROM set_logs').get() as { n: number }).n).toBe(4);
    expect(copy.prepare("SELECT name FROM sqlite_master WHERE name = 'profiles'").get()).toBeUndefined();
    copy.close();

    open.close();
    open = openDb(path, MIGRATIONS, { now: () => NOW + 1 });
    expect(readdirSync(join(dir, 'backups'))).toHaveLength(1);
  });

  it('changes nothing on the second boot', () => {
    const { path } = legacyDb(CUSTOM, seedHistory);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    const first = open.db.all(sql.raw('SELECT * FROM gym_settings UNION ALL SELECT * FROM profile_settings'));
    open.close();
    open = openDb(path, MIGRATIONS, { now: () => NOW + 60_000 });
    expect(open.db.all(sql.raw('SELECT * FROM gym_settings UNION ALL SELECT * FROM profile_settings'))).toEqual(first);
    expect(count(open, 'profiles')).toBe(1);
    expect(count(open, 'set_logs')).toBe(4);
  });

  it('keeps foreign keys enforced after migrating', () => {
    const { path } = legacyDb(CUSTOM, seedHistory);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    const handle = open;
    const orphan = sql.raw(
      "INSERT INTO sessions (id, profile_id, day, status, length, seed, plan_json, schema_version, created_at) VALUES ('ghost', 99, 'push', 'planned', 'quick', 1, '{}', 1, 1)",
    );
    expect(failure(() => handle.db.run(orphan))).toMatch(/FOREIGN KEY/);
    // Deleting a session still takes its set logs with it.
    handle.db.run(sql.raw("DELETE FROM sessions WHERE id = 's1'"));
    expect(count(handle, 'set_logs')).toBe(1);
  });

  it('refuses to start on a database with broken references', () => {
    const { path } = legacyDb(CUSTOM, (db) => {
      seedHistory(db);
      db.pragma('foreign_keys = OFF');
      db.prepare(
        "INSERT INTO set_logs (session_id, position, set_index, exercise_id, kind, reps, load, target_reps, target_load, rep_min, rep_max, planned_sets, logged_at) VALUES ('gone', 0, 0, 'x', 'working', 1, 1, 1, 1, 1, 1, 1, 1)",
      ).run();
    });
    expect(() => openDb(path, MIGRATIONS, { now: () => NOW })).toThrow(/foreign key/i);
  });
});

describe('upgrading the profiles database to exercise ratings', () => {
  /** Two of Tom's workouts with their sets, written the way the deployed app stores them. */
  function seedLifts(db: Database.Database) {
    const session = db.prepare(
      'INSERT INTO sessions (id, profile_id, day, status, length, seed, plan_json, schema_version, created_at, started_at, ended_at) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    session.run('s1', 'push', 'completed', 'standard', 1, '{}', 1, 1000, 1100, 2000);
    session.run('s2', 'pull', 'completed', 'quick', 2, '{}', 1, 3000, 3100, 4000);
    const log = db.prepare(
      'INSERT INTO set_logs (session_id, position, set_index, exercise_id, kind, reps, load, target_reps, target_load, rep_min, rep_max, planned_sets, logged_at) VALUES (?, 0, ?, ?, ?, 8, 135, 8, 135, 5, 8, 3, ?)',
    );
    for (let i = 0; i < 3; i++) log.run('s1', i, 'bench-press', 'working', 1500 + i);
    for (let i = 0; i < 3; i++) log.run('s2', i, 'barbell-row', 'working', 3500 + i);
  }

  it('adds an empty ratings table and keeps every workout and set', () => {
    const { path, dir } = legacyDb(null, seedLifts, PRE_RATINGS);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    expect(count(open, 'sessions')).toBe(2);
    expect(count(open, 'set_logs')).toBe(6);
    expect(count(open, 'exercise_ratings')).toBe(0);
    // Copied aside first, as before any migration.
    expect(readdirSync(join(dir, 'backups'))).toHaveLength(1);

    const tom = createStore(open.db).forProfile(1);
    expect(tom.setLogs.history()['bench-press']).toMatchObject([{ sessionId: 's1', sets: [{ reps: 8, load: 135 }, { reps: 8, load: 135 }, { reps: 8, load: 135 }], rating: null }]);
  });

  it('stores a rating against an old workout and drops it with that workout', () => {
    const { path } = legacyDb(null, seedLifts, PRE_RATINGS);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    const tom = createStore(open.db).forProfile(1);
    tom.ratings.set('s1', { position: 0, exerciseId: 'bench-press', rating: 'hold', ratedAt: NOW });
    expect(tom.setLogs.history()['bench-press']?.[0]?.rating).toBe('hold');
    expect(tom.setLogs.history()['barbell-row']?.[0]?.rating).toBeNull();
    // A session left out of the history is left out whole.
    expect(tom.setLogs.history('s1')['bench-press']).toBeUndefined();

    tom.sessions.remove('s1');
    expect(count(open, 'exercise_ratings')).toBe(0);
    expect(count(open, 'set_logs')).toBe(3);
  });

  it('is applied once', () => {
    const { path, dir } = legacyDb(null, seedLifts, PRE_RATINGS);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    createStore(open.db).forProfile(1).ratings.set('s2', { position: 0, exerciseId: 'barbell-row', rating: 'back', ratedAt: NOW });
    open.close();
    open = openDb(path, MIGRATIONS, { now: () => NOW + 60_000 });
    expect(count(open, 'exercise_ratings')).toBe(1);
    expect(readdirSync(join(dir, 'backups'))).toHaveLength(1);
  });
});

describe('damaged or unusual stored settings', () => {
  it('boots on defaults when the old settings row is not JSON, and leaves it alone', () => {
    const { path } = legacyDb(null, (db) => {
      db.prepare("INSERT INTO settings (id, json, updated_at) VALUES (1, '{not json', 111)").run();
    });
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    expect(createStore(open.db).forProfile(1).settings.get()).toEqual(DEFAULT_SETTINGS);
    expect(open.db.all(sql.raw('SELECT json FROM settings'))).toEqual([{ json: '{not json' }]);
    expect(count(open, 'gym_settings')).toBe(0);
  });

  it('reads a corrupt half as "nothing stored" instead of failing every request', () => {
    open = openDb(':memory:', MIGRATIONS, { now: () => NOW });
    const tom = createStore(open.db).forProfile(1);
    tom.settings.save({ ...DEFAULT_SETTINGS, barWeight: 35, changeoverSec: 45 }, NOW);
    open.db.run(sql.raw("UPDATE gym_settings SET json = 'oops'"));
    expect(tom.settings.get()).toMatchObject({ barWeight: 45, changeoverSec: 45 });
  });

  it('does nothing when there were no settings to move', () => {
    const { path } = legacyDb(null, seedHistory);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    expect(count(open, 'gym_settings')).toBe(0);
    expect(count(open, 'profile_settings')).toBe(0);
    expect(createStore(open.db).forProfile(1).settings.get()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('backups', () => {
  it('never overwrites an earlier copy, even within the same second', () => {
    const { path, dir } = legacyDb(CUSTOM);
    open = openDb(path, MIGRATIONS, { now: () => NOW });
    const first = open.backup('Before deleting Sam!');
    const second = open.backup('Before deleting Sam!');
    expect(first).toMatch(/backups\/workout-before-deleting-sam-20261202-120000\.db$/);
    expect(second).toMatch(/backups\/workout-before-deleting-sam-20261202-120000-2\.db$/);
    expect(readdirSync(join(dir, 'backups'))).toHaveLength(3);
  });
});

describe('a fresh database', () => {
  it('starts with one profile, Tom, on default settings', () => {
    open = openDb(':memory:', MIGRATIONS, { now: () => NOW });
    const store = createStore(open.db);
    expect(store.profiles.list()).toMatchObject([{ id: 1, name: 'Tom' }]);
    expect(store.forProfile(1).settings.get()).toEqual(DEFAULT_SETTINGS);
    expect(open.backup('anything')).toBeNull();
  });
});
