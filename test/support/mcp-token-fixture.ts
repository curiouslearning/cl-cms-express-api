import { randomUUID } from 'node:crypto';
import type { TokenPermission } from '@/features/mcp';
import { hashToken, MCP_TOKEN_PREFIX } from '@/features/mcp-tokens';
import { MOCK_USERS } from '@/features/users';
import type { TestContext } from './test-app';

/** Gherkin owner wording to a mock user: an admin, a user (an editor) or a contributor. */
export const TOKEN_OWNERS = { admin: MOCK_USERS.admin, user: MOCK_USERS.editor, contributor: MOCK_USERS.contributor } as const;
export type TokenOwner = keyof typeof TOKEN_OWNERS;

let serial = 0;

/** Stores a real token for `owner` through `repos.mcpTokens`; returns the raw token and its owner's email. */
export async function mintToken(
  ctx: Pick<TestContext, 'repositories'>,
  permission: TokenPermission,
  owner: TokenOwner,
): Promise<{ raw: string; ownerEmail: string }> {
  serial += 1;
  const raw = `${MCP_TOKEN_PREFIX}${String(serial).padStart(48, 'b')}`;
  const ownerEmail = TOKEN_OWNERS[owner];
  await ctx.repositories.mcpTokens.insert({
    id: randomUUID(),
    ownerEmail,
    name: `mcp test token ${String(serial)}`,
    permission,
    tokenHash: hashToken(raw),
    last4: raw.slice(-4),
    createdAt: new Date('2026-10-01T00:00:00.000Z'),
  });
  return { raw, ownerEmail };
}
