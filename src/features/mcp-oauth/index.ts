import type { Request, Router } from 'express';
import { publicBaseOf } from '@/shared/http/public-base';
import { authorizationServerRouter, protectedResourceRouter } from './mcp-oauth.discovery';
import { createMcpOAuthRouter } from './mcp-oauth.routes';
import { createMcpOAuthService, type McpOAuthServiceDeps } from './mcp-oauth.service';
import type { OAuthEndpoints } from './mcp-oauth.types';

export type { McpOAuthClientRecord, McpOAuthCodeRecord, McpOAuthGrantRecord, McpOAuthRepository } from './mcp-oauth.repository';
export { createMockMcpOAuthRepository } from './mcp-oauth.repository.mock';
export { createPostgresMcpOAuthRepository, seedMcpOAuth } from './mcp-oauth.repository.postgres';
export { mcpOAuthClientsTable, mcpOAuthCodesTable, mcpOAuthGrantsTable } from './mcp-oauth.schema';
export { OAUTH_ACCESS_PREFIX } from './mcp-oauth.types';

/** The protected MCP endpoint, as mounted by `buildCms`. */
export const MCP_RESOURCE_PATH = '/api/mcp';

/** Where an MCP client finds the protected resource metadata (named in the 401 challenge of `/api/mcp`). */
export const resourceMetadataUrl = (base: string): string => `${base}/.well-known/oauth-protected-resource${MCP_RESOURCE_PATH}`;

export interface McpOAuthModuleDeps extends McpOAuthServiceDeps {
  /** PUBLIC_API_BASE: the issuer and resource origin (default: the request's origin). */
  publicApiBase?: string | undefined;
}

export interface McpOAuthModule {
  /** `/api/oauth`: register, authorize, token, revoke. */
  oauth: Router;
  /** `/.well-known/oauth-protected-resource`. */
  protectedResource: Router;
  /** `/.well-known/oauth-authorization-server`. */
  authorizationServer: Router;
  /** The MCP token id an OAuth access token stands for (the `/api/mcp` guard's delegated port). */
  accessTokenOwner: (raw: string) => Promise<string | undefined>;
}

/** Composition root of the Claude connector's authorization server (spec 025). */
export function mcpOAuthModule({ publicApiBase, ...deps }: McpOAuthModuleDeps): McpOAuthModule {
  const service = createMcpOAuthService(deps);
  const endpointsOf = (req: Request): OAuthEndpoints => {
    const issuer = publicBaseOf(req, publicApiBase);
    return { issuer, resource: `${issuer}${MCP_RESOURCE_PATH}` };
  };
  return {
    oauth: createMcpOAuthRouter(service, endpointsOf),
    protectedResource: protectedResourceRouter(endpointsOf),
    authorizationServer: authorizationServerRouter(endpointsOf),
    accessTokenOwner: service.accessTokenOwner,
  };
}
