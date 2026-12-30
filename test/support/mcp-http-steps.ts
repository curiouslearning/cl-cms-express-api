import { gzipSync } from 'node:zlib';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { Router } from 'express';
import type { Response } from 'supertest';
import type { Mount } from '@/app';
import { mcpContextOf, type TokenPermission } from '@/features/mcp';
import { MOCK_USERS } from '@/features/users';
import { mintToken, registerProbeTool, type TokenOwner } from './mcp-token-fixture';
import { createTestContext, featurePath, type TestContext, type TestContextOptions } from './test-app';
import { request } from './test-server';
import { giveRole, removeUser } from './user-changes';

const pick = (value: unknown, dotted: string): unknown =>
  dotted === '' ? value : dotted.split('.').reduce<unknown>((v, key) => (v as Record<string, unknown> | undefined)?.[key], value);

/** A router that answers with what the token guard left in `res.locals` (for scenarios on the guard itself). */
export const probeRouter = (): Router =>
  Router().all('/', (_req, res) => {
    const ctx = mcpContextOf(res);
    res.json({ owner: ctx?.ownerKey ?? null, tokenId: ctx?.tokenId ?? null, permission: ctx?.permission ?? null, publicBase: ctx?.publicBase ?? null });
  });

/**
 * HTTP steps for scenarios on the `token` guard and the MCP endpoint: real tokens, raw requests, status, header and
 * body assertions. Options that shape the app (probe mounts, limits) are applied by a Given, which rebuilds the app,
 * so those Givens come first in a scenario.
 */
