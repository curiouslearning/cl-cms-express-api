import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresLanguageAppOverridesRepository } from '../language-apps.repository.postgres';
import { languageAppOverridesTable } from '../language-apps.schema';
import { languageAppOverridesRepositoryContract } from './language-apps.repository.contract';

// The same contract against Postgres (npm run test:db): a fresh database per scenario, holding the scenario's rows.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'language-apps.repository.feature'))],
  [
    languageAppOverridesRepositoryContract(async (rows) => {
      await resetTestDatabase();
      const { db } = testDatabase();
      if (rows.length > 0) await db.insert(languageAppOverridesTable).values(rows);
      return createPostgresLanguageAppOverridesRepository(db);
    }),
  ],
);
