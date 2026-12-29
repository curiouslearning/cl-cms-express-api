import { and, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { insertMissing } from '@/shared/db/rows';
import { usersFixtures } from './users.fixtures';
import { byEmail, isActive, isAsExpected, keepsAdmins, languagesToLock, NO_ADMIN, NO_LANGUAGE, type UserPatch, type UserRecord, type UsersRepository } from './users.repository';
import { usersTable } from './users.schema';

/**
 * The one lock of the allowlist (Git Issue #61), held until the caller's transaction ends. Every write that locks more
 * than one user, or decides on other users (is there an admin left?), takes it before it touches a user row, so two of
 * them never wait on each other. The order everywhere: language rows by code, then this lock, then user rows.
 */
const lockAllowlist = async (tx: { execute: (query: SQL) => Promise<unknown> }): Promise<void> => {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('users:allowlist'))`);
};

/**
 * Takes a language from every reviewer inside the caller's transaction (the language delete's `deleteDependents`), and
 * answers the ids of the active ones.
 */
export async function removeReviewLanguage(tx: DbTx, code: string): Promise<string[]> {
  await lockAllowlist(tx);
  const languages = usersTable.reviewLanguages;
  const changed = await tx
    .update(usersTable)
    .set({ reviewLanguages: sql`(select coalesce(json_agg(kept.code order by kept.n), '[]'::json) from json_array_elements_text(${languages}) with ordinality as kept(code, n) where kept.code <> ${code})` })
    .where(sql`exists (select 1 from json_array_elements_text(${languages}) as covered(code) where covered.code = ${code})`)
    .returning({ id: usersTable.id, deactivatedAt: usersTable.deactivatedAt });
  return changed.filter(isActive).map(({ id }) => id).sort();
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
  /** One transaction that locks the languages a write gives, then the allowlist. */
  const withLanguages = <T>(patch: UserPatch, write: (tx: DbTx) => Promise<T>): Promise<T | typeof NO_LANGUAGE> =>
    db.transaction(async (tx) => {
      for (const code of languagesToLock(patch)) if (!(await lockLanguage(tx, code))) return NO_LANGUAGE;
      await lockAllowlist(tx);
      return write(tx);
    });
  /** Whether the write may go ahead. The allowlist is locked, so these are the admins the write before it left. */
  const mayWrite = async (tx: DbTx, by: string | undefined, leaves: string | undefined): Promise<boolean> => {
    const admins = await tx
      .select({ id: usersTable.id, email: usersTable.email })
      .from(usersTable)
      .where(and(eq(usersTable.role, 'admin'), isNull(usersTable.deactivatedAt)));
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

    insert: (row, by) =>
      withLanguages(row, async (tx) => {
        if (!(await mayWrite(tx, by, undefined))) return NO_ADMIN;
        return (await tx.insert(usersTable).values(row).onConflictDoNothing().returning())[0];
      }),

    update: async (email, patch, expected = {}, by) => {
      if (Object.keys(patch).length > 0) {
        return withLanguages(patch, async (tx) => {
          if (!(await mayWrite(tx, by, (patch.role ?? 'admin') === 'admin' ? undefined : email.toLowerCase()))) return NO_ADMIN;
          const [current] = await tx.select().from(usersTable).where(activeRow(email)).for('update');
          if (!current || !isAsExpected(current, expected)) return undefined;
          const [after] = await tx.update(usersTable).set(patch).where(eq(usersTable.id, current.id)).returning();
          return after && { before: current, after };
        });
      }
      const row = await findByEmail(email);
      return row && isActive(row) && isAsExpected(row, expected) ? { before: row, after: row } : undefined;
    },

    // One conditional UPDATE each: of two concurrent calls exactly one matches the row (research R6).
    deactivate: (email, { at, by }) =>
      db.transaction(async (tx) => {
        await lockAllowlist(tx);
        if (!(await mayWrite(tx, by, email.toLowerCase()))) return NO_ADMIN;
        return (await tx.update(usersTable).set({ deactivatedAt: at, deactivatedBy: by }).where(activeRow(email)).returning())[0];
      }),

    reactivate: (email, entry, by) =>
      withLanguages(entry, async (tx) => {
        if (!(await mayWrite(tx, by, undefined))) return NO_ADMIN;
        const rows = await tx
          .update(usersTable)
          .set({ ...entry, deactivatedAt: null, deactivatedBy: null })
          .where(and(eq(usersTable.email, email.toLowerCase()), isNotNull(usersTable.deactivatedAt)))
          .returning();
        return rows[0];
      }),

    removeReviewLanguage: (code) => db.transaction((tx) => removeReviewLanguage(tx, code)),

    reassignAutoAddManifest: (fromId, toId) =>
      db.transaction(async (tx) => {
        await lockAllowlist(tx);
        await tx.update(usersTable).set({ autoAddManifest: toId }).where(eq(usersTable.autoAddManifest, fromId));
      }),
  };
}

/** Loads the allowlist fixtures; existing rows are left as they are. */
export async function seedUsers(db: Database, seed: UserRecord[] = usersFixtures()): Promise<void> {
  await insertMissing(db, usersTable, seed);
}
