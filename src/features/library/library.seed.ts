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
  await insertMissing(db, syllablesTable, seed.syllables);
  await insertMissing(db, sentencesTable, seed.sentences);
  await db.transaction(async (tx) => {
    for (const row of seed.syllables) {
      await registry.register(tx, { id: row.id, languageCode: row.languageCode, type: 'syllable', ...syllableFacts(row), at: row.createdAt });
    }
    for (const row of seed.sentences) {
      await registry.register(tx, { id: row.id, languageCode: row.languageCode, type: 'sentence', ...sentenceFacts(row), at: row.createdAt });
    }
  });
}
