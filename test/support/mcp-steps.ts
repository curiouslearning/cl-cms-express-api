import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { type ListedTool, type TokenPermission, type ToolContext, type ToolResult } from '@/features/mcp';
import { mintToken, registerProbeTool, type TokenOwner } from './mcp-token-fixture';
import request from 'supertest';
import { MOCK_USER_HEADER, MOCK_USERS } from '@/features/users';
import { as, createTestContext, featurePath, type TestContext } from './test-app';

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
  let rest: { status: number; body: unknown } | undefined;
  const remembered = new Map<string, string>();
  /** `{{name}}` in a JSON text becomes a remembered value (an id from a REST call or an earlier tool result). */
  const fill = (text: string): string => text.replace(/\{\{([^}]+)\}\}/g, (_m, name: string) => remembered.get(name) ?? `{{${name}}}`);

  /** Calls into the phonics repository since counting started (the repository object is wrapped once per context). */
  let phonicsCalls = 0;
  const callCounts = new Map<string, number>();

  beforeEach(async () => {
    ctx = createTestContext();
    await ctx.ready;
    phonicsCalls = 0;
    callCounts.clear();
    const repo = ctx.repositories.phonics as unknown as Record<string, unknown>;
    for (const name of Object.keys(repo)) {
      const original = repo[name];
      if (typeof original !== 'function') continue;
      repo[name] = (...args: unknown[]): unknown => {
        phonicsCalls += 1;
        return (original as (...a: unknown[]) => unknown).apply(repo, args);
      };
    }
    headers = null;
    tool = null;
    result = undefined;
    listed = undefined;
    rest = undefined;
    remembered.clear();
  });

  afterEach(() => {
    ctx.dispose();
  });

  const authenticate = async (): Promise<ToolContext | null> => {
    tool = headers === null ? null : await ctx.mcp.authenticate({ get: (n) => (n.toLowerCase() === 'authorization' ? headers ?? undefined : undefined) }, { publicBase: 'https://api.example.org' });
    return tool;
  };

  given(/^an? "(upload|edit)" token owned by an? "(admin|user|contributor)"$/, async (permission: TokenPermission, owner: TokenOwner) => {
    const minted = await mintToken(ctx, permission, owner);
    ownerEmail = minted.ownerEmail;
    headers = `Bearer ${minted.raw}`;
  });

  given(/^the token's owner is removed$/, async () => {
    await ctx.repositories.users.deleteByEmail(ownerEmail);
  });

  given(/^a probe tool "(.*)" that requires "(read|upload|edit)" and echoes its input$/, (name: string, requires: 'read' | 'upload' | 'edit') => {
    registerProbeTool(ctx, name, requires);
  });

  when(/^I list the tools$/, async () => {
    const c = await authenticate();
    listed = c ? ctx.mcp.listTools(c) : undefined;
  });

  when(/^I call the tool "(.*)" with (.*)$/, async (name: string, json: string) => {
    const c = await authenticate();
    result = c ? await ctx.mcp.callTool(c, name, JSON.parse(fill(json))) : undefined;
  });

  // Data set up (or compared against) through the REST API, as an admin: the tools must agree with it.
  given(/^an admin sends (POST|PATCH) "(.*)" with (.*)$/, async (method: string, url: string, json: string) => {
    const agent = as(ctx.app, 'admin');
    const call = (method === 'POST' ? agent.post : agent.patch)(fill(url));
    const response = await call.send(JSON.parse(fill(json)) as object);
    rest = { status: response.status, body: response.body as unknown };
    expect(response.status).toBeLessThan(300);
  });

  given(/^an admin uploads an MPEG audio file to "(.*)"$/, async (url: string) => {
    const bytes = Buffer.from([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, 0, 0, ...Array.from({ length: 52 }, (_, i) => i)]);
    const response = await request(ctx.app).put(fill(url)).set(MOCK_USER_HEADER, MOCK_USERS.admin).attach('file', bytes, { filename: 'a.mp3', contentType: 'audio/mpeg' });
    expect(response.status).toBeLessThan(300);
  });

  given(/^I remember the REST response field "(.*)" as "(.*)"$/, (dotted: string, name: string) => {
    remembered.set(name, String(pick(rest?.body, dotted)));
  });

  given(/^I remember the result field "(.*)" as "(.*)"$/, (dotted: string, name: string) => {
    remembered.set(name, String(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted)));
  });

  then(/^the result equals the REST response of GET "(.*)"$/, async (url: string) => {
    const response = await as(ctx.app, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    expect((result as { structuredContent?: unknown } | undefined)?.structuredContent).toEqual(response.body);
  });

  then(/^the result "(.*)" matches the REST response of GET "(.*)"$/, async (dotted: string, url: string) => {
    const response = await as(ctx.app, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    expect(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted)).toEqual(response.body);
  });

  then(/^the result "(.*)" is an? (string|number|boolean|null)$/, (dotted: string, kind: string) => {
    const value = pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted);
    expect(value === null ? 'null' : typeof value).toBe(kind);
  });

  then(/^the result "(.*)" starts with "(.*)"$/, (dotted: string, prefix: string) => {
    const value = pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted);
    expect(String(value).startsWith(fill(prefix))).toBe(true);
  });

  then(/^the error details should include "(.*)"$/, (text: string) => {
    expect(JSON.stringify((result as { details?: unknown } | undefined)?.details)).toContain(fill(text));
  });

  then(/^the error message should include "(.*)"$/, (text: string) => {
    expect((result as { message?: string } | undefined)?.message).toContain(fill(text));
  });

  then('the token should authenticate to nothing', async () => {
    expect(await authenticate()).toBeNull();
  });

  then(/^the listed tool names should be "(.*)"$/, (names: string) => {
    expect((listed ?? []).map((t) => t.name).filter((n) => n.startsWith('probe_')).sort().join(',')).toBe(names);
  });

  then(/^the listed tools should include "(.*)"$/, (names: string) => {
    expect((listed ?? []).map((t) => t.name)).toEqual(expect.arrayContaining(names.split(',')));
  });

  then(/^the listed tools should not include "(.*)"$/, (names: string) => {
    expect((listed ?? []).map((t) => t.name)).not.toEqual(expect.arrayContaining(names.split(',')));
  });

  when('I start counting the phonics repository calls', () => {
    phonicsCalls = 0;
  });
  then(/^I remember the phonics repository call count as "(.*)"$/, (name: string) => {
    callCounts.set(name, phonicsCalls);
  });
  then(/^the phonics repository call counts "(.*)" and "(.*)" should be equal$/, (a: string, b: string) => {
    expect(callCounts.get(a)).toBeGreaterThan(0);
    expect(callCounts.get(a)).toBe(callCounts.get(b));
  });

  then(/^the listed tool "(.*)" should be annotated destructive$/, (name: string) => {
    expect((listed ?? []).find((t) => t.name === name)?.annotations.destructiveHint).toBe(true);
  });

  then(/^the listed tool "(.*)" should not be annotated read-only$/, (name: string) => {
    const found = (listed ?? []).find((t) => t.name === name);
    expect(found).toBeDefined();
    expect(found?.annotations.readOnlyHint).toBe(false);
  });

  then(/^the app should have logged (\d+) "(.*)" lines? touching "(.*)"$/, (count: string, message: string, id: string) => {
    const lines = ctx.logs.map((l) => JSON.parse(l) as { msg?: string; assetIds?: string[] }).filter((l) => l.msg === message && (l.assetIds ?? []).includes(fill(id)));
    expect(lines).toHaveLength(Number(count));
  });

  then(/^no log line should contain "(.*)"$/, (text: string) => {
    expect(ctx.logs.filter((l) => l.includes(text))).toEqual([]);
  });

  then(/^the listed tool "(.*)" should be annotated read-only$/, (name: string) => {
    expect((listed ?? []).find((t) => t.name === name)?.annotations.readOnlyHint).toBe(true);
  });

  then(/^the result is an error "(.*)"$/, (code: string) => {
    expect(result).toMatchObject({ isError: true, code });
  });

  then('the result is not an error', () => {
    expect(result).toBeDefined();
    expect(result?.isError).not.toBe(true);
  });

  then(/^the result "(.*)" equals (.*)$/, (dotted: string, json: string) => {
    expect(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted)).toEqual(JSON.parse(fill(json)));
  });

  then(/^the result "(.*)" has (\d+) items?$/, (dotted: string, count: string) => {
    const value = pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted);
    expect(Array.isArray(value) ? value.length : -1).toBe(Number(count));
  });
};

export function bindMcpFeature(dir: string, file: string): void {
  autoBindSteps([loadFeature(featurePath(dir, file))], [mcpSteps]);
}
