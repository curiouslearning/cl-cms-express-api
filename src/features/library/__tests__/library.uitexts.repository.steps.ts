import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { failingRegistry, type SyllableRig } from './library.textassets.repository.contract';
import { uiTextContract } from './library.uitexts.repository.contract';

// The UI text contract on the in-memory repository (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.uitexts.repository.feature'))],
  [
    uiTextContract(() => {
      const failAfter: SyllableRig['failAfter'] = { call: null };
      const referenced = new Set<string>();
      const registry = createMockRegistry({
        languageExists: (code) => Promise.resolve(code !== 'zz'),
        countReferences: () => Promise.resolve(0),
        wrapWriter: (writer) => failingRegistry(writer, failAfter),
      });
      return Promise.resolve({ repo: registry.repository, failAfter, referenced });
    }),
  ],
);
