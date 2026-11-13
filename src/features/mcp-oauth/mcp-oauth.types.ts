/** Prefixes of the raw secrets this feature issues (none starts with `crmcp_`, so the REST bearer strategy refuses them). */
export const OAUTH_CODE_PREFIX = 'crmcpac_';
export const OAUTH_ACCESS_PREFIX = 'crmcpat_';
export const OAUTH_REFRESH_PREFIX = 'crmcprt_';

/** The one scope: what the bound MCP token allows. */
export const OAUTH_SCOPE = 'mcp';

/** Lifetimes (research R6). */
export const CODE_TTL_MS = 5 * 60_000;
export const ACCESS_TTL_MS = 60 * 60_000;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;
/**
 * Registrations that never got a grant are pruned, when a client registers, once older than this (research R13).
 * Clients that ever got a grant are kept for good.
 */
export const ABANDONED_CLIENT_TTL_MS = 7 * 24 * 60 * 60_000;

/** Where this server lives, derived from the request (or PUBLIC_API_BASE) on every call. */
export interface OAuthEndpoints {
  /** The authorization server's issuer: the API's public origin. */
  issuer: string;
  /** The protected resource: `<issuer>/api/mcp`. */
  resource: string;
}

/** RFC 7591 §3.2.1 registration response. */
export interface RegisteredClient {
  client_id: string;
  client_id_issued_at: number;
  client_name?: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: 'none';
}

/** RFC 6749 §5.1 token response. */
export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}
