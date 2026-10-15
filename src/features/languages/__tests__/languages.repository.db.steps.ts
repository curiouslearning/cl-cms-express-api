import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresLanguagesRepository } from '../languages.repository.postgres';
import { languagesRepositoryContract } from './languages.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'languages.repository.feature'))],
  [
    languagesRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresLanguagesRepository(testDatabase().db);
    }),
  ],
);
