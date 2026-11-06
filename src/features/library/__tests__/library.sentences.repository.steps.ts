import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { failingRegistry, textAssetContract, type SyllableRig } from './library.textassets.repository.contract';

// The sentence contract on the in-memory repository (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.sentences.repository.feature'))],
  [
    textAssetContract('sentence', () => {
      const failAfter: SyllableRig['failAfter'] = { call: null };
      const referenced = new Set<string>();
      const registry = createMockRegistry({
        languageExists: (code) => Promise.resolve(code !== 'zz'),
        countReferences: (targets) => Promise.resolve(targets.some((t) => referenced.has(t.id)) ? 1 : 0),
        wrapWriter: (writer) => failingRegistry(writer, failAfter),
      });
      return Promise.resolve({ repo: registry.repository, failAfter, referenced });
    }),
  ],
);
