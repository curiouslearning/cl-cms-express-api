import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockSessionsRepository } from '../session.repository.mock';
import { sessionsRepositoryContract } from './session.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'session.repository.feature'))],
  [sessionsRepositoryContract(() => Promise.resolve(createMockSessionsRepository()))],
);
