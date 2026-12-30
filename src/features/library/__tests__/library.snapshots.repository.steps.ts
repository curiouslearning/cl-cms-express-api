import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createMockUnitOfWork } from '@/shared/data/unit-of-work';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { snapshotsContract, type SnapshotRig } from './library.snapshots.repository.contract';

// The snapshot contract on the in-memory repository (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.snapshots.repository.feature'))],
  [
    snapshotsContract(() => {
      const failItems: SnapshotRig['failItems'] = { on: false };
      const registry = createMockRegistry({
        languageExists: (code) => Promise.resolve(code !== 'zz'),
        beforeSnapshotItems: () => (failItems.on ? Promise.reject(new Error('Storing the snapshot items failed')) : Promise.resolve()),
      });
      return Promise.resolve({ repo: registry.repository, unitOfWork: createMockUnitOfWork(), failItems });
    }),
  ],
);
