import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * People who train here. Profile 1 ("Tom") owns everything logged before profiles existed.
 * Ids are never reused (AUTOINCREMENT), so a device remembering a deleted profile can't land on a new one.
 */
export const profiles = sqliteTable(
  'profiles',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('profiles_name_unique').on(t.name)],
);

/** The gym itself (equipment, bar and plates, machine stacks): one row shared by every profile. */
export const gymSettings = sqliteTable('gym_settings', {
  id: integer('id').primaryKey(),
  json: text('json').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/** One person's choices (main lifts, timers, progression, sound). */
export const profileSettings = sqliteTable('profile_settings', {
  profileId: integer('profile_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  json: text('json').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const exercisePrefs = sqliteTable(
  'profile_exercise_prefs',
  {
    profileId: integer('profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id').notNull(),
    favorite: integer('favorite', { mode: 'boolean' }).notNull().default(false),
    banned: integer('banned', { mode: 'boolean' }).notNull().default(false),
    startLoad: real('start_load'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.exerciseId] })],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    /**
     * The database column has DEFAULT 1 (migration 0002: it made every existing row Tom's).
     * It is deliberately not declared here, so an insert that forgets the profile fails to compile.
     */
    profileId: integer('profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    day: text('day', { enum: ['push', 'pull', 'legs'] }).notNull(),
    status: text('status', { enum: ['planned', 'active', 'completed', 'ended_early', 'abandoned'] }).notNull(),
    length: text('length', { enum: ['quick', 'standard', 'long'] }).notNull(),
    seed: integer('seed').notNull(),
    planJson: text('plan_json').notNull(),
    stateJson: text('state_json'),
    stateRev: integer('state_rev').notNull().default(0),
    schemaVersion: integer('schema_version').notNull(),
    createdAt: integer('created_at').notNull(),
    startedAt: integer('started_at'),
    endedAt: integer('ended_at'),
  },
  (t) => [
    index('sessions_status_idx').on(t.status),
    index('sessions_day_idx').on(t.day, t.createdAt),
    index('sessions_profile_idx').on(t.profileId, t.status),
  ],
);

/** Owned through its session: no profile column of its own. */
export const setLogs = sqliteTable(
  'set_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    setIndex: integer('set_index').notNull(),
    exerciseId: text('exercise_id').notNull(),
    kind: text('kind', { enum: ['warmup', 'working'] }).notNull(),
    reps: integer('reps').notNull(),
    load: real('load').notNull(),
    targetReps: integer('target_reps').notNull(),
    targetLoad: real('target_load').notNull(),
    repMin: integer('rep_min').notNull(),
    repMax: integer('rep_max').notNull(),
    plannedSets: integer('planned_sets').notNull(),
    loggedAt: integer('logged_at').notNull(),
  },
  (t) => [
    uniqueIndex('set_logs_unique').on(t.sessionId, t.position, t.setIndex),
    index('set_logs_exercise_idx').on(t.exerciseId, t.loggedAt),
  ],
);

/**
 * How the lifter rated one exercise of a finished session (good / hold / step back). Keyed like an
 * exposure in the history: session × plan position. Owned through its session, as `set_logs` is.
 */
export const exerciseRatings = sqliteTable(
  'exercise_ratings',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    exerciseId: text('exercise_id').notNull(),
    rating: text('rating', { enum: ['good', 'hold', 'back'] }).notNull(),
    ratedAt: integer('rated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.position] })],
);

/** Stretch-day sessions. Separate from lifting `sessions`: no set logs, no progression. */
export const stretchSessions = sqliteTable(
  'stretch_sessions',
  {
    id: text('id').primaryKey(),
    /** DEFAULT 1 in the database only, as for `sessions.profile_id`. */
    profileId: integer('profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['planned', 'active', 'completed', 'ended_early', 'abandoned'] }).notNull(),
    length: text('length', { enum: ['quick', 'standard', 'long'] }).notNull(),
    seed: integer('seed').notNull(),
    planJson: text('plan_json').notNull(),
    /** Step indices finished / skipped, stored once the session ends. */
    completedJson: text('completed_json').notNull().default('[]'),
    skippedJson: text('skipped_json').notNull().default('[]'),
    createdAt: integer('created_at').notNull(),
    startedAt: integer('started_at'),
    endedAt: integer('ended_at'),
  },
  (t) => [
    index('stretch_sessions_status_idx').on(t.status),
    index('stretch_sessions_ended_idx').on(t.endedAt),
    index('stretch_sessions_profile_idx').on(t.profileId, t.status),
  ],
);

/**
 * Pre-profiles tables. Nothing writes to them any more; they stay as an untouched backup of what
 * the single-user app stored (and keep that version runnable against this database).
 * `settings` row 1 is read once at boot by `splitLegacySettings`; `exercise_prefs` was copied into
 * `profile_exercise_prefs` by migration 0002. A later cleanup migration can drop both.
 */
export const legacySettings = sqliteTable('settings', {
  id: integer('id').primaryKey(),
  json: text('json').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const legacyExercisePrefs = sqliteTable('exercise_prefs', {
  exerciseId: text('exercise_id').primaryKey(),
  favorite: integer('favorite', { mode: 'boolean' }).notNull().default(false),
  banned: integer('banned', { mode: 'boolean' }).notNull().default(false),
  startLoad: real('start_load'),
  updatedAt: integer('updated_at').notNull(),
});
