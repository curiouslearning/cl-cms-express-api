import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockRepositories } from '../repositories';
import { referenceGuardContract } from './reference-guard.contract';

// The contract on the mocks (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'reference-guard.repository.feature'))],
  [referenceGuardContract(() => Promise.resolve(createMockRepositories()))],
);
