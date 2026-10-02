import { lowerRole, type AuthStrategy, type Role } from '@/shared/auth/auth';
import type { McpTokensRepository } from './mcp-tokens.repository';
import { hashToken } from './mcp-tokens.service';
import { MCP_TOKEN_PREFIX, type TokenPermission } from './mcp-tokens.types';

/** An `edit` token acts as an editor (`user`), an `upload` token as a contributor. */
const TOKEN_ROLE: Record<TokenPermission, Role> = { edit: 'user', upload: 'contributor' };

export interface BearerStrategyDeps {
  repository: Pick<McpTokensRepository, 'findByHash'>;
  /** Supplied by the users feature: the owner's current allowlist entry. */
  findAllowlisted: (email: string) => Promise<{ email: string; role: Role } | undefined>;
}

/**
 * `Authorization: Bearer crmcp_…` → token → owner, re-checked on every request. The role is
 * capped by both the token's permission and the owner's current role.
 */
export function createBearerStrategy({ repository, findAllowlisted }: BearerStrategyDeps): AuthStrategy {
  return async (headers) => {
    const header = headers.get('authorization');
    if (!header) return { kind: 'skip' };
    const raw = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1];
    if (!raw?.startsWith(MCP_TOKEN_PREFIX)) return { kind: 'deny' };
    const token = await repository.findByHash(hashToken(raw));
    const owner = token && (await findAllowlisted(token.ownerEmail));
    if (!token || !owner) return { kind: 'deny' };
    return {
      kind: 'user',
      user: { email: owner.email, role: lowerRole(owner.role, TOKEN_ROLE[token.permission]), credential: 'bearer' },
    };
  };
}
