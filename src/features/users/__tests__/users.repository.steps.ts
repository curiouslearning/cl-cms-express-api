import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockUsersRepository } from '../users.repository.mock';
import { usersRepositoryContract } from './users.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'users.repository.feature'))],
  [usersRepositoryContract(() => Promise.resolve(createMockUsersRepository()))],
);
