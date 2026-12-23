import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createPostgresUnitOfWork } from '@/shared/data/unit-of-work';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresMediaDraftsRepository } from '../library.media-drafts.repository.postgres';
import { mediaDraftsContract } from './library.media-drafts.repository.contract';

// The same contract on Postgres (npm run test:db): the review runs in a real transaction.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.media-drafts.repository.feature'))],
  [
    mediaDraftsContract(async () => {
      await resetTestDatabase();
      const { db } = testDatabase();
      return { repo: createPostgresMediaDraftsRepository(db), unitOfWork: createPostgresUnitOfWork(db) };
    }),
  ],
);
