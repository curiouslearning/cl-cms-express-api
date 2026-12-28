import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresLibraryRepository, createPostgresRegistryWriter } from '../library.registry';
import { registryContract } from './library.repository.contract';

// The same contract against Postgres (npm run test:db): real transactions, so a failing unit really rolls back.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.repository.feature'))],
  [
    registryContract(async () => {
      await resetTestDatabase();
      const { db } = testDatabase();
      const writer = createPostgresRegistryWriter();
      return {
        repository: createPostgresLibraryRepository(db),
        run: (work) =>
          db.transaction((tx) =>
            work({
              register: (entry) => writer.register(tx, entry),
              touch: (id, change) => writer.touch(tx, id, change),
              keepSoundAudio: (grapheme) => writer.keepSoundAudio(tx, grapheme),
              retire: (id, at) => writer.retire(tx, id, at),
              deleteByLanguage: (code) => writer.deleteByLanguage(tx, code),
            }),
          ),
      };
    }),
  ],
);
