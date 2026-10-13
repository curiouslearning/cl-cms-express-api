import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresUsersRepository } from '../users.repository.postgres';
import { usersRepositoryContract } from './users.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'users.repository.feature'))],
  [
    usersRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresUsersRepository(testDatabase().db);
    }),
  ],
);
