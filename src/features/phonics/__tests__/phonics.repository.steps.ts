import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockPhonicsRepository } from '../phonics.repository.mock';
import { phonicsRepositoryContract } from './phonics.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'phonics.repository.feature'))],
  [phonicsRepositoryContract(() => Promise.resolve(createMockPhonicsRepository()))],
);
