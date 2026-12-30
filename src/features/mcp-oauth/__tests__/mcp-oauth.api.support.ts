import type { StepDefinitions } from 'jest-cucumber';
import type { Response, Test } from 'supertest';
import type { TokenPermission } from '@/features/mcp';
import { mintToken, type TokenOwner } from '@test/support/mcp-token-fixture';
import { createTestContext, type TestContext, type TestContextOptions } from '@test/support/test-app';
import { request } from '@test/support/test-server';

export const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
export const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
export const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const OWNERS: Record<string, TokenOwner> = { admin: 'admin', editor: 'user', contributor: 'contributor' };

/** What a scenario holds between steps; `extend` lets the flow scenarios (T006) add their own steps over it. */
export interface OAuthWorld {
  ctx: () => TestContext;
  rebuild: (extra: TestContextOptions) => Promise<void>;
  last: () => Response;
  setResponse: (response: Response) => void;
  /** The raw MCP token of the scenario. */
  mcpToken: () => string;
  /** Tokens from the last successful token response. */
  tokens: () => { access: string; refresh: string };
  /** The access token before the last refresh. */
  previousAccess: () => string;
}

/** HTTP steps for the OAuth endpoints (`mcp-oauth.api.feature`), shared with the flow scenarios through `world`. */
export function oauthApiSteps(extend?: (world: OAuthWorld) => StepDefinitions): StepDefinitions {
  return (definitions) => {
    const { given, when, then, and } = definitions;
    let ctx: TestContext;
    let options: TestContextOptions;
    let response: Response | undefined;
    let statuses: number[];
    let clientId: string;
    let mcpToken: string;
    let code: string;
    let access: string;
    let refresh: string;
    let previousRefresh: string;
    let previousAccess: string;
    let secrets: string[];

    beforeEach(async () => {
      options = {};
      ctx = createTestContext();
      await ctx.ready;
      response = undefined;
      statuses = [];
      clientId = '';
      mcpToken = '';
      code = '';
      access = '';
      refresh = '';
      previousRefresh = '';
      previousAccess = '';
      secrets = [];
    });

    afterEach(async () => {
      await ctx.dispose();
    });

    const rebuild = async (extra: TestContextOptions): Promise<void> => {
      await ctx.dispose();
      options = { ...options, ...extra };
      ctx = createTestContext(options);
      await ctx.ready;
    };

    const last = (): Response => {
      if (!response) throw new Error('No request has been sent yet');
      return response;
    };

    const keep = async (req: Test): Promise<Response> => {
      response = await req;
      statuses.push(response.status);
      return response;
    };

    const fill = (text: string): string => text.replaceAll('{{client}}', clientId);
    const origin = (): string => new URL((last() as unknown as { request: { url: string } }).request.url).origin;
    const location = (): URL => new URL(String(last().headers['location']));

    const authorizeQuery = (changes: Record<string, string | undefined> = {}): Record<string, string> => {
      const query: Record<string, string | undefined> = {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: CALLBACK,
        code_challenge: CHALLENGE,
        code_challenge_method: 'S256',
        state: 'st-1',
        ...changes,
      };
      return Object.fromEntries(Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined));
    };

    const submit = (fields: Record<string, string>) =>
      keep(request(ctx.server).post('/api/oauth/authorize').type('form').send({ ...authorizeQuery(), ...fields }));

    const tokenRequest = (form: string | Record<string, string>) => keep(request(ctx.server).post('/api/oauth/token').type('form').send(form));

    const rememberTokens = (): void => {
      const body = last().body as { access_token?: string; refresh_token?: string };
      if (last().status !== 200 || body.access_token === undefined || body.refresh_token === undefined) return;
      previousAccess = access;
      previousRefresh = refresh;
      access = body.access_token;
      refresh = body.refresh_token;
      secrets.push(access, refresh);
    };

    const exchange = async (): Promise<void> => {
      await tokenRequest({ grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: CALLBACK, code_verifier: VERIFIER });
      rememberTokens();
    };

    const pasteAndConnect = async (): Promise<void> => {
      await submit({ mcp_token: mcpToken, decision: 'allow' });
      code = location().searchParams.get('code') ?? '';
      secrets.push(code);
    };

    const doRefresh = async (token: string): Promise<void> => {
      await tokenRequest({ grant_type: 'refresh_token', refresh_token: token, client_id: clientId });
      rememberTokens();
    };

    given(/^the server's public base is "(.*)"$/, (base: string) => rebuild({ publicApiBase: base }));

    given('MCP is turned off', () => rebuild({ mcp: { enabled: false, rateMax: 120, writeRateMax: 30 } }));

    given(/^the rate limits are (\d+) requests, (\d+) sign-ins and (\d+) OAuth calls per minute$/, (max: string, authMax: string, oauthMax: string) =>
      rebuild({ rateLimits: { enabled: true, max: Number(max), authMax: Number(authMax), oauthMax: Number(oauthMax) } }),
    );

    given(/^Claude is registered as "(.*)"$/, async (name: string) => {
      await keep(request(ctx.server).post('/api/oauth/register').send({ client_name: name, redirect_uris: [CALLBACK] }));
      clientId = (last().body as { client_id: string }).client_id;
    });

    and(/^"(admin|editor|contributor)" holds an? "(upload|edit)" MCP token$/, async (who: string, permission: string) => {
      mcpToken = (await mintToken(ctx, permission as TokenPermission, OWNERS[who] ?? 'user')).raw;
      secrets.push(mcpToken);
    });

    and('Claude has connected with the MCP token', async () => {
      await keep(request(ctx.server).get('/api/oauth/authorize').query(authorizeQuery()));
      await pasteAndConnect();
      await exchange();
      expect(last().status).toBe(200);
    });

    when(/^I GET "(.*)"$/, (url: string) => keep(request(ctx.server).get(url)));

    when('a client registers with:', (body: string) =>
      keep(request(ctx.server).post('/api/oauth/register').set('Content-Type', 'application/json').send(body)),
    );

    when('the browser opens the authorize page', () => keep(request(ctx.server).get('/api/oauth/authorize').query(authorizeQuery())));

    when(/^the browser opens the authorize page for the client "(.*)"$/, (id: string) =>
      keep(request(ctx.server).get('/api/oauth/authorize').query(authorizeQuery({ client_id: id }))),
    );

    when('the browser opens the authorize page without a code challenge', () =>
      keep(request(ctx.server).get('/api/oauth/authorize').query(authorizeQuery({ code_challenge: undefined }))),
    );

    when('the member pastes the MCP token and clicks Connect', pasteAndConnect);

    when(/^the member pastes "(.*)" and clicks Connect$/, (raw: string) => submit({ mcp_token: raw, decision: 'allow' }));

    when(/^the member pastes "(.*)" and clicks Connect (\d+) times$/, async (raw: string, times: string) => {
      for (let i = 0; i < Number(times); i += 1) await submit({ mcp_token: raw, decision: 'allow' });
    });

    when('the member clicks Cancel', () => submit({ decision: 'deny' }));

    when('Claude exchanges the code', exchange);

    when('Claude refreshes', () => doRefresh(refresh));

    when('Claude refreshes with the previous refresh token', () => doRefresh(previousRefresh));

    when(/^Claude revokes its (refresh|access) token$/, (which: string) =>
      keep(request(ctx.server).post('/api/oauth/revoke').type('form').send({ token: which === 'access' ? access : refresh, client_id: clientId })),
    );

    when(/^Claude posts to the token endpoint "([^"]*)"$/, (form: string) => tokenRequest(fill(form)));

    when(/^Claude posts to the token endpoint "(.*)" (\d+) times$/, async (form: string, times: string) => {
      for (let i = 0; i < Number(times); i += 1) await tokenRequest(fill(form));
    });

    when(/^Claude posts to the revocation endpoint "(.*)"$/, (form: string) =>
      keep(request(ctx.server).post('/api/oauth/revoke').type('form').send(fill(form))),
    );

    then(/^the response status should be (\d+)$/, (status: string) => {
      expect(last().status).toBe(Number(status));
    });

    then(/^the last response status should be (\d+)$/, (status: string) => {
      expect(statuses.at(-1)).toBe(Number(status));
    });

    then(/^the response header "([^"]*)" should be "(.*)"$/, (name: string, value: string) => {
      expect(last().headers[name.toLowerCase()]).toBe(value.replaceAll('\\"', '"'));
    });

    then(/^the response header "([^"]*)" should contain "(.*)"$/, (name: string, value: string) => {
      expect(String(last().headers[name.toLowerCase()])).toContain(value);
    });

    then(/^the response header "([^"]*)" should match "(.*)"$/, (name: string, pattern: string) => {
      expect(String(last().headers[name.toLowerCase()])).toMatch(new RegExp(pattern));
    });

    then(/^the response header "([^"]*)" should be absent$/, (name: string) => {
      expect(last().headers[name.toLowerCase()]).toBeUndefined();
    });

    then('the response should be exactly:', (json: string) => {
      expect(last().body).toEqual(JSON.parse(json));
    });

    then('the response should match:', (json: string) => {
      expect(last().body).toMatchObject(JSON.parse(json) as object);
    });

    then(/^the response should have no "(.*)"$/, (name: string) => {
      expect(last().body).not.toHaveProperty(name);
    });

    then(/^the response field "(.*)" should be "(.*)"$/, (name: string, value: string) => {
      expect((last().body as Record<string, unknown>)[name]).toBe(value);
    });

    then('the response field "issuer" should be the request origin', () => {
      expect((last().body as Record<string, unknown>)['issuer']).toBe(origin());
    });

    and(/^the response field "(.*)" should be the request origin followed by "(.*)"$/, (name: string, suffix: string) => {
      expect((last().body as Record<string, unknown>)[name]).toBe(`${origin()}${suffix}`);
    });

    then(/^the OAuth error should be "(.*)"$/, (error: string) => {
      expect(last().body).toEqual({ error, error_description: expect.any(String) as unknown });
    });

    then(/^the response should be an HTML page containing "(.*)"$/, (text: string) => {
      expect(String(last().headers['content-type'])).toMatch(/^text\/html/);
      expect(last().text).toContain(text.replaceAll('\\"', '"'));
    });

    then(/^the page should contain "(.*)"$/, (text: string) => {
      expect(last().text).toContain(text.replaceAll('\\"', '"'));
    });

    then(/^the page should not contain "(.*)"$/, (text: string) => {
      expect(last().text).not.toContain(text);
    });

    then(/^the redirect should go to "(.*)" with "(.*)" "(.*)" and "(.*)" "(.*)"$/, (uri: string, k1: string, v1: string, k2: string, v2: string) => {
      const url = location();
      expect(`${url.origin}${url.pathname}`).toBe(uri);
      expect(url.searchParams.get(k1)).toBe(v1);
      expect(url.searchParams.get(k2)).toBe(v2);
    });

    then(/^the redirect should go to "(.*)" with a code, "(.*)" "(.*)" and the issuer$/, (uri: string, key: string, value: string) => {
      const url = location();
      expect(`${url.origin}${url.pathname}`).toBe(uri);
      expect(url.searchParams.get('code')).toMatch(/^crmcpac_[A-Za-z0-9_-]{43}$/);
      expect(url.searchParams.get(key)).toBe(value);
      expect(url.searchParams.get('iss')).toBe(origin());
    });

    then('no log line should contain the MCP token, the code or any issued token', () => {
      expect(secrets.length).toBeGreaterThanOrEqual(5);
      for (const secret of secrets) for (const line of ctx.logs) expect(line).not.toContain(secret);
    });

    extend?.({
      ctx: () => ctx,
      rebuild,
      last,
      setResponse: (next) => {
        response = next;
        statuses.push(next.status);
      },
      mcpToken: () => mcpToken,
      tokens: () => ({ access, refresh }),
      previousAccess: () => previousAccess,
    })(definitions);
  };
}
