import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresSchemaProposalsRepository } from '../apps.proposals.repository.postgres';
import { schemaProposalsRepositoryContract } from './apps.proposals.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'apps.proposals.repository.feature'))],
  [
    schemaProposalsRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresSchemaProposalsRepository(testDatabase().db);
    }),
  ],
);
