import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createMockUnitOfWork } from '@/shared/data/unit-of-work';
import { featurePath } from '@test/support/test-app';
import { createMockReviewsRepository } from '../library.reviews.repository.mock';
import { reviewsContract } from './library.reviews.repository.contract';

// The review contract on the in-memory repository (default suite).
autoBindSteps([loadFeature(featurePath(__dirname, 'library.reviews.repository.feature'))], [
  reviewsContract(() => {
    const retired = new Set<string>();
    return Promise.resolve({
      repository: createMockReviewsRepository({ assetLive: (id) => Promise.resolve(!retired.has(id)) }),
      unitOfWork: createMockUnitOfWork(),
      retire: (id) => {
        retired.add(id);
        return Promise.resolve();
      },
    });
  }),
]);
