import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresGameManifestsRepository } from '../game-manifests.repository.postgres';
import { gameManifestEntriesTable, gameManifestsTable } from '../game-manifests.schema';
import { gameManifestsRepositoryContract } from './game-manifests.repository.contract';

// The same contract against Postgres (npm run test:db): a fresh database per scenario, holding the scenario's rows,
// inserted one by one so their insertion order is the table's.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'game-manifests.repository.feature'))],
  [
    gameManifestsRepositoryContract(async (manifests, entries) => {
      await resetTestDatabase();
      const { db } = testDatabase();
      for (const manifest of manifests) await db.insert(gameManifestsTable).values(manifest);
      if (entries.length > 0) await db.insert(gameManifestEntriesTable).values(entries);
      return createPostgresGameManifestsRepository(db);
    }),
  ],
);
