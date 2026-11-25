import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockPendingPackDeletionsRepository } from '../content-items.pending.repository.mock';
import { pendingPackDeletionsRepositoryContract } from './content-items.pending.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'content-items.pending.repository.feature'))],
  [pendingPackDeletionsRepositoryContract(() => Promise.resolve(createMockPendingPackDeletionsRepository()))],
);
