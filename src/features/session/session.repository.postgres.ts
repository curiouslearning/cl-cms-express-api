import { eq, sql } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { single } from '@/shared/db/rows';
import type { SessionsRepository } from './session.repository';
import { sessionsTable } from './session.schema';

/** Postgres implementation of SessionsRepository; behaves like the mock (session.repository.feature). */
export function createPostgresSessionsRepository(db: Database): SessionsRepository {
  return {
    insert: async (row) => {
      const { id: _id, ...changes } = row;
      const rows = await db
        .insert(sessionsTable)
        .values(row)
        .onConflictDoUpdate({ target: sessionsTable.id, set: changes })
        .returning();
      return single(rows, 'session');
    },

    findById: async (id) => (await db.select().from(sessionsTable).where(eq(sessionsTable.id, id)))[0],

    deleteById: async (id) =>
      (await db.delete(sessionsTable).where(eq(sessionsTable.id, id)).returning({ id: sessionsTable.id })).length > 0,

    setExpiresAt: async (id, expiresAt) =>
      (await db.update(sessionsTable).set({ expiresAt }).where(eq(sessionsTable.id, id)).returning({ id: sessionsTable.id }))
        .length > 0,

    deleteByEmail: async (email) => {
      await db.delete(sessionsTable).where(eq(sql`lower(${sessionsTable.email})`, email.toLowerCase()));
    },
  };
}
