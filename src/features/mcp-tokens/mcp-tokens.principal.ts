import { isReviewer, lowerRole, type CurrentUser, type RequestHeaders, type Role } from '@/shared/auth/auth';
import type { McpTokenRecord, McpTokensRepository } from './mcp-tokens.repository';
import { hashToken, tokenEnd } from './mcp-tokens.service';
import { MCP_TOKEN_PREFIX, type TokenPermission } from './mcp-tokens.types';

/** An `edit` token acts as an editor (`user`), an `upload` token as a contributor. */
export const TOKEN_ROLE: Record<TokenPermission, Role> = { edit: 'user', upload: 'contributor' };

export interface TokenPrincipal {
  tokenId: string;
  permission: TokenPermission;
  /** Role already capped by the token's permission and the owner's current role. */
  user: CurrentUser;
  /**
   * The owner's current role, not capped: only the MCP admin tools read it (Git Issue #113: an `edit` token whose owner
   * is an admin may call them). REST and every other tool use `user.role`.
   */
  ownerRole: Role;
}

/**
 * Bearer tokens another feature issues on behalf of an MCP token (spec 025: the OAuth access tokens of the Claude
 * connector). A delegated token resolves to the MCP token it stands for, then exactly like that token.
 */
export interface DelegatedTokens {
  /** The prefix of the delegated raw tokens (it must not start with `crmcp_`). */
  prefix: string;
  /** The id of the MCP token a delegated raw token stands for; undefined when unknown or expired. */
  tokenIdOf: (raw: string) => Promise<string | undefined>;
}

export interface TokenPrincipalDeps {
  repository: Pick<McpTokensRepository, 'findByHash' | 'findById'>;
  /** Supplied by the users feature: the owner's current allowlist entry; undefined once they are removed. */
  findAllowlisted: (email: string) => Promise<{ id: string; email: string; role: Role; createdAt: Date } | undefined>;
  /** Only the MCP endpoint's resolver gets this: the REST bearer strategy keeps refusing delegated tokens. */
  delegated?: DelegatedTokens | undefined;
  /** The clock that decides whether a token has ended (spec 070); the real one by default. */
  now?: (() => Date) | undefined;
}

export type TokenPrincipalOutcome = { kind: 'none' } | { kind: 'invalid' } | { kind: 'principal'; principal: TokenPrincipal };

/**
 * A stored, unended token of a still-allowlisted owner, made since their current entry, as a principal; null otherwise,
 * and for a reviewer's token (Git Issue #61: one made while they were staff).
 * Every bearer path goes through here (REST strategy, MCP resolver, connector verifier), so an ended token fails all.
 */
const principalOf = async (
  token: McpTokenRecord | undefined,
  findAllowlisted: TokenPrincipalDeps['findAllowlisted'],
  now: () => Date = () => new Date(),
): Promise<TokenPrincipal | null> => {
  if (token && tokenEnd(token).getTime() <= now().getTime()) return null;
  const owner = token && (await findAllowlisted(token.ownerEmail));
  // A token older than its owner's current entry was made before a removal and does not come back with a re-add.
  if (!token || !owner || token.createdAt.getTime() < owner.createdAt.getTime()) return null;
  if (isReviewer(owner.role)) return null;
  return {
    tokenId: token.id,
    permission: token.permission,
    user: { id: owner.id, email: owner.email, role: lowerRole(owner.role, TOKEN_ROLE[token.permission]), credential: 'bearer', tokenId: token.id },
    ownerRole: owner.role,
  };
};

/**
 * The one place a bearer header becomes a token, its permission and its owner, re-checked on every request.
 * `none` = no Authorization header; `invalid` = a header that names no usable token.
 */
export function resolveTokenPrincipal({ repository, findAllowlisted, delegated, now }: TokenPrincipalDeps) {
  const findToken = async (raw: string): Promise<McpTokenRecord | undefined> => {
    if (delegated && raw.startsWith(delegated.prefix)) {
      const id = await delegated.tokenIdOf(raw);
      return id === undefined ? undefined : repository.findById(id);
    }
    return raw.startsWith(MCP_TOKEN_PREFIX) ? repository.findByHash(hashToken(raw)) : undefined;
  };
  return async (headers: RequestHeaders): Promise<TokenPrincipalOutcome> => {
    const header = headers.get('authorization');
    if (!header) return { kind: 'none' };
    const raw = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1];
    const principal = raw === undefined ? null : await principalOf(await findToken(raw), findAllowlisted, now);
    return principal ? { kind: 'principal', principal } : { kind: 'invalid' };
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

export interface TokenVerifier {
  /** A raw `crmcp_` token (as pasted by a member) → its id, or null when it is not a usable token. */
  verifyRaw: (raw: string) => Promise<{ tokenId: string } | null>;
  /** Whether the token still exists, has not ended, and its owner is still on the allowlist. */
  isActive: (tokenId: string) => Promise<boolean>;
}

/** For features that bind their own credentials to an MCP token (spec 025), without reading its internals. */
export function createTokenVerifier({ repository, findAllowlisted, now }: Omit<TokenPrincipalDeps, 'delegated'>): TokenVerifier {
  return {
    verifyRaw: async (raw) => {
      if (!raw.startsWith(MCP_TOKEN_PREFIX)) return null;
      const principal = await principalOf(await repository.findByHash(hashToken(raw)), findAllowlisted, now);
      return principal ? { tokenId: principal.tokenId } : null;
    },
    isActive: async (tokenId) => (await principalOf(await repository.findById(tokenId), findAllowlisted, now)) !== null,
  };
}
