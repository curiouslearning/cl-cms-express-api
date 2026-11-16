import { Router, type Request } from 'express';
import { OAUTH_SCOPE, type OAuthEndpoints } from './mcp-oauth.types';

/** RFC 9728 protected resource metadata of the MCP endpoint. */
export const protectedResourceMetadata = ({ issuer, resource }: OAuthEndpoints) => ({
  resource,
  authorization_servers: [issuer],
  scopes_supported: [OAUTH_SCOPE],
  bearer_methods_supported: ['header'],
  resource_name: 'Curious Learning CMS',
});

/** RFC 8414 authorization server metadata. */
export const authorizationServerMetadata = ({ issuer }: OAuthEndpoints) => ({
  issuer,
  authorization_endpoint: `${issuer}/api/oauth/authorize`,
  token_endpoint: `${issuer}/api/oauth/token`,
  registration_endpoint: `${issuer}/api/oauth/register`,
  revocation_endpoint: `${issuer}/api/oauth/revoke`,
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  revocation_endpoint_auth_methods_supported: ['none'],
  scopes_supported: [OAUTH_SCOPE],
  authorization_response_iss_parameter_supported: true,
});

/**
 * Mounted at `/.well-known/oauth-protected-resource`: the document for the MCP endpoint at its path-specific URL
 * (`/api/mcp`, what the 401 challenge names) and at the root, the fallback MCP clients probe next.
 */
export function protectedResourceRouter(endpointsOf: (req: Request) => OAuthEndpoints): Router {
  const router = Router();
  router.get('/api/mcp', (req, res) => {
    res.json(protectedResourceMetadata(endpointsOf(req)));
  });
  router.get('/', (req, res) => {
    res.json(protectedResourceMetadata(endpointsOf(req)));
  });
  return router;
}

/** Mounted at `/.well-known/oauth-authorization-server`. */
export function authorizationServerRouter(endpointsOf: (req: Request) => OAuthEndpoints): Router {
  const router = Router();
  router.get('/', (req, res) => {
    res.json(authorizationServerMetadata(endpointsOf(req)));
  });
  return router;
}
