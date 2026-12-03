import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { gymSettings, profileSettings } from '../db/schema.ts';
import { GYM_SETTINGS_ROW } from '../db/upgrades.ts';
import { mergeStoredSettings, resolveSettings, splitSettings, type PersonalSettings, type Settings } from '../../core/settings.ts';

/**
 * One profile's view of the settings: the gym half is a single row every profile shares,
 * the personal half is this profile's own. Callers only ever see the whole `Settings`.
 */
export interface SettingsRepository {
  get(): Settings;
  /** Writes both halves: the personal one for this profile, the gym one for everybody. */
  save(value: Settings, now: number): Settings;
  /** Only this profile's half (a new profile starting from someone else's choices). */
  savePersonal(value: PersonalSettings, now: number): void;
}

/** A row that doesn't parse reads as "nothing stored" (defaults), rather than failing every request. */
function parse(json: string | undefined): unknown {
  if (json === undefined) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function createSettingsRepo(db: Db, profileId: number): SettingsRepository {
  const gymStored = () => parse(db.select().from(gymSettings).where(eq(gymSettings.id, GYM_SETTINGS_ROW)).get()?.json);
  const personalStored = () => parse(db.select().from(profileSettings).where(eq(profileSettings.profileId, profileId)).get()?.json);

  const writeGym = (tx: Db, value: unknown, now: number) => {
    const json = JSON.stringify(value);
    tx.insert(gymSettings)
      .values({ id: GYM_SETTINGS_ROW, json, updatedAt: now })
      .onConflictDoUpdate({ target: gymSettings.id, set: { json, updatedAt: now } })
      .run();
  };
  const writePersonal = (tx: Db, value: unknown, now: number) => {
    const json = JSON.stringify(value);
    tx.insert(profileSettings)
      .values({ profileId, json, updatedAt: now })
      .onConflictDoUpdate({ target: profileSettings.profileId, set: { json, updatedAt: now } })
      .run();
  };

  return {
    get: () => resolveSettings(mergeStoredSettings(gymStored(), personalStored())),
    save(value, now) {
      const { gym, personal } = splitSettings(value);
      db.transaction((tx) => {
        writeGym(tx as unknown as Db, gym, now);
        writePersonal(tx as unknown as Db, personal, now);
      });
      return value;
    },
    savePersonal(value, now) {
      writePersonal(db, value, now);
    },
  };
}
