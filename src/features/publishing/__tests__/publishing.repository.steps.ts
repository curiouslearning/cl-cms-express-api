import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockPublishingRepository } from '../publishing.repository.mock';
import { publishingRepositoryContract } from './publishing.repository.contract';

// The contract against the in-memory mock (default suite). "Nothing stored" is the mock's default seed.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'publishing.repository.feature'))],
  [
    publishingRepositoryContract((seed) =>
      Promise.resolve(seed ? createMockPublishingRepository(seed) : createMockPublishingRepository()),
    ),
  ],
);
