import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createPostgresUnitOfWork } from '@/shared/data/unit-of-work';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresRevisionsRepository } from '../revisions.repository.postgres';
import { revisionsTable } from '../revisions.schema';
import { revisionsRepositoryContract } from './revisions.repository.contract';

// The same contract against Postgres (npm run test:db): a fresh database per scenario, holding the scenario's rows.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'revisions.repository.feature'))],
  [
    revisionsRepositoryContract(async (rows) => {
      await resetTestDatabase();
      const { db } = testDatabase();
      if (rows.length > 0) await db.insert(revisionsTable).values(rows);
      return { repo: createPostgresRevisionsRepository(db), unitOfWork: createPostgresUnitOfWork(db) };
    }),
  ],
);
