import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createMockRegistry } from '@/features/library';
import { featurePath } from '@test/support/test-app';
import { createMockPhonicsRepository } from '../phonics.repository.mock';
import { failingRegistry, phonicsRegistryContract, type RegistryRig } from './phonics.registry.contract';

// The registry scenarios on the in-memory repository (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'phonics.registry.repository.feature'))],
  [
    phonicsRegistryContract(() => {
      const registry = createMockRegistry();
      const failAfter: RegistryRig['failAfter'] = { call: null };
      return Promise.resolve({
        repo: createMockPhonicsRepository(undefined, { registry: failingRegistry(registry.writer, failAfter) }),
        library: registry.repository,
        failAfter,
      });
    }),
  ],
);
