import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createPostgresUnitOfWork } from '@/shared/data/unit-of-work';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresReviewAssignmentsRepository } from '../review-assignments.repository.postgres';
import { GONE, reviewAssignmentsContract } from './review-assignments.repository.contract';

// The same contract on Postgres (npm run test:db).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'review-assignments.repository.feature'))],
  [
    reviewAssignmentsContract(async () => {
      await resetTestDatabase();
      const { db } = testDatabase();
      return { repository: createPostgresReviewAssignmentsRepository(db, { lockLanguage: (_tx, code) => Promise.resolve(code !== GONE) }), unitOfWork: createPostgresUnitOfWork(db) };
    }),
  ],
);
