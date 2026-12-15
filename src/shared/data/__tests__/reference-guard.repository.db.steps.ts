import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createRepositories } from '../repositories';
import { referenceGuardContract } from './reference-guard.contract';

// The same contract on Postgres (npm run test:db), where the delete and the save really race on row locks.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'reference-guard.repository.feature'))],
  [
    referenceGuardContract(async () => {
      await resetTestDatabase();
      return createRepositories('postgres', { db: testDatabase().db });
    }),
  ],
);
