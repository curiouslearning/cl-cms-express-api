import { sql } from 'drizzle-orm';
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
    appsRepositoryContract(
      async () => {
        await resetTestDatabase();
        return createPostgresAppsRepository(testDatabase().db, { lockLanguage: lockLanguageForShare });
      },
      // The previous release deletes rows alone (it knows nothing of versions).
      () => ({
        deleteContentRow: async (id) => {
          await testDatabase().db.execute(sql`delete from app_contents where id = ${id}`);
        },
        deleteAppRow: async (id) => {
          await testDatabase().db.execute(sql`delete from apps where id = ${id}`);
        },
      }),
    ),
  ],
);
