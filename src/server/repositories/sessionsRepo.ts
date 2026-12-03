import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { sessions } from '../db/schema.ts';
import type { Day } from '../../core/days.ts';
import type { SessionFact } from '../../core/stats/types.ts';

export type SessionRow = typeof sessions.$inferSelect;
/** The owning profile is set by the repository, never by the caller. */
export type NewSessionRow = Omit<typeof sessions.$inferInsert, 'profileId'>;
export type SessionStatus = SessionRow['status'];

export const FINISHED: readonly SessionStatus[] = ['completed', 'ended_early'];

export interface SessionsRepository {
  create(row: NewSessionRow): SessionRow;
  findById(id: string): SessionRow | null;
  findByStatus(status: SessionStatus): SessionRow[];
  update(id: string, patch: Partial<NewSessionRow>): SessionRow | null;
  list(limit: number): SessionRow[];
  recentFinished(day: Day | null, limit: number): SessionRow[];
  /** Every finished session, light columns only (no plan/state JSON). */
  finishedFacts(): SessionFact[];
  remove(id: string): void;
}

/** One profile's sessions. Another profile's session, even by exact id, is simply not found. */
export function createSessionsRepo(db: Db, profileId: number): SessionsRepository {
  const mine = eq(sessions.profileId, profileId);
  const finished = inArray(sessions.status, [...FINISHED]);
  const findById = (id: string) => db.select().from(sessions).where(and(eq(sessions.id, id), mine)).get() ?? null;
  return {
    create(row) {
      db.insert(sessions).values({ ...row, profileId }).run();
      const created = findById(row.id);
      if (!created) throw new Error(`Failed to create session ${row.id}`);
      return created;
    },
    findById,
    findByStatus(status) {
      return db.select().from(sessions).where(and(eq(sessions.status, status), mine)).orderBy(desc(sessions.createdAt)).all();
    },
    update(id, patch) {
      db.update(sessions).set(patch).where(and(eq(sessions.id, id), mine)).run();
      return findById(id);
    },
    list(limit) {
      return db.select().from(sessions).where(and(finished, mine)).orderBy(desc(sessions.createdAt)).limit(limit).all();
    },
    recentFinished(day, limit) {
      const where = day ? and(finished, mine, eq(sessions.day, day)) : and(finished, mine);
      return db.select().from(sessions).where(where).orderBy(desc(sessions.endedAt)).limit(limit).all();
    },
    finishedFacts() {
      return db
        .select({
          id: sessions.id,
          day: sessions.day,
          status: sessions.status,
          createdAt: sessions.createdAt,
          startedAt: sessions.startedAt,
          endedAt: sessions.endedAt,
        })
        .from(sessions)
        .where(and(finished, mine))
        .all()
        .filter((row): row is SessionFact => FINISHED.includes(row.status));
    },
    remove(id) {
      db.delete(sessions).where(and(eq(sessions.id, id), mine)).run();
    },
  };
}
