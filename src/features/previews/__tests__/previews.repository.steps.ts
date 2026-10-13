import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockPreviewsRepository } from '../previews.repository.mock';
import { previewsRepositoryContract } from './previews.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'previews.repository.feature'))],
  [previewsRepositoryContract(() => Promise.resolve(createMockPreviewsRepository()))],
);
