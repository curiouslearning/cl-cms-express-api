import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ADMIN_ROLES, hasRole, isReviewer, type CurrentUser } from '@/shared/auth/auth';
import { ForbiddenError, NotFoundError } from '@/shared/http/errors';
import type { McpTokenRecord, McpTokensRepository } from './mcp-tokens.repository';
import { MCP_TOKEN_PREFIX, TOKEN_LIFETIME_MS, type CreatedMcpToken, type McpToken } from './mcp-tokens.types';
import type { CreateMcpTokenInput } from './mcp-tokens.validation';

export interface McpTokensService {
  list: (user: CurrentUser, scope: 'mine' | 'all') => Promise<McpToken[]>;
  create: (user: CurrentUser, input: CreateMcpTokenInput) => Promise<CreatedMcpToken>;
  remove: (user: CurrentUser, id: string) => Promise<void>;
}

export interface McpTokensServiceDeps {
  repository: McpTokensRepository;
  now?: () => Date;
  generateId?: () => string;
  /** Random part of the raw token. */
  generateSecret?: () => string;
}

export const hashToken = (raw: string): string => createHash('sha256').update(raw).digest('hex');

/** When a token ends: its stored end, or 90 days after creation for a row the previous image wrote (no end). */
export const tokenEnd = (row: McpTokenRecord): Date => row.expiresAt ?? new Date(row.createdAt.getTime() + TOKEN_LIFETIME_MS);

const toToken = (row: McpTokenRecord): McpToken => ({
  id: row.id,
  ownerEmail: row.ownerEmail,
  name: row.name,
  permission: row.permission,
  last4: row.last4,
  createdAt: row.createdAt.toISOString(),
  expiresAt: tokenEnd(row).toISOString(),
});

export function createMcpTokensService({
  repository,
  now = () => new Date(),
  generateId = randomUUID,
  generateSecret = () => randomBytes(24).toString('hex'),
}: McpTokensServiceDeps): McpTokensService {
  return {
    list: async (user, scope) => {
      if (scope === 'all' && !hasRole(user, ADMIN_ROLES)) throw new ForbiddenError('Only admins can list every token');
      return (await repository.findAll(scope === 'all' ? undefined : user.email)).map(toToken);
    },

    create: async (user, input) => {
      if (isReviewer(user.role)) throw new ForbiddenError('Reviewers cannot create tokens');
      if (input.permission === 'edit' && user.role === 'contributor') {
        throw new ForbiddenError('Contributors can only create "upload" tokens');
      }
      const token = MCP_TOKEN_PREFIX + generateSecret();
      // One clock read, so the token always ends exactly 90 days after it was created.
      const createdAt = now();
      const row = await repository.insert({
        id: generateId(),
        ownerEmail: user.email,
        name: input.name,
        permission: input.permission,
        tokenHash: hashToken(token),
        last4: token.slice(-4),
        createdAt,
        expiresAt: new Date(createdAt.getTime() + TOKEN_LIFETIME_MS),
      });
      return { ...toToken(row), token };
    },

    remove: async (user, id) => {
      const row = await repository.findById(id);
      // Someone else's token looks like a missing one unless the caller is an admin.
      if (!row || (row.ownerEmail !== user.email && !hasRole(user, ADMIN_ROLES))) {
        throw new NotFoundError(`Token ${id} not found`);
      }
      await repository.deleteById(id);
    },
  };
}
