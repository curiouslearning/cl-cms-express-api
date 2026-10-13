import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresUploadClaimsRepository } from '../content-items.claims.repository.postgres';
import { uploadClaimsRepositoryContract } from './content-items.claims.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'content-items.claims.repository.feature'))],
  [
    uploadClaimsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresUploadClaimsRepository(testDatabase().db);
    }),
  ],
);
