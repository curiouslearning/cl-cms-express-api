import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockSchemaProposalsRepository } from '../apps.proposals.repository.mock';
import { schemaProposalsRepositoryContract } from './apps.proposals.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'apps.proposals.repository.feature'))],
  [schemaProposalsRepositoryContract(() => Promise.resolve(createMockSchemaProposalsRepository()))],
);
