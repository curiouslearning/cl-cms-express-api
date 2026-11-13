import { createHash } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { OAuthError } from '@/shared/http/errors';
import type { McpOAuthRepository } from '../mcp-oauth.repository';
import { createMockMcpOAuthRepository } from '../mcp-oauth.repository.mock';
import { createMcpOAuthService, hashSecret, type AuthorizationCheck, type AuthorizationRequest, type McpOAuthService } from '../mcp-oauth.service';
import type { RegisteredClient, TokenResponse } from '../mcp-oauth.types';
import type { AuthorizeParams } from '../mcp-oauth.validation';

const ENDPOINTS = { issuer: 'https://cms.example.org', resource: 'https://cms.example.org/api/mcp' };
const VERIFIER = 'v'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const OTHER_VERIFIER = 'w'.repeat(43);
const list = (text: string): string[] => text.split(',').map((item) => item.trim());

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let clock: Date;
  let valid: Map<string, string>;
  let active: Set<string>;
  let service: McpOAuthService;
  let registered: RegisteredClient | undefined;
  let failure: unknown;
  let client: RegisteredClient;
  let other: RegisteredClient;
  let params: AuthorizeParams;
  let check: AuthorizationCheck | undefined;
  let location: string | undefined;
  let refused = false;
  let code: string;
  let tokens: TokenResponse | undefined;
  let previous: TokenResponse | undefined;
  let repository: McpOAuthRepository;
  let firstCode: string | undefined;

  beforeEach(() => {
    valid = new Map();
    active = new Set();
    registered = undefined;
    failure = undefined;
    check = undefined;
    location = undefined;
    refused = false;
    tokens = undefined;
    previous = undefined;
    let sequence = 0;
    firstCode = undefined;
    repository = createMockMcpOAuthRepository();
    service = createMcpOAuthService({
      repository,
      verifyMcpToken: (raw) => {
        const tokenId = valid.get(raw);
        return Promise.resolve(tokenId !== undefined && active.has(tokenId) ? { tokenId } : null);
      },
      mcpTokenActive: (id) => Promise.resolve(active.has(id)),
      now: () => clock,
      generateId: () => `id-${String((sequence += 1))}`,
      generateSecret: () => `secret-${String((sequence += 1))}`.padEnd(43, 'x'),
    });
  });

  const attempt = async (run: () => Promise<unknown>): Promise<void> => {
    failure = undefined;
    try {
      await run();
    } catch (error: unknown) {
      failure = error;
    }
  };

  const baseParams = (): AuthorizeParams => ({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: client.redirect_uris[0],
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    state: 's-1',
    resource: ENDPOINTS.resource,
  });

  const okRequest = async (): Promise<AuthorizationRequest> => {
    const result = await service.checkAuthorization(params, ENDPOINTS);
    if (result.kind !== 'ok') throw new Error(`Expected a page, got ${JSON.stringify(result)}`);
    return result.request;
  };

  const exchange = (overrides: Record<string, string | undefined> = {}) =>
    attempt(async () => {
      tokens = await service.token(
        {
          grant_type: 'authorization_code',
          code,
          client_id: client.client_id,
          redirect_uri: client.redirect_uris[0] ?? '',
          code_verifier: VERIFIER,
          ...overrides,
        },
        ENDPOINTS,
      );
    });

  const approve = async (raw: string): Promise<void> => {
    params = baseParams();
    const outcome = await service.approve(await okRequest(), raw, ENDPOINTS);
    if (outcome.kind === 'invalid-token') {
      refused = true;
      return;
    }
    location = outcome.location;
    code = new URL(outcome.location).searchParams.get('code') ?? '';
    firstCode ??= code;
  };

  given(/^the time is "(.*)"$/, (at: string) => {
    clock = new Date(at);
  });

  and(/^the MCP token "(.*)" is valid as "(.*)"$/, (id: string, raw: string) => {
    valid.set(raw, id);
    active.add(id);
  });

  when(/^the MCP token "(.*)" is revoked$/, (id: string) => {
    active.delete(id);
  });

  and(/^the MCP token "(.*)" is valid again$/, (id: string) => {
    active.add(id);
  });

  when(/^(\d+) (minutes|days) pass$/, (count: string, unit: string) => {
    clock = new Date(clock.getTime() + Number(count) * (unit === 'days' ? 86_400_000 : 60_000));
  });

  when(/^a client registers the redirect URIs "(.*)"$/, (uris: string) =>
    attempt(async () => {
      registered = await service.register({ redirect_uris: list(uris), client_name: 'Claude' });
    }),
  );

  then(/^the registration should succeed with token_endpoint_auth_method "(.*)" and no secret$/, (method: string) => {
    expect(failure).toBeUndefined();
    expect(registered?.token_endpoint_auth_method).toBe(method);
    expect(registered).not.toHaveProperty('client_secret');
    expect(registered?.grant_types).toEqual(['authorization_code', 'refresh_token']);
    expect(registered?.client_id_issued_at).toBe(Math.floor(clock.getTime() / 1000));
  });

  then(/^the registration should fail with "(.*)"$/, (code: string) => {
    expect(failure).toBeInstanceOf(OAuthError);
    expect((failure as OAuthError).code).toBe(code);
  });

  given(/^a client "(.*)" registered with "(.*)"$/, async (name: string, uris: string) => {
    client = await service.register({ redirect_uris: list(uris), client_name: name });
    params = baseParams();
  });

  and(/^another client "(.*)" registered with "(.*)"$/, async (name: string, uris: string) => {
    other = await service.register({ redirect_uris: list(uris), client_name: name });
  });

  when('the authorization request uses an unknown client', async () => {
    check = await service.checkAuthorization({ ...baseParams(), client_id: 'nobody' }, ENDPOINTS);
  });

  when(/^the authorization request uses the redirect URI "(.*)"$/, async (uri: string) => {
    check = await service.checkAuthorization({ ...baseParams(), redirect_uri: uri }, ENDPOINTS);
  });

  when(/^the authorization request has (.*)$/, async (change: string) => {
    const next = { ...baseParams() };
    let match: RegExpExecArray | null;
    if ((match = /^the response type "(.*)"$/.exec(change))) next.response_type = match[1];
    else if (change === 'no code challenge') delete next.code_challenge;
    else if ((match = /^the code challenge method "(.*)"$/.exec(change))) next.code_challenge_method = match[1];
    else if ((match = /^the code challenge "(.*)"$/.exec(change))) next.code_challenge = match[1];
    else if ((match = /^the resource "(.*)"$/.exec(change))) next.resource = match[1];
    else if (change === 'no resource') delete next.resource;
    else throw new Error(`Unknown change ${change}`);
    check = await service.checkAuthorization(next, ENDPOINTS);
  });

  then('the check should be an error page', () => {
    expect(check?.kind).toBe('invalid');
  });

  then(/^the check should show the page for "(.*)"$/, (name: string) => {
    expect(check?.kind).toBe('ok');
    if (check?.kind === 'ok') expect(check.request.clientName).toBe(name);
  });

  then(/^the check should redirect to "(.*)" with the error "(.*)" and the state "(.*)"$/, (uri: string, error: string, state: string) => {
    expect(check?.kind).toBe('redirect');
    const url = new URL(check?.kind === 'redirect' ? check.location : 'http://x');
    expect(`${url.origin}${url.pathname}`).toBe(uri);
    expect(url.searchParams.get('error')).toBe(error);
    expect(url.searchParams.get('state')).toBe(state);
    expect(url.searchParams.get('iss')).toBe(ENDPOINTS.issuer);
  });

  when(/^the member approves with "(.*)"$/, (raw: string) => approve(raw));
  and(/^the member approved with "(.*)"$/, (raw: string) => approve(raw));

  then(/^the browser should go to "(.*)" with a code, the state "(.*)" and the issuer "(.*)"$/, (uri: string, state: string, issuer: string) => {
    const url = new URL(location ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(uri);
    expect(url.searchParams.get('code')).toMatch(/^crmcpac_/);
    expect(url.searchParams.get('state')).toBe(state);
    expect(url.searchParams.get('iss')).toBe(issuer);
  });

  then('the approval should be refused for the token', () => {
    expect(refused).toBe(true);
    expect(location).toBeUndefined();
  });

  when('the member cancels', async () => {
    location = service.deny(await okRequest(), ENDPOINTS);
  });

  then(/^the cancel should go to "(.*)" with the error "(.*)" and the state "(.*)"$/, (uri: string, error: string, state: string) => {
    const url = new URL(location ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(uri);
    expect(url.searchParams.get('error')).toBe(error);
    expect(url.searchParams.get('state')).toBe(state);
  });

  when('the client exchanges the code', () => exchange());

  when(/^the client exchanges the code "(.*)"$/, (raw: string) => exchange({ code: raw }));

  when(/^the client exchanges the code with (.*)$/, (change: string) => {
    let match: RegExpExecArray | null;
    if (change === 'the verifier of another challenge') return exchange({ code_verifier: OTHER_VERIFIER });
    if (change === "the other client's id") return exchange({ client_id: other.client_id });
    if (change === 'an unknown client id') return exchange({ client_id: 'nobody' });
    if ((match = /^the redirect URI "(.*)"$/.exec(change))) return exchange({ redirect_uri: match[1] });
    if ((match = /^the resource "(.*)"$/.exec(change))) return exchange({ resource: match[1] });
    throw new Error(`Unknown change ${change}`);
  });

  then(/^the token request should fail with "([^"]*)"$/, (error: string) => {
    expect(failure).toBeInstanceOf(OAuthError);
    expect((failure as OAuthError).code).toBe(error);
    expect((failure as OAuthError).status).toBe(400);
  });

  then(/^the token request should fail with "(.*)" and status (\d+)$/, (error: string, status: string) => {
    expect((failure as OAuthError).code).toBe(error);
    expect((failure as OAuthError).status).toBe(Number(status));
  });

  then(/^it should get an access token for (\d+) seconds, a refresh token and the scope "(.*)"$/, (seconds: string, scope: string) => {
    expect(failure).toBeUndefined();
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: Number(seconds), scope });
    expect(tokens?.access_token).toMatch(/^crmcpat_/);
    expect(tokens?.refresh_token).toMatch(/^crmcprt_/);
  });

  and(/^the new access token should stand for the MCP token "(.*)"$/, async (id: string) => {
    expect(await service.accessTokenOwner(tokens?.access_token ?? '')).toBe(id);
  });

  and('the old access token should stand for nothing', async () => {
    expect(await service.accessTokenOwner(previous?.access_token ?? '')).toBeUndefined();
  });

  then(/^the access token should stand for (nothing|the MCP token "(.*)")$/, async (what: string, id: string | undefined) => {
    const owner = await service.accessTokenOwner(tokens?.access_token ?? '');
    expect(owner).toBe(what === 'nothing' ? undefined : id);
  });

  then(/^the access token "(.*)" should stand for nothing$/, async (raw: string) => {
    expect(await service.accessTokenOwner(raw)).toBeUndefined();
  });

  and(/^the client holds tokens for "(.*)"$/, async (raw: string) => {
    await approve(raw);
    await exchange();
    expect(failure).toBeUndefined();
  });

  when(/^the client refreshes ?(.*)$/, (how: string) => {
    const held = tokens;
    const input = { grant_type: 'refresh_token' as const, refresh_token: held?.refresh_token ?? '', client_id: client.client_id };
    if (how === 'as the other client') input.client_id = other.client_id;
    else if (how === 'with an unknown client id') input.client_id = 'nobody';
    else if (how === 'with a made-up token') input.refresh_token = 'crmcprt_made-up';
    else if (how === 'with the old refresh token') input.refresh_token = previous?.refresh_token ?? '';
    else if (how !== '') throw new Error(`Unknown refresh ${how}`);
    return attempt(async () => {
      const next = await service.token(input, ENDPOINTS);
      previous = held;
      tokens = next;
    });
  });

  when(/^(the client|the other client|anyone) revokes its (access|refresh) token$/, (who: string, which: string) =>
    attempt(() =>
      service.revoke({
        token: (which === 'access' ? tokens?.access_token : tokens?.refresh_token) ?? '',
        ...(who === 'the client' ? { client_id: client.client_id } : who === 'the other client' ? { client_id: other.client_id } : {}),
      }),
    ),
  );

  when(/^anyone revokes the token "(.*)"$/, (raw: string) => attempt(() => service.revoke({ token: raw })));

  then('the first client should be gone', async () => {
    expect(await repository.findClient(client.client_id)).toBeUndefined();
  });

  then('the first client should still be known', async () => {
    expect(failure).toBeUndefined();
    expect((await repository.findClient(client.client_id))?.id).toBe(client.client_id);
  });

  then('the first code should no longer be stored', async () => {
    expect(await repository.takeCode(hashSecret(firstCode ?? ''))).toBeUndefined();
  });

  then('nothing should have failed', () => {
    expect(failure).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'mcp-oauth.service.feature'))], [steps]);
