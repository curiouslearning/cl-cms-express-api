import type { Router } from 'express';
import { createMcpTokensRouter } from './mcp-tokens.routes';
import { createMcpTokensService, type McpTokensServiceDeps } from './mcp-tokens.service';

export type { McpTokenRecord, McpTokensRepository } from './mcp-tokens.repository';
export { createMockMcpTokensRepository } from './mcp-tokens.repository.mock';
export { createPostgresMcpTokensRepository, seedMcpTokens } from './mcp-tokens.repository.postgres';
export { mcpTokensTable } from './mcp-tokens.schema';
export { hashToken } from './mcp-tokens.service';
export { createTokenPrincipalResolver, createTokenVerifier, type DelegatedTokens, type TokenPrincipal, type TokenVerifier } from './mcp-tokens.principal';
export { createBearerStrategy } from './mcp-tokens.strategy';
export { MCP_TOKEN_PREFIX, TOKEN_PERMISSIONS } from './mcp-tokens.types';
export type { CreatedMcpToken, McpToken, TokenPermission } from './mcp-tokens.types';

/** Composition root for the MCP tokens feature. */
export function mcpTokensModule(deps: McpTokensServiceDeps): Router {
  return createMcpTokensRouter(createMcpTokensService(deps));
}
