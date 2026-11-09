import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { Router } from 'express';
import request, { type Response } from 'supertest';
import type { Mount } from '@/app';
import { mcpContextOf, type TokenPermission } from '@/features/mcp';
import { MOCK_USERS } from '@/features/users';
import { mintToken, registerProbeTool, type TokenOwner } from './mcp-token-fixture';
import { createTestContext, featurePath, type TestContext, type TestContextOptions } from './test-app';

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
  let response: Response | undefined;

  const rebuild = async (extra: TestContextOptions): Promise<void> => {
    ctx.dispose();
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
    response = undefined;
  });

  afterEach(() => {
    ctx.dispose();
  });

  const last = (): Response => {
    if (!response) throw new Error('No request has been sent yet');
    return response;
  };

  const send = async (method: 'get' | 'post' | 'delete', url: string, body?: string): Promise<void> => {
    let req = request(ctx.app)[method](url);
    if (authorization !== null) req = req.set('Authorization', authorization);
    if (cookie !== null) req = req.set('Cookie', cookie);
    if (accept !== null) req = req.set('Accept', accept);
    if (body !== undefined) req = req.set('Content-Type', 'application/json').send(body);
    response = await req;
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
    await ctx.repositories.users.deleteByEmail(ownerEmail);
  });

  given(/^the Authorization header is "(.*)"$/, (value: string) => {
    authorization = value;
  });

  given(/^I hold only a session cookie of an? "(admin|user|contributor)"$/, async (owner: TokenOwner) => {
    const signedIn = await request(ctx.app).post('/api/session').send({ email: MOCK_USERS[owner === 'user' ? 'editor' : owner] });
    const set = signedIn.headers['set-cookie'] as string[] | string | undefined;
    cookie = (Array.isArray(set) ? set[0] : set)?.split(';')[0] ?? null;
    expect(cookie).not.toBeNull();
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

  then(/^the response header "(.*)" is "(.*)"$/, (name: string, value: string) => {
    expect(last().headers[name.toLowerCase()]).toBe(value.replace(/\\"/g, '"'));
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
