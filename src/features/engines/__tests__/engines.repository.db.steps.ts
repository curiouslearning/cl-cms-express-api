import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresEnginesRepository } from '../engines.repository.postgres';
import { enginesRepositoryContract } from './engines.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'engines.repository.feature'))],
  [
    enginesRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresEnginesRepository(testDatabase().db);
    }),
  ],
);
