import { asc, count, eq } from 'drizzle-orm';
import type { Profile } from '../../core/profile.ts';
import type { Db } from '../db/client.ts';
import { profiles } from '../db/schema.ts';

/** Not scoped to a profile: this is the list of them. */
export interface ProfilesRepository {
  /** Oldest first. */
  list(): Profile[];
  findById(id: number): Profile | null;
  count(): number;
  create(name: string, now: number): Profile;
  /** Everything the profile owns goes with it (FK cascades): settings, prefs, sessions and their set logs, stretch sessions. */
  remove(id: number): void;
}

export function createProfilesRepo(db: Db): ProfilesRepository {
  return {
    list: () => db.select().from(profiles).orderBy(asc(profiles.id)).all(),
    findById: (id) => db.select().from(profiles).where(eq(profiles.id, id)).get() ?? null,
    count: () => db.select({ n: count() }).from(profiles).get()?.n ?? 0,
    create(name, now) {
      return db.insert(profiles).values({ name, createdAt: now }).returning().get();
    },
    remove(id) {
      db.delete(profiles).where(eq(profiles.id, id)).run();
    },
  };
}
