import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresReviewsRepository } from '../library.reviews.repository.postgres';
import { reviewsContract } from './library.reviews.repository.contract';

// The same contract on Postgres (npm run test:db).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.reviews.repository.feature'))],
  [
    reviewsContract(async () => {
      await resetTestDatabase();
      return createPostgresReviewsRepository(testDatabase().db);
    }),
  ],
);
