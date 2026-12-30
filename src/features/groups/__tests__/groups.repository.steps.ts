import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockGroupsRepository } from '../groups.repository.mock';
import { groupsRepositoryContract } from './groups.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'groups.repository.feature'))],
  [groupsRepositoryContract((groups, manifests, manifestExists) => Promise.resolve(createMockGroupsRepository({ groups, manifests }, { manifestExists })))],
);
