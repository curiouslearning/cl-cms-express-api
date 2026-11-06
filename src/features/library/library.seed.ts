import { inArray } from 'drizzle-orm';
import { type AssetRegistryWriter, type DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { insertMissing } from '@/shared/db/rows';
import { sentenceFacts, syllableFacts } from './library.facts';
import { libraryFixtures, type LibrarySeed } from './library.fixtures';
import { sentencesTable, syllablesTable } from './library.schema';

/**
 * Loads the library's own seed (existing rows are left as they are) and registers every seeded asset through the
 * registry writer in one transaction; idempotent on id, so a second run changes nothing.
 */
export async function seedLibrary(db: Database, registry: AssetRegistryWriter<DbTx>, seed: LibrarySeed = libraryFixtures()): Promise<void> {
  // Rows and registry rows in one transaction, the registry fed from the rows as stored (not from the seed literal).
  await db.transaction(async (tx) => {
    await insertMissing(tx, syllablesTable, seed.syllables);
    await insertMissing(tx, sentencesTable, seed.sentences);
    const syllableIds = seed.syllables.map((row) => row.id);
    const sentenceIds = seed.sentences.map((row) => row.id);
    const syllables = syllableIds.length === 0 ? [] : await tx.select().from(syllablesTable).where(inArray(syllablesTable.id, syllableIds));
    const sentences = sentenceIds.length === 0 ? [] : await tx.select().from(sentencesTable).where(inArray(sentencesTable.id, sentenceIds));
    for (const row of syllables) {
      await registry.register(tx, { id: row.id, languageCode: row.languageCode, type: 'syllable', ...syllableFacts(row), at: row.createdAt });
    }
    for (const row of sentences) {
      await registry.register(tx, { id: row.id, languageCode: row.languageCode, type: 'sentence', ...sentenceFacts(row), at: row.createdAt });
    }
  });
}
