import { and, eq } from 'drizzle-orm';
import type { DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { insertMissing } from '@/shared/db/rows';
import { languagesFixtures } from './languages.fixtures';
import { byCode, type DeletedLanguage, type LanguageRecord, type LanguagesRepository } from './languages.repository';
import { languagesTable } from './languages.schema';

/** The query surface of the database or of a transaction, as ports that work inside one receive it. */
export type LanguageQueries = Pick<Database, 'select'>;

export interface PostgresLanguagesOptions {
  /**
   * Rows of other features that refer to a language, counted inside the delete's transaction after the language row
   * is locked FOR UPDATE (wired in src/shared/data/repositories.ts; spec 009).
   */
  countReferences?: (tx: LanguageQueries, code: string) => Promise<number>;
  /**
   * Removes rows that exist only for the language, inside the delete's transaction once nothing refers to it any
   * more (the library's registry rows, spec 019; wired in src/shared/data/repositories.ts). Answers the ids of the
   * reviewers it took the language from.
   */
  deleteDependents?: (tx: DbTx, code: string) => Promise<string[]>;
}

/**
 * For writes of other features that refer to a language: locks the language row FOR SHARE inside the caller's
 * transaction and says whether it exists. A delete of that language waits for the transaction, then sees the rows it
 * wrote; a delete that got there first makes this answer false.
 */
export async function lockLanguageForShare(tx: LanguageQueries, code: string): Promise<boolean> {
  const rows = await tx.select({ code: languagesTable.code }).from(languagesTable).where(eq(languagesTable.code, code)).for('share');
  return rows.length > 0;
}

/** Postgres implementation of LanguagesRepository; behaves like the mock (languages.repository.feature). */
export function createPostgresLanguagesRepository(
  db: Database,
  { countReferences = () => Promise.resolve(0), deleteDependents = () => Promise.resolve([]) }: PostgresLanguagesOptions = {},
): LanguagesRepository {
  const findByCode = async (code: string) =>
    (await db.select().from(languagesTable).where(eq(languagesTable.code, code)))[0];

  return {
    findAll: async () => (await db.select().from(languagesTable)).sort(byCode),

    findByCode,

    insert: async (row) => (await db.insert(languagesTable).values(row).onConflictDoNothing().returning())[0],

    update: async (code, patch) =>
      Object.keys(patch).length === 0
        ? findByCode(code)
        : (await db.update(languagesTable).set(patch).where(eq(languagesTable.code, code)).returning())[0],

    setStatus: async (code, expected, next) => {
      const [updated] = await db
        .update(languagesTable)
        .set({ status: next })
        .where(and(eq(languagesTable.code, code), eq(languagesTable.status, expected)))
        .returning();
      return updated ?? ((await findByCode(code)) ? 'stale' : undefined);
    },

    deleteByCode: (code) =>
      db.transaction(async (tx): Promise<DeletedLanguage | false | 'in-use'> => {
        const locked = await tx.select({ code: languagesTable.code }).from(languagesTable).where(eq(languagesTable.code, code)).for('update');
        if (locked.length === 0) return false;
        if ((await countReferences(tx, code)) > 0) return 'in-use';
        await tx.delete(languagesTable).where(eq(languagesTable.code, code));
        return { reviewerIds: await deleteDependents(tx, code) };
      }),
  };
}

/** Loads the languages fixtures; existing rows are left as they are. */
export async function seedLanguages(db: Database, seed: LanguageRecord[] = languagesFixtures()): Promise<void> {
  await insertMissing(db, languagesTable, seed);
}
