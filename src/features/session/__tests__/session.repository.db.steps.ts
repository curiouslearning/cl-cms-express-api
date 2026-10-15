import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresSessionsRepository } from '../session.repository.postgres';
import { sessionsRepositoryContract } from './session.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'session.repository.feature'))],
  [
    sessionsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresSessionsRepository(testDatabase().db);
    }),
  ],
);
