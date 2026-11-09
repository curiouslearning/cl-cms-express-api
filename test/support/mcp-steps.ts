import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { z } from 'zod';
import { defineTool, type ListedTool, type TokenPermission, type ToolContext, type ToolResult } from '@/features/mcp';
import { hashToken, MCP_TOKEN_PREFIX } from '@/features/mcp-tokens';
import { MOCK_USERS } from '@/features/users';
import { createTestContext, featurePath, type TestContext } from './test-app';

const OWNERS = { admin: MOCK_USERS.admin, user: MOCK_USERS.editor, contributor: MOCK_USERS.contributor } as const;
type Owner = keyof typeof OWNERS;

/** Reads `a.b.0.c` out of a JSON value. */
const pick = (value: unknown, dotted: string): unknown =>
  dotted === '' ? value : dotted.split('.').reduce<unknown>((v, key) => (v as Record<string, unknown> | undefined)?.[key], value);

/**
 * Steps for scenarios that call MCP tools straight through the registry of a fully wired app (mock or Postgres),
 * with real tokens minted through `repos.mcpTokens`. Tools are registered in the scenario (probe tools), never in
 * production code.
 */
export const mcpSteps: StepDefinitions = ({ given, when, then }) => {
  let ctx: TestContext;
  let headers: string | null;
  let tool: ToolContext | null;
  let ownerEmail: string;
  let result: ToolResult | undefined;
  let listed: ListedTool[] | undefined;
  let serial = 0;

  beforeEach(async () => {
    ctx = createTestContext();
    await ctx.ready;
    headers = null;
    tool = null;
    result = undefined;
    listed = undefined;
  });

  afterEach(() => {
    ctx.dispose();
  });

  const authenticate = async (): Promise<ToolContext | null> => {
    tool = headers === null ? null : await ctx.mcp.authenticate({ get: (n) => (n.toLowerCase() === 'authorization' ? headers ?? undefined : undefined) }, { publicBase: 'https://api.example.org' });
    return tool;
  };

  given(/^an? "(upload|edit)" token owned by an? "(admin|user|contributor)"$/, async (permission: TokenPermission, owner: Owner) => {
    serial += 1;
    const raw = `${MCP_TOKEN_PREFIX}${String(serial).padStart(48, 'b')}`;
    ownerEmail = OWNERS[owner];
    await ctx.repositories.mcpTokens.insert({
      id: randomUUID(),
      ownerEmail,
      name: `mcp test token ${String(serial)}`,
      permission,
      tokenHash: hashToken(raw),
      last4: raw.slice(-4),
      createdAt: new Date('2026-10-01T00:00:00.000Z'),
    });
    headers = `Bearer ${raw}`;
  });

  given(/^the token's owner is removed$/, async () => {
    await ctx.repositories.users.deleteByEmail(ownerEmail);
  });

  given(/^a probe tool "(.*)" that requires "(read|upload|edit)" and echoes its input$/, (name: string, requires: 'read' | 'upload' | 'edit') => {
    ctx.mcp.register({
      tools: [
        defineTool<{ text?: string | undefined }, { echoed: unknown; owner: string }>({
          name,
          title: name,
          description: `Probe tool ${name}`,
          inputSchema: z.object({ text: z.string().optional() }).strict(),
          outputSchema: z.object({ echoed: z.unknown(), owner: z.string() }),
          annotations:
            requires === 'read'
              ? { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
              : { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
          requires,
          handler: (c, input) => Promise.resolve({ echoed: input, owner: c.ownerKey }),
        }),
      ],
    });
  });

  when(/^I list the tools$/, async () => {
    const c = await authenticate();
    listed = c ? ctx.mcp.listTools(c) : undefined;
  });

  when(/^I call the tool "(.*)" with (.*)$/, async (name: string, json: string) => {
    const c = await authenticate();
    result = c ? await ctx.mcp.callTool(c, name, JSON.parse(json)) : undefined;
  });

  then('the token should authenticate to nothing', async () => {
    expect(await authenticate()).toBeNull();
  });

  then(/^the listed tool names should be "(.*)"$/, (names: string) => {
    expect((listed ?? []).map((t) => t.name).sort().join(',')).toBe(names);
  });

  then(/^the result is an error "(.*)"$/, (code: string) => {
    expect(result).toMatchObject({ isError: true, code });
  });

  then('the result is not an error', () => {
    expect(result).toBeDefined();
    expect(result?.isError).not.toBe(true);
  });

  then(/^the result "(.*)" equals (.*)$/, (dotted: string, json: string) => {
    expect(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted)).toEqual(JSON.parse(json));
  });

  then(/^the result "(.*)" has (\d+) items?$/, (dotted: string, count: string) => {
    const value = pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted);
    expect(Array.isArray(value) ? value.length : -1).toBe(Number(count));
  });
};

export function bindMcpFeature(dir: string, file: string): void {
  autoBindSteps([loadFeature(featurePath(dir, file))], [mcpSteps]);
}
