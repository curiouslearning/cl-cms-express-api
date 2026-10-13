import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresManifestsRepository } from '../manifests.repository.postgres';
import { manifestsRepositoryContract } from './manifests.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'manifests.repository.feature'))],
  [
    manifestsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresManifestsRepository(testDatabase().db);
    }),
  ],
);
