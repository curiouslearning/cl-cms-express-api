import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createPostgresLibraryRepository, createPostgresRegistryWriter } from '@/features/library';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresPhonicsRepository } from '../phonics.repository.postgres';
import { failingRegistry, phonicsRegistryContract, type RegistryRig } from './phonics.registry.contract';

// The same scenarios on Postgres (npm run test:db): real transactions undo the asset write when the registry fails.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'phonics.registry.repository.feature'))],
  [
    phonicsRegistryContract(async () => {
      await resetTestDatabase();
      const { db } = testDatabase();
      const failAfter: RegistryRig['failAfter'] = { call: null };
      return {
        repo: createPostgresPhonicsRepository(db, { registry: failingRegistry(createPostgresRegistryWriter(), failAfter) }),
        library: createPostgresLibraryRepository(db),
        failAfter,
      };
    }),
  ],
);
