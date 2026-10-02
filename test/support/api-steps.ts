import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import request, { type Response, type Test } from 'supertest';
import { MOCK_USER_HEADER, MOCK_USERS } from '@/features/users';
import type { ErrorBody } from '@/shared/http/error-handler';
import { createTestContext, featurePath, roleFromPhrase, type TestContext } from './test-app';

/**
 * Generic HTTP steps shared by every `*.api.feature`: sign in as a mock role, send requests
 * (JSON bodies as doc strings) and assert on status, errors, bodies and headers.
 */
export const apiSteps: StepDefinitions = ({ given, when, then }) => {
  let ctx: TestContext;
  let identity: string | null;
  let response: Response | undefined;

  beforeEach(() => {
    ctx = createTestContext();
    identity = null;
    response = undefined;
  });

  afterEach(() => {
    ctx.handle.close();
  });

  const last = (): Response => {
    if (!response) throw new Error('No request has been sent yet');
    return response;
  };

  const send = async (method: string, url: string, body?: string, origin?: string): Promise<void> => {
    const agent = request(ctx.app);
    const methods: Record<string, (path: string) => Test> = {
      GET: (path) => agent.get(path),
      POST: (path) => agent.post(path),
      PATCH: (path) => agent.patch(path),
      DELETE: (path) => agent.delete(path),
    };
    const build = methods[method];
    if (!build) throw new Error(`Unsupported method ${method}`);
    let req = build(url);
    if (identity) req = req.set(MOCK_USER_HEADER, identity);
    if (origin) req = req.set('Origin', origin);
    response = await (body === undefined ? req : req.set('Content-Type', 'application/json').send(body));
  };

  const field = (path: string): unknown =>
    path.split('.').reduce<unknown>((value, key) => {
      if (value === null || typeof value !== 'object') return undefined;
      return (value as Record<string, unknown>)[key];
    }, last().body);

  const list = (): unknown[] => {
    const body: unknown = last().body;
    if (!Array.isArray(body)) throw new Error(`Expected a JSON array, got ${JSON.stringify(body)}`);
    return body;
  };

  // Identity ------------------------------------------------------------------

  given(/^I am signed in as (an? \w+)$/, (phrase: string) => {
    identity = MOCK_USERS[roleFromPhrase(phrase)];
  });

  given(/^I am signed in as the unlisted user "(.*)"$/, (email: string) => {
    identity = email;
  });

  given('I am not signed in', () => {
    identity = null;
  });

  // Requests ------------------------------------------------------------------

  when(/^I (GET|DELETE|POST|PATCH) "([^"]*)"$/, async (method: string, url: string) => {
    await send(method, url);
  });

  when(/^I (POST|PATCH) "([^"]*)" with:$/, async (method: string, url: string, body: string) => {
    await send(method, url, body);
  });

  when(/^I GET "([^"]*)" from origin "([^"]*)"$/, async (url: string, origin: string) => {
    await send('GET', url, undefined, origin);
  });

  when(/^I send a preflight request for (\w+) "([^"]*)" from origin "([^"]*)"$/, async (method: string, url: string, origin: string) => {
    response = await request(ctx.app)
      .options(url)
      .set('Origin', origin)
      .set('Access-Control-Request-Method', method);
  });

  when('I GET the returned location', async () => {
    const location = last().headers['location'];
    if (typeof location !== 'string') throw new Error('The last response had no Location header');
    await send('GET', location);
  });

  // Assertions ----------------------------------------------------------------

  then(/^the response status should be (\d+)$/, (status: string) => {
    expect({ status: last().status, body: last().body as unknown }).toMatchObject({ status: Number(status) });
  });

  then(/^the error code should be "(.*)"$/, (code: string) => {
    expect((last().body as ErrorBody).error.code).toBe(code);
  });

  then(/^the error message should mention "(.*)"$/, (text: string) => {
    expect((last().body as ErrorBody).error.message).toContain(text);
  });

  then('the response should match:', (json: string) => {
    expect(last().body).toMatchObject(JSON.parse(json) as object);
  });

  then(/^the response should be a list of (\d+) items?$/, (count: string) => {
    expect(list()).toHaveLength(Number(count));
  });

  then('the response list should contain an item matching:', (json: string) => {
    expect(list()).toContainEqual(expect.objectContaining(JSON.parse(json) as object));
  });

  then('the response list should not contain an item matching:', (json: string) => {
    expect(list()).not.toContainEqual(expect.objectContaining(JSON.parse(json) as object));
  });

  then(/^every item in the response list should have "(.*)" equal to (.+)$/, (key: string, json: string) => {
    const expected: unknown = JSON.parse(json);
    for (const item of list()) expect((item as Record<string, unknown>)[key]).toEqual(expected);
  });

  then(/^the response field "(.*)" should equal (.+)$/, (path: string, json: string) => {
    expect(field(path)).toEqual(JSON.parse(json));
  });

  then(/^the response field "(.*)" should be a list of (\d+) items?$/, (path: string, count: string) => {
    expect(field(path)).toHaveLength(Number(count));
  });

  then(/^the response header "(.*)" should be "(.*)"$/, (name: string, value: string) => {
    expect(last().headers[name.toLowerCase()]).toBe(value);
  });

  then(/^the response header "(.*)" should be absent$/, (name: string) => {
    expect(last().headers[name.toLowerCase()]).toBeUndefined();
  });

  then('the response body should be empty', () => {
    expect(last().text).toBe('');
  });
};

/** Binds a sibling `*.api.feature` to the shared API steps. */
export function bindApiFeature(dir: string, file: string): void {
  autoBindSteps([loadFeature(featurePath(dir, file))], [apiSteps]);
}
