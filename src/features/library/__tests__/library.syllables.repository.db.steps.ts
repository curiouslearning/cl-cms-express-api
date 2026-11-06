import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresLibraryRepository, createPostgresRegistryWriter } from '../library.registry';
import { failingRegistry, textAssetContract, type SyllableRig } from './library.textassets.repository.contract';

// The same contract on Postgres (npm run test:db): real transactions undo the syllable when the registry fails.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.syllables.repository.feature'))],
  [
    textAssetContract('syllable', async () => {
      await resetTestDatabase();
      const failAfter: SyllableRig['failAfter'] = { call: null };
      const referenced = new Set<string>();
      return {
        repo: createPostgresLibraryRepository(testDatabase().db, {
          registry: failingRegistry(createPostgresRegistryWriter(), failAfter),
          lockLanguage: (_tx, code) => Promise.resolve(code !== 'zz'),
          countReferences: (_tx, targets) => Promise.resolve(targets.some((t) => referenced.has(t.id)) ? 1 : 0),
        }),
        failAfter,
        referenced,
      };
    }),
  ],
);
