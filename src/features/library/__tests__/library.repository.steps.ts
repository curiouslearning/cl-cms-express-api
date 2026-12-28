import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { registryContract } from './library.repository.contract';

// The registry contract against the in-memory registry (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.repository.feature'))],
  [
    registryContract(() => {
      const registry = createMockRegistry();
      return Promise.resolve({
        repository: registry.repository,
        run: (work) =>
          registry.atomically((unit) =>
            work({
              register: (entry) => registry.writer.register(unit, entry),
              touch: (id, change) => registry.writer.touch(unit, id, change),
              keepSoundAudio: (grapheme) => registry.writer.keepSoundAudio(unit, grapheme),
              retire: (id, at) => registry.writer.retire(unit, id, at),
              deleteByLanguage: (code) => registry.writer.deleteByLanguage(unit, code),
            }),
          ),
      });
    }),
  ],
);
