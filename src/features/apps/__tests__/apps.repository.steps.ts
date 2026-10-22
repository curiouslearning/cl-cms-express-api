import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createMockLanguagesRepository } from '@/features/languages';
import { featurePath } from '@test/support/test-app';
import { createMockAppsRepository, mockPreviousRelease } from '../apps.repository.mock';
import { appsRepositoryContract } from './apps.repository.contract';

// The contract against the in-memory mock (default suite), with the languages fixtures as the known languages.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'apps.repository.feature'))],
  [
    appsRepositoryContract(() => {
      const languages = createMockLanguagesRepository();
      return Promise.resolve(
        createMockAppsRepository(undefined, {
          languageExists: async (code) => (await languages.findByCode(code)) !== undefined,
        }),
      );
    }, mockPreviousRelease),
  ],
);
