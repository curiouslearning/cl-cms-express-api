import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockMcpTokensRepository } from '../mcp-tokens.repository.mock';
import { mcpTokensRepositoryContract } from './mcp-tokens.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'mcp-tokens.repository.feature'))],
  [mcpTokensRepositoryContract(() => Promise.resolve(createMockMcpTokensRepository()))],
);
