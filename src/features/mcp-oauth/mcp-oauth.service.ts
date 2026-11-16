import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { OAuthError } from '@/shared/http/errors';
import type { McpOAuthGrantRecord, McpOAuthRepository } from './mcp-oauth.repository';
import { isAllowedRedirectUri, matchesRegisteredRedirect, withQuery } from './mcp-oauth.redirects';
import {
  ACCESS_TTL_MS,
  ABANDONED_CLIENT_TTL_MS,
  CODE_TTL_MS,
  OAUTH_ACCESS_PREFIX,
  OAUTH_CODE_PREFIX,
  OAUTH_REFRESH_PREFIX,
  OAUTH_SCOPE,
  REFRESH_TTL_MS,
  type OAuthEndpoints,
  type RegisteredClient,
  type TokenResponse,
} from './mcp-oauth.types';
import type { AuthorizeParams, CodeGrantInput, RefreshGrantInput, RegistrationInput, RevokeInput, TokenRequest } from './mcp-oauth.validation';

export interface McpOAuthServiceDeps {
  repository: McpOAuthRepository;
  /** From mcp-tokens: a pasted raw MCP token → its id, or null (malformed, unknown, owner not on the allowlist). */
  verifyMcpToken: (raw: string) => Promise<{ tokenId: string } | null>;
  /** From mcp-tokens: whether the MCP token still exists and its owner is still on the allowlist. */
  mcpTokenActive: (tokenId: string) => Promise<boolean>;
  now?: () => Date;
  generateId?: () => string;
  /** The random part of codes and tokens (default: 32 random bytes, base64url). */
  generateSecret?: () => string;
}

/** A request the authorize page may show: the client is known and the redirect URI is registered. */
export interface AuthorizationRequest {
  clientId: string;
  clientName: string | null;
  redirectUri: string;
  codeChallenge: string;
  state: string | undefined;
}

/**
 * `invalid`: show an error page, never redirect (unknown client or unregistered redirect URI, RFC 6749 §4.1.2.1);
 * `redirect`: send the browser back to the client with an error; `ok`: show the token page.
 */
export type AuthorizationCheck =
  | { kind: 'invalid'; message: string }
  | { kind: 'redirect'; location: string }
  | { kind: 'ok'; request: AuthorizationRequest };

export type ApproveOutcome = { kind: 'redirect'; location: string } | { kind: 'invalid-token' };

export interface McpOAuthService {
  register: (input: RegistrationInput) => Promise<RegisteredClient>;
  checkAuthorization: (params: AuthorizeParams, endpoints: OAuthEndpoints) => Promise<AuthorizationCheck>;
  approve: (request: AuthorizationRequest, rawMcpToken: string, endpoints: OAuthEndpoints) => Promise<ApproveOutcome>;
  deny: (request: AuthorizationRequest, endpoints: OAuthEndpoints) => string;
  token: (input: TokenRequest, endpoints: OAuthEndpoints) => Promise<TokenResponse>;
  revoke: (input: RevokeInput) => Promise<void>;
  /** The MCP token id an OAuth access token stands for; undefined when it is unknown, malformed or expired. */
  accessTokenOwner: (raw: string) => Promise<string | undefined>;
}

export const hashSecret = (raw: string): string => createHash('sha256').update(raw).digest('hex');

/** RFC 7636 §4.1: 43-128 characters of the unreserved set. */
const PKCE_VALUE = /^[A-Za-z0-9\-._~]{43,128}$/;

