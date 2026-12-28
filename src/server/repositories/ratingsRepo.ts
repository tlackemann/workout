import { and, eq, getTableColumns, ne } from 'drizzle-orm';
import type { Rating } from '../../core/progression/types.ts';
import type { Db } from '../db/client.ts';
import { exerciseRatings, sessions } from '../db/schema.ts';

type RatingRow = typeof exerciseRatings.$inferSelect;

export interface NewRating {
  readonly position: number;
  readonly exerciseId: string;
  readonly rating: Rating;
  readonly ratedAt: number;
}

export interface RatingsRepository {
  /** Rate one exercise of a session, replacing any earlier rating of it. */
  set(sessionId: string, rating: NewRating): void;
  /** Plan position → rating, for one session. */
  forSession(sessionId: string): Map<number, Rating>;
  /** Every rating of this profile, optionally leaving one session out. */
  all(excludeSessionId?: string): RatingRow[];
}

const RATING_COLUMNS = getTableColumns(exerciseRatings);

/**
 * One profile's exercise ratings. Like a set log, a rating has no profile of its own: it belongs
 * to whoever owns its session, so reads join `sessions` and a write is refused for someone else's.
 */
export function createRatingsRepo(db: Db, profileId: number): RatingsRepository {
  const mine = eq(sessions.profileId, profileId);
  const owns = (sessionId: string) =>
    db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.id, sessionId), mine)).get() !== undefined;
  const ratingsOfMine = () =>
    db.select(RATING_COLUMNS).from(exerciseRatings).innerJoin(sessions, eq(sessions.id, exerciseRatings.sessionId));
  return {
    set(sessionId, rating) {
      if (!owns(sessionId)) throw new Error(`Session ${sessionId} does not belong to profile ${profileId}`);
      db.insert(exerciseRatings)
        .values({ sessionId, ...rating })
        .onConflictDoUpdate({
          target: [exerciseRatings.sessionId, exerciseRatings.position],
          set: { exerciseId: rating.exerciseId, rating: rating.rating, ratedAt: rating.ratedAt },
        })
        .run();
    },
    forSession(sessionId) {
      const rows = ratingsOfMine().where(and(eq(exerciseRatings.sessionId, sessionId), mine)).all();
      return new Map(rows.map((r) => [r.position, r.rating]));
    },
    all(excludeSessionId) {
      const where = excludeSessionId ? and(mine, ne(exerciseRatings.sessionId, excludeSessionId)) : mine;
      return ratingsOfMine().where(where).all();
    },
  };
}
