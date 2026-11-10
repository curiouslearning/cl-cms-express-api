import { lowerRole, type CurrentUser, type RequestHeaders, type Role } from '@/shared/auth/auth';
import type { McpTokensRepository } from './mcp-tokens.repository';
import { hashToken } from './mcp-tokens.service';
import { MCP_TOKEN_PREFIX, type TokenPermission } from './mcp-tokens.types';

/** An `edit` token acts as an editor (`user`), an `upload` token as a contributor. */
export const TOKEN_ROLE: Record<TokenPermission, Role> = { edit: 'user', upload: 'contributor' };

export interface TokenPrincipal {
  tokenId: string;
  permission: TokenPermission;
  /** Role already capped by the token's permission and the owner's current role. */
  user: CurrentUser;
}

export interface TokenPrincipalDeps {
  repository: Pick<McpTokensRepository, 'findByHash'>;
  /** Supplied by the users feature: the owner's current allowlist entry. */
  findAllowlisted: (email: string) => Promise<{ email: string; role: Role } | undefined>;
}

export type TokenPrincipalOutcome = { kind: 'none' } | { kind: 'invalid' } | { kind: 'principal'; principal: TokenPrincipal };

/**
 * The one place a bearer header becomes a token, its permission and its owner, re-checked on every request.
 * `none` = no Authorization header; `invalid` = a header that names no usable token.
 */
export function resolveTokenPrincipal({ repository, findAllowlisted }: TokenPrincipalDeps) {
  return async (headers: RequestHeaders): Promise<TokenPrincipalOutcome> => {
    const header = headers.get('authorization');
    if (!header) return { kind: 'none' };
    const raw = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1];
    if (!raw?.startsWith(MCP_TOKEN_PREFIX)) return { kind: 'invalid' };
    const token = await repository.findByHash(hashToken(raw));
    const owner = token && (await findAllowlisted(token.ownerEmail));
    if (!token || !owner) return { kind: 'invalid' };
    return {
      kind: 'principal',
      principal: {
        tokenId: token.id,
        permission: token.permission,
        user: { email: owner.email, role: lowerRole(owner.role, TOKEN_ROLE[token.permission]), credential: 'bearer' },
      },
    };
  };
}

/** `headers -> principal`, or null for anything that is not a valid token of an allowlisted owner. */
export function createTokenPrincipalResolver(deps: TokenPrincipalDeps): (headers: RequestHeaders) => Promise<TokenPrincipal | null> {
  const resolve = resolveTokenPrincipal(deps);
  return async (headers) => {
    const outcome = await resolve(headers);
    return outcome.kind === 'principal' ? outcome.principal : null;
  };
}
