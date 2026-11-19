import { eq, inArray } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { byLanguageThenAppKey, type LanguageAppOverridesRepository } from './language-apps.repository';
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

    deleteByLanguage: (langCode) => deleteLanguageAppOverrides(db, langCode),
  };
}
