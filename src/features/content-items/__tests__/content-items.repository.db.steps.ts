import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { gameManifestEntriesTable, pinnedItemIdsIn } from '@/features/game-manifests';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresContentItemsRepository } from '../content-items.repository.postgres';
import { contentItemsRepositoryContract } from './content-items.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario. A pin is a manifest
// game row, read by the manifests' own check (as src/shared/data/repositories.ts wires it).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'content-items.repository.feature'))],
  [
    contentItemsRepositoryContract(
      async () => {
        await resetTestDatabase();
        return createPostgresContentItemsRepository(testDatabase().db, { pinnedIn: pinnedItemIdsIn });
      },
      async (itemId) => {
        await testDatabase()
          .db.insert(gameManifestEntriesTable)
          .values({
            manifestId: 'contract-manifest',
            appKey: `contract:${itemId}`,
            engineSlug: 'ftm',
            position: 1,
            langItemId: itemId,
            updatedAt: new Date('2026-12-17T00:00:00.000Z'),
            updatedBy: 'editor@curiouslearning.org',
          });
      },
    ),
  ],
);