const pkceMatches = (verifier: string, challenge: string): boolean => {
  if (!PKCE_VALUE.test(verifier)) return false;
  const computed = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const expected = Buffer.from(challenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
};

/** A resource indicator in canonical form (RFC 8707 §2, MCP "Canonical Server URI"); undefined if it is not one. */
export function canonicalResource(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (url.hash !== '' || raw.includes('#')) return undefined;
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}${url.search}`;
  } catch {
    return undefined;
  }
}

const invalidGrant = (why: string): OAuthError => new OAuthError('invalid_grant', why);

export function createMcpOAuthService({
  repository,
  verifyMcpToken,
  mcpTokenActive,
  now = () => new Date(),
  generateId = randomUUID,
  generateSecret = () => randomBytes(32).toString('base64url'),
}: McpOAuthServiceDeps): McpOAuthService {
  const later = (ms: number): Date => new Date(now().getTime() + ms);
  const expired = (at: Date): boolean => at.getTime() <= now().getTime();

  /** `resource`, when sent, must name this server's MCP endpoint (RFC 8707; research R5). */
  const checkResource = (resource: string | undefined, endpoints: OAuthEndpoints): void => {
    if (resource === undefined) return;
    if (canonicalResource(resource) !== canonicalResource(endpoints.resource)) {
      throw new OAuthError('invalid_target', `This server only issues tokens for ${endpoints.resource}`);
    }
  };

  const findClient = async (clientId: string) => {
    const client = await repository.findClient(clientId);
    if (!client) throw new OAuthError('invalid_client', 'Unknown client_id: register the client again', 401);
    return client;
  };

  /** New access and refresh tokens, and what the grant stores of them. */
  const mintTokens = () => {
    const accessToken = OAUTH_ACCESS_PREFIX + generateSecret();
    const refreshToken = OAUTH_REFRESH_PREFIX + generateSecret();
    const at = now();
    return {
      response: { access_token: accessToken, token_type: 'Bearer' as const, expires_in: ACCESS_TTL_MS / 1000, refresh_token: refreshToken, scope: OAUTH_SCOPE },
      stored: {
        accessTokenHash: hashSecret(accessToken),
        accessExpiresAt: new Date(at.getTime() + ACCESS_TTL_MS),
        refreshTokenHash: hashSecret(refreshToken),
        refreshExpiresAt: new Date(at.getTime() + REFRESH_TTL_MS),
        updatedAt: at,
      },
    };
  };

  const exchangeCode = async (input: CodeGrantInput, endpoints: OAuthEndpoints): Promise<TokenResponse> => {
    const client = await findClient(input.client_id);
    checkResource(input.resource, endpoints);
    // Taken before any check: a code is single use even when this exchange fails (RFC 6749 §4.1.2).
    const code = input.code.startsWith(OAUTH_CODE_PREFIX) ? await repository.takeCode(hashSecret(input.code)) : undefined;
    if (!code || expired(code.expiresAt)) throw invalidGrant('The authorization code is unknown, used or expired');
    if (code.clientId !== client.id) throw invalidGrant('The authorization code was issued to another client');
    if (code.redirectUri !== input.redirect_uri) throw invalidGrant('redirect_uri does not match the authorization request');
    if (!pkceMatches(input.code_verifier, code.codeChallenge)) throw invalidGrant('code_verifier does not match the code challenge');
    if (!(await mcpTokenActive(code.mcpTokenId))) throw invalidGrant('The MCP token was revoked');
    await repository.purgeExpired(now());
    const { response, stored } = mintTokens();
    const grant: McpOAuthGrantRecord = {
      id: generateId(),
      clientId: client.id,
      mcpTokenId: code.mcpTokenId,
      resource: code.resource,
      scope: code.scope,
      createdAt: stored.updatedAt,
      ...stored,
    };
    await repository.insertGrant(grant);
    await repository.markGranted(client.id, stored.updatedAt);
    return response;
  };

  const refresh = async (input: RefreshGrantInput, endpoints: OAuthEndpoints): Promise<TokenResponse> => {
    const client = await findClient(input.client_id);
    checkResource(input.resource, endpoints);
    const oldHash = hashSecret(input.refresh_token);
    const grant = input.refresh_token.startsWith(OAUTH_REFRESH_PREFIX) ? await repository.findGrantByRefreshHash(oldHash) : undefined;
    if (!grant || grant.clientId !== client.id) throw invalidGrant('The refresh token is unknown or was already used');
    if (expired(grant.refreshExpiresAt) || !(await mcpTokenActive(grant.mcpTokenId))) {
      await repository.deleteGrant(grant.id);
      throw invalidGrant('The refresh token expired or its MCP token was revoked');
    }
    const { response, stored } = mintTokens();
    // Rotation (OAuth 2.1 §4.3.1): the old refresh and access tokens stop working in this same step.
    if (!(await repository.rotateGrant(oldHash, stored))) throw invalidGrant('The refresh token was already used');
    return { ...response, scope: grant.scope };
  };

  return {
    register: async (input) => {
      const rejected = input.redirect_uris.find((uri) => !isAllowedRedirectUri(uri));
      if (rejected !== undefined) {
        throw new OAuthError('invalid_redirect_uri', `Redirect URI not allowed: ${rejected}. Only Claude's callback and loopback URIs are accepted`);
      }
      // Expired codes and grants go first, then registrations that were abandoned before any grant (research R13).
      await repository.purgeExpired(now());
      await repository.pruneClients(new Date(now().getTime() - ABANDONED_CLIENT_TTL_MS));
      const row = await repository.insertClient({
        id: generateId(),
        clientName: input.client_name ?? null,
        redirectUris: input.redirect_uris,
        createdAt: now(),
        firstGrantedAt: null,
      });
      return {
        client_id: row.id,
        client_id_issued_at: Math.floor(row.createdAt.getTime() / 1000),
        ...(row.clientName === null ? {} : { client_name: row.clientName }),
        redirect_uris: row.redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        // Public clients only (research R3): whatever was asked, no secret is issued.
        token_endpoint_auth_method: 'none',
      };
    },

    checkAuthorization: async (params, endpoints) => {
      const client = params.client_id === undefined ? undefined : await repository.findClient(params.client_id);
      if (!client) return { kind: 'invalid', message: 'This sign-in request names an application the CMS does not know. Remove the connector in Claude and connect again.' };
      const redirectUri = params.redirect_uri;
      if (redirectUri === undefined || !matchesRegisteredRedirect(client.redirectUris, redirectUri)) {
        return { kind: 'invalid', message: 'This sign-in request returns to an address the application did not register.' };
      }
      const back = (error: string, description: string): AuthorizationCheck => ({
        kind: 'redirect',
        location: withQuery(redirectUri, { error, error_description: description, state: params.state, iss: endpoints.issuer }),
      });
      if (params.response_type !== 'code') return back('unsupported_response_type', 'Only response_type=code is supported');
      if (params.code_challenge === undefined || !PKCE_VALUE.test(params.code_challenge) || params.code_challenge_method !== 'S256') {
        return back('invalid_request', 'PKCE with code_challenge_method=S256 is required');
      }
      if (params.resource !== undefined && canonicalResource(params.resource) !== canonicalResource(endpoints.resource)) {
        return back('invalid_target', `This server only issues tokens for ${endpoints.resource}`);
      }
      return {
        kind: 'ok',
        request: { clientId: client.id, clientName: client.clientName, redirectUri, codeChallenge: params.code_challenge, state: params.state },
      };
    },

    approve: async (request, rawMcpToken, endpoints) => {
      const verified = await verifyMcpToken(rawMcpToken.trim());
      if (!verified) return { kind: 'invalid-token' };
      // Codes that were never exchanged would otherwise stay until the next exchange.
      await repository.purgeExpired(now());
      const code = OAUTH_CODE_PREFIX + generateSecret();
      await repository.insertCode({
        codeHash: hashSecret(code),
        clientId: request.clientId,
        mcpTokenId: verified.tokenId,
        redirectUri: request.redirectUri,
        codeChallenge: request.codeChallenge,
        resource: endpoints.resource,
        scope: OAUTH_SCOPE,
        expiresAt: later(CODE_TTL_MS),
        createdAt: now(),
      });
      return { kind: 'redirect', location: withQuery(request.redirectUri, { code, state: request.state, iss: endpoints.issuer }) };
    },

    deny: (request, endpoints) =>
      withQuery(request.redirectUri, { error: 'access_denied', error_description: 'The member cancelled the connection', state: request.state, iss: endpoints.issuer }),

    token: (input, endpoints) => (input.grant_type === 'authorization_code' ? exchangeCode(input, endpoints) : refresh(input, endpoints)),

    revoke: async ({ token, client_id: clientId }) => {
      const hash = hashSecret(token);
      const grant = token.startsWith(OAUTH_REFRESH_PREFIX)
        ? await repository.findGrantByRefreshHash(hash)
        : token.startsWith(OAUTH_ACCESS_PREFIX)
          ? await repository.findGrantByAccessHash(hash)
          : undefined;
      // RFC 7009 §2.2: the answer is the same whether or not anything matched.
      if (grant && (clientId === undefined || clientId === grant.clientId)) await repository.deleteGrant(grant.id);
    },

    accessTokenOwner: async (raw) => {
      if (!raw.startsWith(OAUTH_ACCESS_PREFIX)) return undefined;
      const grant = await repository.findGrantByAccessHash(hashSecret(raw));
      return grant && !expired(grant.accessExpiresAt) ? grant.mcpTokenId : undefined;
    },
  };
}
