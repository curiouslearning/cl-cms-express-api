import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { contentItemsRepositoryContract } from './content-items.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'content-items.repository.feature'))],
  [contentItemsRepositoryContract(() => Promise.resolve(createMockContentItemsRepository()))],
);
