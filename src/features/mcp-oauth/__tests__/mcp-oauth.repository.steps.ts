import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockMcpOAuthRepository } from '../mcp-oauth.repository.mock';
import { mcpOAuthRepositoryContract } from './mcp-oauth.repository.contract';

// The contract against the in-memory mock (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'mcp-oauth.repository.feature'))],
  [mcpOAuthRepositoryContract(() => Promise.resolve(createMockMcpOAuthRepository()))],
);
