import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockRepositories } from '../repositories';
import { languageReferencesContract } from './language-references.contract';

// The contract on the mocks (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'language-references.repository.feature'))],
  [languageReferencesContract(() => Promise.resolve(createMockRepositories()))],
);
