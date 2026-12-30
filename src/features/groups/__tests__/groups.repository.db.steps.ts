import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresGroupsRepository } from '../groups.repository.postgres';
import { groupManifestsTable, groupsTable } from '../groups.schema';
import { groupsRepositoryContract } from './groups.repository.contract';

// The same contract against Postgres (npm run test:db): a fresh database per scenario, its rows inserted one by one so
// their insertion order is the table's.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'groups.repository.feature'))],
  [
    groupsRepositoryContract(async (groups, manifests, exists) => {
      await resetTestDatabase();
      const { db } = testDatabase();
      for (const group of groups) await db.insert(groupsTable).values(group);
      if (manifests.length > 0) await db.insert(groupManifestsTable).values(manifests);
      return createPostgresGroupsRepository(db, { lockManifest: (_tx, id) => exists(id) });
    }),
  ],
);
