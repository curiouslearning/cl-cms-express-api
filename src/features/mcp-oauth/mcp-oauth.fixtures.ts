import type { McpOAuthClientRecord } from './mcp-oauth.repository';

/** No client is seeded: Claude registers itself (DCR) when a member connects. */
export const mcpOAuthClientFixtures = (): McpOAuthClientRecord[] => [];
