import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { exercisePrefs } from '../db/schema.ts';
import type { ExercisePref, Prefs } from '../../core/settings.ts';

export interface PrefsRepository {
  all(): Prefs;
  set(exerciseId: string, pref: ExercisePref, now: number): ExercisePref;
}

/** Favourites, bans and starting loads belong to one profile. */
export function createPrefsRepo(db: Db, profileId: number): PrefsRepository {
  return {
    all() {
      const rows = db.select().from(exercisePrefs).where(eq(exercisePrefs.profileId, profileId)).all();
      return Object.fromEntries(
        rows.map((r) => [r.exerciseId, { favorite: r.favorite, banned: r.banned, startLoad: r.startLoad }]),
      );
    },
    set(exerciseId, pref, now) {
      const values = { favorite: pref.favorite, banned: pref.banned, startLoad: pref.startLoad, updatedAt: now };
      db.insert(exercisePrefs)
        .values({ profileId, exerciseId, ...values })
        .onConflictDoUpdate({ target: [exercisePrefs.profileId, exercisePrefs.exerciseId], set: values })
        .run();
      return pref;
    },
  };
}
