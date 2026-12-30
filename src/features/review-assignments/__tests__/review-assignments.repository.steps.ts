import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createMockUnitOfWork } from '@/shared/data/unit-of-work';
import { featurePath } from '@test/support/test-app';
import { createMockReviewAssignmentsRepository } from '../review-assignments.repository.mock';
import { GONE, reviewAssignmentsContract } from './review-assignments.repository.contract';

// The contract on the in-memory repository (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'review-assignments.repository.feature'))],
  [
    reviewAssignmentsContract(() =>
      Promise.resolve({ repository: createMockReviewAssignmentsRepository({ languageExists: (code) => Promise.resolve(code !== GONE) }), unitOfWork: createMockUnitOfWork() }),
    ),
  ],
);
