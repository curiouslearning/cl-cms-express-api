import { eq } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing } from '@/shared/db/rows';
import { languagesFixtures } from './languages.fixtures';
import { byCode, type LanguageRecord, type LanguagesRepository } from './languages.repository';
import { languagesTable } from './languages.schema';

/** Postgres implementation of LanguagesRepository; behaves like the mock (languages.repository.feature). */
export function createPostgresLanguagesRepository(db: Database): LanguagesRepository {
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

    deleteByCode: async (code) =>
      (await db.delete(languagesTable).where(eq(languagesTable.code, code)).returning()).length > 0,
  };
}

/** Loads the languages fixtures; existing rows are left as they are. */
export async function seedLanguages(db: Database, seed: LanguageRecord[] = languagesFixtures()): Promise<void> {
  await insertMissing(db, languagesTable, seed);
}
