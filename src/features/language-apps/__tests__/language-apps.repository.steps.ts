import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockLanguageAppOverridesRepository } from '../language-apps.repository.mock';
import { languageAppOverridesRepositoryContract } from './language-apps.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'language-apps.repository.feature'))],
  [
    languageAppOverridesRepositoryContract((rows) =>
      Promise.resolve(createMockLanguageAppOverridesRepository(rows.map((row) => ({ state: 'on', ...row })))),
    ),
  ],
);
