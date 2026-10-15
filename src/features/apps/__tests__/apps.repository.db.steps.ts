import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { lockLanguageForShare } from '@/features/languages';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresAppsRepository } from '../apps.repository.postgres';
import { appsRepositoryContract } from './apps.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'apps.repository.feature'))],
  [
    appsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresAppsRepository(testDatabase().db, { lockLanguage: lockLanguageForShare });
    }),
  ],
);
