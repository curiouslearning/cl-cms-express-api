import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockRequirementsRepository } from '../requirements.repository.mock';
import { requirementsRepositoryContract } from './requirements.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'requirements.repository.feature'))],
  [requirementsRepositoryContract(() => Promise.resolve(createMockRequirementsRepository()))],
);
