import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockRevisionsRepository } from '../revisions.repository.mock';
import { revisionsRepositoryContract } from './revisions.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'revisions.repository.feature'))],
  [revisionsRepositoryContract((rows) => Promise.resolve(createMockRevisionsRepository(rows)))],
);
