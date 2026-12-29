import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockReviewsRepository } from '../library.reviews.repository.mock';
import { reviewsContract } from './library.reviews.repository.contract';

// The review contract on the in-memory repository (default suite).
autoBindSteps([loadFeature(featurePath(__dirname, 'library.reviews.repository.feature'))], [reviewsContract(() => Promise.resolve(createMockReviewsRepository()))]);
