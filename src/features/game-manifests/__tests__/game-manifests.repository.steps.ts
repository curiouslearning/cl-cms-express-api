import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockGameManifestsRepository } from '../game-manifests.repository.mock';
import { gameManifestsRepositoryContract } from './game-manifests.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'game-manifests.repository.feature'))],
  [gameManifestsRepositoryContract((manifests, entries) => Promise.resolve(createMockGameManifestsRepository({ manifests, entries })))],
);
