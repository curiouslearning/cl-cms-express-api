import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { languageAppOverridesFixtures, languageAppOverridesTable } from '@/features/language-apps';
import { featurePath } from '@test/support/test-app';
import { createRepositories } from '../repositories';
import { languageReferencesContract } from './language-references.contract';

// The same contract on Postgres (npm run test:db), where the two writes really race.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'language-references.repository.feature'))],
  [
    languageReferencesContract(async () => {
      await resetTestDatabase();
      // The overrides fixtures are mock-only (spec 029 R13): insert them so both data sources start alike.
      await testDatabase().db.insert(languageAppOverridesTable).values(languageAppOverridesFixtures());
      return createRepositories('postgres', { db: testDatabase().db });
    }),
  ],
);
