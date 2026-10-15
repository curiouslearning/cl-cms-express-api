import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresPreviewsRepository } from '../previews.repository.postgres';
import { previewsRepositoryContract } from './previews.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'previews.repository.feature'))],
  [
    previewsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresPreviewsRepository(testDatabase().db);
    }),
  ],
);
