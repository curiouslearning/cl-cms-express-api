import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { defineTool, type Requires, type TokenPermission } from '@/features/mcp';
import { hashToken, MCP_TOKEN_PREFIX } from '@/features/mcp-tokens';
import { MOCK_USERS } from '@/features/users';
import type { TestContext } from './test-app';

/** Gherkin owner wording to a mock user: an admin, a user (an editor) or a contributor. */
export const TOKEN_OWNERS = { admin: MOCK_USERS.admin, user: MOCK_USERS.editor, contributor: MOCK_USERS.contributor } as const;
export type TokenOwner = keyof typeof TOKEN_OWNERS;

/** The end of the tokens scenarios mint: far ahead of the real clock (spec 070). */
export const TEST_TOKEN_END = new Date('2100-01-01T00:00:00.000Z');

let serial = 0;

/** Stores a real token for `owner` through `repos.mcpTokens`; returns the raw token and its owner's email. */
export async function mintToken(
  ctx: Pick<TestContext, 'repositories'>,
  permission: TokenPermission,
  owner: TokenOwner,
  options: { upperCaseEmail?: boolean } = {},
): Promise<{ raw: string; ownerEmail: string; id: string }> {
  serial += 1;
  const raw = `${MCP_TOKEN_PREFIX}${String(serial).padStart(48, 'b')}`;
  const ownerEmail = options.upperCaseEmail === true ? TOKEN_OWNERS[owner].toUpperCase() : TOKEN_OWNERS[owner];
  const id = randomUUID();
  await ctx.repositories.mcpTokens.insert({
    id,
    ownerEmail,
    name: `mcp test token ${String(serial)}`,
    permission,
    tokenHash: hashToken(raw),
    last4: raw.slice(-4),
    createdAt: new Date('2026-10-01T00:00:00.000Z'),
    // Far ahead, so scenarios on the real clock never see it end (spec 070).
    expiresAt: TEST_TOKEN_END,
  });
  return { raw, ownerEmail, id };
}

/** Registers a probe tool `name` that echoes its input and the owner's key; annotations fit `requires`. */
export function registerProbeTool(ctx: Pick<TestContext, 'mcp'>, name: string, requires: Requires): void {
  ctx.mcp.register({
    tools: [
      defineTool<{ text?: string | undefined }, { echoed: unknown; owner: string; base: string }>({
        name,
        title: name,
        description: `Probe tool ${name}`,
        inputSchema: z.object({ text: z.string().optional() }).strict(),
        outputSchema: z.object({ echoed: z.unknown(), owner: z.string(), base: z.string() }),
        annotations:
          requires === 'read'
            ? { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
            : { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        requires,
        handler: (c, input) => Promise.resolve({ echoed: input, owner: c.ownerKey, base: c.publicBase }),
      }),
    ],
  });
}
