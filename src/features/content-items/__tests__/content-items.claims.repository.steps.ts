import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockUploadClaimsRepository } from '../content-items.claims.repository.mock';
import { uploadClaimsRepositoryContract } from './content-items.claims.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'content-items.claims.repository.feature'))],
  [uploadClaimsRepositoryContract(() => Promise.resolve(createMockUploadClaimsRepository()))],
);
