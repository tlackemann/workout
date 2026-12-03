import { eq } from 'drizzle-orm';
import { FIRST_PROFILE_ID } from '../../core/profile.ts';
import { migrateSettings, partitionStoredSettings } from '../../core/settings.ts';
import type { Db } from './client.ts';
import { gymSettings, legacySettings, profileSettings, profiles } from './schema.ts';

/** The single row of `gym_settings`, and of the pre-profiles `settings` table. */
export const GYM_SETTINGS_ROW = 1;
const LEGACY_SETTINGS_ROW = 1;

function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/**
 * One-time move of the pre-profiles settings blob: the keys that describe the gym go to the
 * shared row, the rest become the first profile's personal settings. Returns true if it ran.
 *
 * - Runs once: a `gym_settings` row means it already happened (or settings were saved since).
 * - The blob first gets the old boot-time upgrade (`migrateSettings`), so a database that never
 *   ran the stretching release still ends up with the recovery gear on.
 * - Keys are partitioned as stored, without validation: the move can't reset anything to a default.
 * - The old row is left exactly as it was.
 */
export function splitLegacySettings(db: Db, now: number): boolean {
  return db.transaction((tx) => {
    const alreadySplit = tx.select({ id: gymSettings.id }).from(gymSettings).where(eq(gymSettings.id, GYM_SETTINGS_ROW)).get();
    if (alreadySplit) return false;
    const legacy = tx.select().from(legacySettings).where(eq(legacySettings.id, LEGACY_SETTINGS_ROW)).get();
    if (!legacy) return false;
    const stored = parse(legacy.json);
    if (stored === null) return false;

    const { gym, personal } = partitionStoredSettings(migrateSettings(stored).value);
    tx.insert(gymSettings).values({ id: GYM_SETTINGS_ROW, json: JSON.stringify(gym), updatedAt: now }).run();
    const owner = tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, FIRST_PROFILE_ID)).get();
    if (owner) {
      tx.insert(profileSettings)
        .values({ profileId: FIRST_PROFILE_ID, json: JSON.stringify(personal), updatedAt: now })
        .onConflictDoNothing()
        .run();
    }
    return true;
  });
}
