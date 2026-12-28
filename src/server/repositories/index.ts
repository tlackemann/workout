import type { Db } from '../db/client.ts';
import { createPrefsRepo, type PrefsRepository } from './prefsRepo.ts';
import { createProfilesRepo, type ProfilesRepository } from './profilesRepo.ts';
import { createRatingsRepo, type RatingsRepository } from './ratingsRepo.ts';
import { createSessionsRepo, type SessionsRepository } from './sessionsRepo.ts';
import { createSetLogsRepo, type SetLogsRepository } from './setLogsRepo.ts';
import { createSettingsRepo, type SettingsRepository } from './settingsRepo.ts';
import { createStretchRepo, type StretchRepository } from './stretchRepo.ts';

/** Everything one profile can read and write. The services only ever see this. */
export interface Repositories {
  readonly settings: SettingsRepository;
  readonly prefs: PrefsRepository;
  readonly sessions: SessionsRepository;
  readonly setLogs: SetLogsRepository;
  readonly ratings: RatingsRepository;
  readonly stretch: StretchRepository;
  /** Run several repository calls atomically. */
  transaction<T>(fn: (repos: Repositories) => T): T;
}

export function createRepositories(db: Db, profileId: number): Repositories {
  return {
    settings: createSettingsRepo(db, profileId),
    prefs: createPrefsRepo(db, profileId),
    sessions: createSessionsRepo(db, profileId),
    setLogs: createSetLogsRepo(db, profileId),
    ratings: createRatingsRepo(db, profileId),
    stretch: createStretchRepo(db, profileId),
    // Drizzle's transaction handle exposes the same query API as the db it came from.
    transaction: (fn) => db.transaction((tx) => fn(createRepositories(tx as unknown as Db, profileId))),
  };
}

/** The whole database: the profiles themselves, and a scoped view for each. */
export interface Store {
  readonly profiles: ProfilesRepository;
  forProfile(profileId: number): Repositories;
  transaction<T>(fn: (store: Store) => T): T;
}

export function createStore(db: Db): Store {
  return {
    profiles: createProfilesRepo(db),
    forProfile: (profileId) => createRepositories(db, profileId),
    transaction: (fn) => db.transaction((tx) => fn(createStore(tx as unknown as Db))),
  };
}
