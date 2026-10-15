import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockManifestsRepository } from '../manifests.repository.mock';
import { manifestsRepositoryContract } from './manifests.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'manifests.repository.feature'))],
  [manifestsRepositoryContract(() => Promise.resolve(createMockManifestsRepository()))],
);
