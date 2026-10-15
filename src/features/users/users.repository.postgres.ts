import { eq } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing } from '@/shared/db/rows';
import { usersFixtures } from './users.fixtures';
import { byEmail, type UserRecord, type UsersRepository } from './users.repository';
import { usersTable } from './users.schema';

/** Postgres implementation of UsersRepository; behaves like the mock (users.repository.feature). */
export function createPostgresUsersRepository(db: Database): UsersRepository {
  const findByEmail = async (email: string) =>
    (await db.select().from(usersTable).where(eq(usersTable.email, email.toLowerCase())))[0];

  return {
    findAll: async () => (await db.select().from(usersTable)).sort(byEmail),

    findByEmail,

    insert: async (row) => (await db.insert(usersTable).values(row).onConflictDoNothing().returning())[0],

    update: async (email, patch) =>
      Object.keys(patch).length === 0
        ? findByEmail(email)
        : (await db.update(usersTable).set(patch).where(eq(usersTable.email, email.toLowerCase())).returning())[0],

    deleteByEmail: async (email) =>
      (await db.delete(usersTable).where(eq(usersTable.email, email.toLowerCase())).returning()).length > 0,

    reassignAutoAddManifest: async (fromId, toId) => {
      await db.update(usersTable).set({ autoAddManifest: toId }).where(eq(usersTable.autoAddManifest, fromId));
    },
  };
}

/** Loads the allowlist fixtures; existing rows are left as they are. */
export async function seedUsers(db: Database, seed: UserRecord[] = usersFixtures()): Promise<void> {
  await insertMissing(db, usersTable, seed);
}
