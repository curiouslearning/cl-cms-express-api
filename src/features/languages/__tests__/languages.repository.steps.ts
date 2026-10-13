import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockLanguagesRepository } from '../languages.repository.mock';
import { languagesRepositoryContract } from './languages.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'languages.repository.feature'))],
  [languagesRepositoryContract(() => Promise.resolve(createMockLanguagesRepository()))],
);
