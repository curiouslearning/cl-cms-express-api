import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresPublishingRepository, seedPublishing } from '../publishing.repository.postgres';
import { publishingStateTable } from '../publishing.schema';
import { publishingRepositoryContract } from './publishing.repository.contract';

// The same contract against Postgres (npm run test:db): the stored state row is replaced by the scenario's.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'publishing.repository.feature'))],
  [
    publishingRepositoryContract(async (seed) => {
      await resetTestDatabase();
      const { db } = testDatabase();
      await db.delete(publishingStateTable);
      if (seed) await seedPublishing(db, seed);
      return createPostgresPublishingRepository(db);
    }),
  ],
);
