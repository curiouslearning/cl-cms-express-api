import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresMcpOAuthRepository } from '../mcp-oauth.repository.postgres';
import { mcpOAuthRepositoryContract } from './mcp-oauth.repository.contract';

// The same contract against Postgres (npm run test:db): a freshly seeded database per scenario.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'mcp-oauth.repository.feature'))],
  [
    mcpOAuthRepositoryContract(async () => {
      await resetTestDatabase();
      return createPostgresMcpOAuthRepository(testDatabase().db);
    }),
  ],
);
