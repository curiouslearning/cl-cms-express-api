import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing } from '@/shared/db/rows';
import { usersFixtures } from './users.fixtures';
import { byEmail, isActive, type UserRecord, type UsersRepository } from './users.repository';
import { usersTable } from './users.schema';

/** Postgres implementation of UsersRepository; behaves like the mock (users.repository.feature). */
export function createPostgresUsersRepository(db: Database): UsersRepository {
  const activeRow = (email: string) => and(eq(usersTable.email, email.toLowerCase()), isNull(usersTable.deactivatedAt));
  const findByEmail = async (email: string) =>
    (await db.select().from(usersTable).where(eq(usersTable.email, email.toLowerCase())))[0];

  return {
    findAll: async () => (await db.select().from(usersTable)).sort(byEmail),

    findByEmail,

    findByIds: async (ids) =>
      ids.length === 0 ? [] : (await db.select().from(usersTable).where(inArray(usersTable.id, [...new Set(ids)]))).sort(byEmail),

    insert: async (row) => (await db.insert(usersTable).values(row).onConflictDoNothing().returning())[0],

    update: async (email, patch, expectedRole) => {
      if (Object.keys(patch).length > 0) {
        return (await db.update(usersTable).set(patch).where(and(activeRow(email), expectedRole === undefined ? undefined : eq(usersTable.role, expectedRole))).returning())[0];
      }
      const row = await findByEmail(email);
      return row && isActive(row) && (expectedRole === undefined || row.role === expectedRole) ? row : undefined;
    },

    // One conditional UPDATE each: of two concurrent calls exactly one matches the row (research R6).
    deactivate: async (email, { at, by }) =>
      (await db.update(usersTable).set({ deactivatedAt: at, deactivatedBy: by }).where(activeRow(email)).returning())[0],

    reactivate: async (email, entry) =>
      (
        await db
          .update(usersTable)
          .set({ ...entry, deactivatedAt: null, deactivatedBy: null })
          .where(and(eq(usersTable.email, email.toLowerCase()), isNotNull(usersTable.deactivatedAt)))
          .returning()
      )[0],

    reassignAutoAddManifest: async (fromId, toId) => {
      await db.update(usersTable).set({ autoAddManifest: toId }).where(eq(usersTable.autoAddManifest, fromId));
    },
  };
}

/** Loads the allowlist fixtures; existing rows are left as they are. */
export async function seedUsers(db: Database, seed: UserRecord[] = usersFixtures()): Promise<void> {
  await insertMissing(db, usersTable, seed);
}