export const mcpHttpSteps: StepDefinitions = ({ given, when, then }) => {
  let ctx: TestContext;
  let options: TestContextOptions;
  let authorization: string | null;
  let ownerEmail: string | undefined;
  let cookie: string | null;
  let accept: string | null;
  let clock: number;
  let statuses: number[];
  let response: Response | undefined;

  const rebuild = async (extra: TestContextOptions): Promise<void> => {
    await ctx.dispose();
    options = { ...options, ...extra };
    ctx = createTestContext(options);
    await ctx.ready;
  };

  beforeEach(async () => {
    options = {};
    ctx = createTestContext();
    await ctx.ready;
    authorization = null;
    ownerEmail = undefined;
    cookie = null;
    accept = 'application/json, text/event-stream';
    clock = 1_000_000;
    statuses = [];
    response = undefined;
  });

  afterEach(async () => {
    await ctx.dispose();
  });

  const last = (): Response => {
    if (!response) throw new Error('No request has been sent yet');
    return response;
  };

  const send = async (method: 'get' | 'post' | 'delete', url: string, body?: string): Promise<void> => {
    let req = request(ctx.server)[method](url);
    if (authorization !== null) req = req.set('Authorization', authorization);
    if (cookie !== null) req = req.set('Cookie', cookie);
    if (accept !== null) req = req.set('Accept', accept);
    if (body !== undefined) req = req.set('Content-Type', 'application/json').send(body);
    response = await req;
    statuses.push(response.status);
  };

  given(/^a probe router mounted at "(.*)" with access "token" and a body limit of "(.*)"$/, async (path: string, limit: string) => {
    const mount: Mount = { path, access: 'token', router: probeRouter(), jsonLimit: limit };
    await rebuild({ extraMounts: [mount] });
  });

  given(/^an? "(upload|edit)" token owned by an? "(admin|user|contributor)"$/, async (permission: TokenPermission, owner: TokenOwner) => {
    const minted = await mintToken(ctx, permission, owner);
    authorization = `Bearer ${minted.raw}`;
    ownerEmail = minted.ownerEmail;
  });

  given(/^the token's owner is removed$/, async () => {
    if (ownerEmail === undefined) throw new Error('No token has been minted yet');
    await removeUser(ctx.repositories.users, ownerEmail);
  });

  given(/^the Authorization header is "(.*)"$/, (value: string) => {
    authorization = value;
  });

  given(/^I hold only a session cookie of an? "(admin|user|contributor)"$/, async (owner: TokenOwner) => {
    const signedIn = await request(ctx.server).post('/api/session').send({ email: MOCK_USERS[owner === 'user' ? 'editor' : owner] });
    const set = signedIn.headers['set-cookie'] as string[] | string | undefined;
    cookie = (Array.isArray(set) ? set[0] : set)?.split(';')[0] ?? null;
    expect(cookie).not.toBeNull();
  });

  given(/^the MCP limits are (\d+) requests and (\d+) writes per minute$/, async (requests: string, writes: string) => {
    await rebuild({ mcp: { enabled: true, rateMax: Number(requests), writeRateMax: Number(writes), now: () => clock } });
  });

  given(/^the general \/api limit is (\d+) requests per minute$/, async (max: string) => {
    await rebuild({ rateLimits: { enabled: true, max: Number(max), authMax: 10, oauthMax: 60, now: () => clock } });
  });

  given(/^the clock advances (\d+) seconds$/, (seconds: string) => {
    clock += Number(seconds) * 1000;
  });

  given(/^an? "(upload|edit)" token owned by an? "(admin|user|contributor)" with the email in upper case$/, async (permission: TokenPermission, owner: TokenOwner) => {
    const minted = await mintToken(ctx, permission, owner, { upperCaseEmail: true });
    authorization = `Bearer ${minted.raw}`;
    ownerEmail = minted.ownerEmail;
  });

  given(/^PUBLIC_API_BASE is "(.*)"$/, async (base: string) => {
    await rebuild({ publicApiBase: base });
  });

  given(/^the token's owner is demoted to "(admin|user|contributor)"$/, async (role: 'admin' | 'user' | 'contributor') => {
    if (ownerEmail === undefined) throw new Error('No token has been minted yet');
    await giveRole(ctx.repositories.users, ownerEmail, role);
  });

  given('the MCP endpoint is turned off', async () => {
    await rebuild({ mcp: { enabled: false, rateMax: 120, writeRateMax: 30 } });
  });

  given(/^a probe tool "(.*)" that requires "(read|upload|edit)" and echoes its input$/, (name: string, requires: 'read' | 'upload' | 'edit') => {
    registerProbeTool(ctx, name, requires);
  });

  given(/^the Accept header is "(.*)"$/, (value: string) => {
    accept = value;
  });

  given('there is no Accept header', () => {
    accept = null;
  });

  when(/^I POST the JSON-RPC (\{.*\}) to "(.*)"$/, async (json: string, url: string) => {
    await send('post', url, json);
  });

  when(/^I POST the JSON-RPC (\{.*\}) to "(.*)" (\d+) times$/, async (json: string, url: string, times: string) => {
    for (let i = 0; i < Number(times); i += 1) await send('post', url, json);
  });

  when(/^I POST the raw body "(.*)" to "(.*)"$/, async (body: string, url: string) => {
    await send('post', url, body);
  });

  when(/^I POST a gzip-encoded JSON-RPC (\{.*\}) to "(.*)"$/, async (json: string, url: string) => {
    let req = request(ctx.server).post(url).set('Content-Type', 'application/json').set('Content-Encoding', 'gzip');
    if (authorization !== null) req = req.set('Authorization', authorization);
    if (accept !== null) req = req.set('Accept', accept);
    response = await req.send(gzipSync(Buffer.from(json)));
    statuses.push(response.status);
  });

  when(/^I POST the JSON array (\[.*\]) to "(.*)"$/, async (json: string, url: string) => {
    await send('post', url, json);
  });

  when(/^I (GET|POST|DELETE) "(.*)"$/, async (method: string, url: string) => {
    await send(method.toLowerCase() as 'get' | 'post' | 'delete', url, method === 'POST' ? '{}' : undefined);
  });

  when(/^I POST "(.*)" a JSON body of (\d+) MB$/, async (url: string, mb: string) => {
    await send('post', url, JSON.stringify({ pad: 'x'.repeat(Number(mb) * 1024 * 1024) }));
  });

  then(/^the response status is (\d+)$/, (status: string) => {
    expect(last().status).toBe(Number(status));
  });

  then(/^the response error code is "(.*)"$/, (code: string) => {
    expect((last().body as { error?: { code?: string } }).error?.code).toBe(code);
  });

  then(/^the response error message is "(.*)"$/, (message: string) => {
    expect((last().body as { error?: { message?: string } }).error?.message).toBe(message);
  });

  then(/^the response header "(.*)" is "(.*)"$/, (name: string, value: string) => {
    expect(last().headers[name.toLowerCase()]).toBe(value.replace(/\\"/g, '"'));
  });

  /** Over every registered tool (spec 021, T027): each is called twice in a fresh window with one write allowed per window. */
  then('every registered tool is charged to the write bucket exactly when it is not a read tool', async () => {
    const wrong: string[] = [];
    for (const tool of ctx.mcp.tools()) {
      clock += 120_000;
      const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool.name, arguments: {} } });
      const before = statuses.length;
      await send('post', '/api/mcp', body);
      await send('post', '/api/mcp', body);
      const [first, second] = statuses.slice(before);
      if (first !== 200 || (second === 429) !== (tool.requires !== 'read')) wrong.push(`${tool.name} (${tool.requires}): ${String(first)},${String(second)}`);
    }
    expect(wrong).toEqual([]);
  });

  then(/^the statuses of those requests are "(.*)"$/, (list: string) => {
    expect(statuses.slice(-list.split(',').length).join(',')).toBe(list);
  });

  then(/^the response header "(.*)" matches "(.*)"$/, (name: string, pattern: string) => {
    expect(String(last().headers[name.toLowerCase()])).toMatch(new RegExp(pattern));
  });

  then(/^the app should have logged (\d+) "(.*)" lines?$/, (count: string, message: string) => {
    expect(ctx.logs.map((l) => JSON.parse(l) as { msg?: string }).filter((l) => l.msg === message)).toHaveLength(Number(count));
  });

  then(/^the app should have logged a "(.*)" line naming the token's id$/, async (message: string) => {
    const tokens = await ctx.repositories.mcpTokens.findAll();
    const ids = tokens.map((t) => t.id);
    const line = ctx.logs.map((l) => JSON.parse(l) as { msg?: string; tokenId?: string }).find((l) => l.msg === message);
    expect(line).toBeDefined();
    expect(ids).toContain(line?.tokenId);
  });

  then(/^the response body "(.*)" has (\d+) items?$/, (dotted: string, count: string) => {
    const value = pick(last().body, dotted);
    expect(Array.isArray(value) ? value.length : -1).toBe(Number(count));
  });

  /** The probe tools of the listing (the feature tools registered by the real app are not part of these scenarios). */
  const probeNames = (): string[] => {
    const tools = pick(last().body, 'result.tools');
    return (Array.isArray(tools) ? (tools as { name: string }[]) : []).map((t) => t.name).filter((n) => n.startsWith('probe_'));
  };
  then(/^the listing has (\d+) probe tools?$/, (count: string) => {
    expect(probeNames()).toHaveLength(Number(count));
  });
  then(/^the listed probe tools are "(.*)"$/, (names: string) => {
    expect(probeNames().sort().join(',')).toBe(names);
  });

  then('the tool call succeeded', () => {
    expect(last().status).toBe(200);
    const body = last().body as { result?: { isError?: boolean }; error?: unknown };
    expect(body.error).toBeUndefined();
    expect(body.result?.isError).not.toBe(true);
  });

  then(/^the tool error code is "(.*)"$/, (code: string) => {
    const result = (last().body as { result?: { isError?: boolean; content?: { text: string }[] } }).result;
    expect(result?.isError).toBe(true);
    expect((JSON.parse(result?.content?.[0]?.text ?? '{}') as { code?: string }).code).toBe(code);
  });

  then(/^the response body "(.*)" matches "(.*)"$/, (dotted: string, pattern: string) => {
    expect(String(pick(last().body, dotted))).toMatch(new RegExp(pattern));
  });

  then(/^the response should have no header "(.*)"$/, (name: string) => {
    expect(last().headers[name.toLowerCase()]).toBeUndefined();
  });

  then(/^the response body "(.*)" equals (.*)$/, (dotted: string, json: string) => {
    expect(pick(last().body, dotted)).toEqual(JSON.parse(json));
  });
};

export function bindMcpHttpFeature(dir: string, file: string): void {
  autoBindSteps([loadFeature(featurePath(dir, file))], [mcpHttpSteps]);
}
