import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createRepositories } from '../repositories';
import { languageReferencesContract } from './language-references.contract';

// The same contract on Postgres (npm run test:db), where the two writes really race.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'language-references.feature'))],
  [
    languageReferencesContract(async () => {
      await resetTestDatabase();
      return createRepositories('postgres', { db: testDatabase().db });
    }),
  ],
);
