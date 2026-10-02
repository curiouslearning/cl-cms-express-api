import type { Router } from 'express';
import { createMcpTokensRouter } from './mcp-tokens.routes';
import { createMcpTokensService, type McpTokensServiceDeps } from './mcp-tokens.service';

export type { McpTokenRecord, McpTokensRepository } from './mcp-tokens.repository';
export { createMockMcpTokensRepository } from './mcp-tokens.repository.mock';
export type { CreatedMcpToken, McpToken } from './mcp-tokens.types';

/** Composition root for the MCP tokens feature. */
export function mcpTokensModule(deps: McpTokensServiceDeps): Router {
  return createMcpTokensRouter(createMcpTokensService(deps));
}
