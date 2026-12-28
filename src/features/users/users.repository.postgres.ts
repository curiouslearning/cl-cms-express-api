import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { insertMissing } from '@/shared/db/rows';
import { usersFixtures } from './users.fixtures';
import { byEmail, isActive, keepsAdmins, languagesToLock, NO_ADMIN, NO_LANGUAGE, type UserPatch, type UserRecord, type UsersRepository } from './users.repository';
import { usersTable } from './users.schema';

/** Takes a language from every reviewer inside the caller's transaction (the language delete's `deleteDependents`). */
export async function removeReviewLanguage(tx: Pick<Database, 'update'>, code: string): Promise<void> {
  const languages = usersTable.reviewLanguages;
  // One statement, so a list changed at the same moment is read again under its row lock and keeps that change.
  await tx
    .update(usersTable)
    .set({ reviewLanguages: sql`(select coalesce(json_agg(kept.code order by kept.n), '[]'::json) from json_array_elements_text(${languages}) with ordinality as kept(code, n) where kept.code <> ${code})` })
    .where(sql`exists (select 1 from json_array_elements_text(${languages}) as covered(code) where covered.code = ${code})`);
}

export interface PostgresUsersOptions {
  /**
   * Locks a language row inside the write's transaction and says whether it exists (the languages feature's
   * `lockLanguageForShare`, wired in src/shared/data/repositories.ts). Default: every language exists.
   */
  lockLanguage?: (tx: Pick<Database, 'select'>, code: string) => Promise<boolean>;
}

/** Postgres implementation of UsersRepository; behaves like the mock (users.repository.feature). */
export function createPostgresUsersRepository(
  db: Database,
  { lockLanguage = () => Promise.resolve(true) }: PostgresUsersOptions = {},
): UsersRepository {
  /** One transaction that locks the languages a write gives, language rows first as the language delete does. */
  const withLanguages = <T>(patch: UserPatch, write: (tx: DbTx) => Promise<T>): Promise<T | typeof NO_LANGUAGE> =>
    db.transaction(async (tx) => {
      for (const code of languagesToLock(patch)) if (!(await lockLanguage(tx, code))) return NO_LANGUAGE;
      return write(tx);
    });
  /**
   * Locks the active admins, in one order, and says whether the write may go ahead. A second write waits here, then sees
   * the admins the first one left.
   */
  const mayWrite = async (tx: DbTx, by: string | undefined, leaves: string | undefined): Promise<boolean> => {
    const admins = await tx
      .select({ id: usersTable.id, email: usersTable.email })
      .from(usersTable)
      .where(and(eq(usersTable.role, 'admin'), isNull(usersTable.deactivatedAt)))
      .orderBy(usersTable.email)
      .for('update');
    return keepsAdmins(admins, by, leaves);
  };
  const activeRow = (email: string) => and(eq(usersTable.email, email.toLowerCase()), isNull(usersTable.deactivatedAt));
  const findByEmail = async (email: string) =>
    (await db.select().from(usersTable).where(eq(usersTable.email, email.toLowerCase())))[0];

  return {
    findAll: async () => (await db.select().from(usersTable)).sort(byEmail),

    findByEmail,

    findByIds: async (ids) =>
      ids.length === 0 ? [] : (await db.select().from(usersTable).where(inArray(usersTable.id, [...new Set(ids)]))).sort(byEmail),

    insert: (row) => withLanguages(row, async (tx) => (await tx.insert(usersTable).values(row).onConflictDoNothing().returning())[0]),

    update: async (email, patch, expectedRole, by) => {
      if (Object.keys(patch).length > 0) {
        return withLanguages(patch, async (tx) => {
          if (!(await mayWrite(tx, by, (patch.role ?? 'admin') === 'admin' ? undefined : email.toLowerCase()))) return NO_ADMIN;
          const onRole = expectedRole === undefined ? undefined : eq(usersTable.role, expectedRole);
          return (await tx.update(usersTable).set(patch).where(and(activeRow(email), onRole)).returning())[0];
        });
      }
      const row = await findByEmail(email);
      return row && isActive(row) && (expectedRole === undefined || row.role === expectedRole) ? row : undefined;
    },

    // One conditional UPDATE each: of two concurrent calls exactly one matches the row (research R6).
    deactivate: (email, { at, by }) =>
      db.transaction(async (tx) => {
        if (!(await mayWrite(tx, by, email.toLowerCase()))) return NO_ADMIN;
        return (await tx.update(usersTable).set({ deactivatedAt: at, deactivatedBy: by }).where(activeRow(email)).returning())[0];
      }),

    reactivate: (email, entry) =>
      withLanguages(
        entry,
        async (tx) =>
          (
            await tx
              .update(usersTable)
              .set({ ...entry, deactivatedAt: null, deactivatedBy: null })
              .where(and(eq(usersTable.email, email.toLowerCase()), isNotNull(usersTable.deactivatedAt)))
              .returning()
          )[0],
      ),

    removeReviewLanguage: (code) => removeReviewLanguage(db, code),

    reassignAutoAddManifest: async (fromId, toId) => {
      await db.update(usersTable).set({ autoAddManifest: toId }).where(eq(usersTable.autoAddManifest, fromId));
    },
  };
}

/** Loads the allowlist fixtures; existing rows are left as they are. */
export async function seedUsers(db: Database, seed: UserRecord[] = usersFixtures()): Promise<void> {
  await insertMissing(db, usersTable, seed);
}
