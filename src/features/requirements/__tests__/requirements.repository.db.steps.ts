import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresRequirementsRepository } from '../requirements.repository.postgres';
import { requirementsRepositoryContract } from './requirements.repository.contract';

// The same contract against Postgres (npm run test:db): a fresh database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'requirements.repository.feature'))],
  [
    requirementsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresRequirementsRepository(testDatabase().db);
    }),
  ],
);
