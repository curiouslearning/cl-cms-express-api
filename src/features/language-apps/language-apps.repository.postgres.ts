import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { byLanguageThenAppKey, type LanguageAppOverrideRecord, type LanguageAppOverridesRepository } from './language-apps.repository';
import { languageAppOverridesTable } from './language-apps.schema';

/** The query surface of the database or of a transaction. */
export type LanguageAppOverridesQueries = Pick<Database, 'delete'>;

/** Deletes a language's overrides inside the caller's transaction (the language delete's `deleteDependents`). */
export async function deleteLanguageAppOverrides(tx: LanguageAppOverridesQueries, langCode: string): Promise<number> {
  const deleted = await tx
    .delete(languageAppOverridesTable)
    .where(eq(languageAppOverridesTable.langCode, langCode))
    .returning({ appKey: languageAppOverridesTable.appKey });
  return deleted.length;
}

const keyIs = (langCode: string, appKey: string) =>
  and(eq(languageAppOverridesTable.langCode, langCode), eq(languageAppOverridesTable.appKey, appKey));

/** Insert or replace one row (on the primary key). */
const upsert = async (tx: Pick<Database, 'insert'>, row: LanguageAppOverrideRecord): Promise<void> => {
  const { langCode: _langCode, appKey: _appKey, ...rest } = row;
  await tx
    .insert(languageAppOverridesTable)
    .values(row)
    .onConflictDoUpdate({ target: [languageAppOverridesTable.langCode, languageAppOverridesTable.appKey], set: rest });
};

/** Postgres implementation of LanguageAppOverridesRepository; behaves like the mock (language-apps.repository.feature). */
export function createPostgresLanguageAppOverridesRepository(db: Database): LanguageAppOverridesRepository {
  return {
    findByLanguages: async (langCodes) => {
      if (langCodes?.length === 0) return [];
      const query = db.select().from(languageAppOverridesTable);
      const rows =
        langCodes === undefined
          ? await query
          : await query.where(inArray(languageAppOverridesTable.langCode, [...langCodes]));
      return rows.sort(byLanguageThenAppKey);
    },

    find: async (langCode, appKey) => (await db.select().from(languageAppOverridesTable).where(keyIs(langCode, appKey)))[0],

    put: (row) => upsert(db, row),

    remove: async (langCode, appKey) =>
      (await db.delete(languageAppOverridesTable).where(keyIs(langCode, appKey)).returning({ appKey: languageAppOverridesTable.appKey }))
        .length > 0,

    putMany: async (rows) => {
      if (rows.length === 0) return;
      await db.transaction(async (tx) => {
        for (const row of rows) await upsert(tx, row);
      });
    },

    deleteByLanguage: (langCode) => deleteLanguageAppOverrides(db, langCode),
  };
}
