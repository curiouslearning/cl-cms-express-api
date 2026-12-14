import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { createPostgresPhonicsRepository } from '@/features/phonics';
import { createPostgresLibraryRepository, createPostgresRegistryWriter } from '@/features/library';
import { lockLanguageForShare } from '@/features/languages';
import { featurePath } from '@test/support/test-app';
import type { AssetRegistryWriter } from '../asset-registry';
import { createPostgresUnitOfWork, type UnitHandle } from '../unit-of-work';
import { batchWritesContract } from './batch-writes.contract';

// The same contract on Postgres (npm run test:db): one real transaction per unit of work.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'batch-writes.repository.feature'))],
  [
    batchWritesContract(async () => {
      await resetTestDatabase();
      const { db } = testDatabase();
      const registry = createPostgresRegistryWriter();
      return {
        phonics: createPostgresPhonicsRepository(db, { registry, lockLanguage: lockLanguageForShare }),
        library: createPostgresLibraryRepository(db, { registry, lockLanguage: lockLanguageForShare }),
        unitOfWork: createPostgresUnitOfWork(db),
        registry: registry as unknown as AssetRegistryWriter<UnitHandle>,
      };
    }),
  ],
);
