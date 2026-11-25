import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresPendingPackDeletionsRepository } from '../content-items.pending.repository.postgres';
import { pendingPackDeletionsRepositoryContract } from './content-items.pending.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'content-items.pending.repository.feature'))],
  [
    pendingPackDeletionsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresPendingPackDeletionsRepository(testDatabase().db);
    }),
  ],
);
