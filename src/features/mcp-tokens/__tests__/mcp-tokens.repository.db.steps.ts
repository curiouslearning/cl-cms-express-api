import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresMcpTokensRepository } from '../mcp-tokens.repository.postgres';
import { mcpTokensRepositoryContract } from './mcp-tokens.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'mcp-tokens.repository.feature'))],
  [
    mcpTokensRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresMcpTokensRepository(testDatabase().db);
    }),
  ],
);
