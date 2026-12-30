import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createPostgresUnitOfWork } from '@/shared/data/unit-of-work';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresLibraryRepository, createPostgresRegistryWriter } from '../library.registry';
import { snapshotsContract, type SnapshotRig } from './library.snapshots.repository.contract';

// The same contract on Postgres (npm run test:db): real transactions and an advisory lock; the racing scenarios use
// two pooled connections.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.snapshots.repository.feature'))],
  [
    snapshotsContract(async () => {
      await resetTestDatabase();
      const failItems: SnapshotRig['failItems'] = { on: false };
      return {
        repo: createPostgresLibraryRepository(testDatabase().db, {
          registry: createPostgresRegistryWriter(),
          lockLanguage: (_tx, code) => Promise.resolve(code !== 'zz'),
          beforeSnapshotItems: () => (failItems.on ? Promise.reject(new Error('Storing the snapshot items failed')) : Promise.resolve()),
        }),
        unitOfWork: createPostgresUnitOfWork(testDatabase().db),
        failItems,
      };
    }),
  ],
);
