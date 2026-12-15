import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createMockPhonicsRepository } from '@/features/phonics';
import { createMockRegistry } from '@/features/library';
import { featurePath } from '@test/support/test-app';
import type { AssetRegistryWriter } from '../asset-registry';
import { createMockUnitOfWork, type UnitHandle } from '../unit-of-work';
import { batchWritesContract } from './batch-writes.contract';

// The batch write contract on the in-memory repositories (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'batch-writes.repository.feature'))],
  [
    batchWritesContract(() => {
      const languageExists = (code: string): Promise<boolean> => Promise.resolve(code !== 'zz');
      const registry = createMockRegistry({ languageExists });
      const phonics = createMockPhonicsRepository(undefined, { registry: registry.writer, languageExists });
      return Promise.resolve({
        phonics,
        library: registry.repository,
        unitOfWork: createMockUnitOfWork(),
        registry: registry.writer as unknown as AssetRegistryWriter<UnitHandle>,
      });
    }),
  ],
);
