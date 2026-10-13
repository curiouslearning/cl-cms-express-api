import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository } from '../engines.repository.mock';
import { enginesRepositoryContract } from './engines.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'engines.repository.feature'))],
  [enginesRepositoryContract(() => Promise.resolve(createMockEnginesRepository()))],
);
