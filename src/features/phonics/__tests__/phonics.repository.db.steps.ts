import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresPhonicsRepository } from '../phonics.repository.postgres';
import { phonicsRepositoryContract } from './phonics.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'phonics.repository.feature'))],
  [
    phonicsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresPhonicsRepository(testDatabase().db);
    }),
  ],
);
