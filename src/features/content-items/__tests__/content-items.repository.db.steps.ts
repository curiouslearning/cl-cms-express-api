import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresContentItemsRepository } from '../content-items.repository.postgres';
import { contentItemsRepositoryContract } from './content-items.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'content-items.repository.feature'))],
  [
    contentItemsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresContentItemsRepository(testDatabase().db);
    }),
  ],
);
