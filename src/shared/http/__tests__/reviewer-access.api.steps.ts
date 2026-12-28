import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import request, { type Test } from 'supertest';
import { createTestContext, featurePath, type TestContext } from '@test/support/test-app';
import { buildCms, type Access } from '@/app';
import { MOCK_USER_HEADER } from '@/features/users';
import { REVIEWER_ROLES } from '@/shared/auth/auth';
import { createMockRepositories } from '@/shared/data/repositories';

const EMAIL = 'reviewer@example.org';

interface Operation {
  method: string;
  path: string;
  access: Access;
}

type Agent = ReturnType<typeof request>;
const SENDERS: Record<string, (agent: Agent, url: string) => Test> = {
  GET: (agent, url) => agent.get(url),
  POST: (agent, url) => agent.post(url),
  PUT: (agent, url) => agent.put(url),
  PATCH: (agent, url) => agent.patch(url),
  DELETE: (agent, url) => agent.delete(url),
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Every route of every mount (`route.path` and `route.methods` are public in Express 5). */
const operations = (): Operation[] =>
  buildCms({ repositories: createMockRepositories(), authProvider: 'mock' }).mounts.flatMap((mount) => {
    const stack: unknown = (mount.router as unknown as { stack?: unknown }).stack;
    if (!Array.isArray(stack)) return [];
    return stack.flatMap((layer: unknown) => {
      if (!isRecord(layer) || !isRecord(layer['route'])) return [];
      const { path, methods } = layer['route'];
      if (typeof path !== 'string' || !isRecord(methods)) return [];
      return Object.keys(methods)
        .filter((method) => method !== '_all')
        .map((method) => ({ method: method.toUpperCase(), path: `${mount.path}${path === '/' ? '' : path}`, access: mount.access }));
    });
  });

const name = ({ method, path }: Operation): string => `${method} ${path}`;

const steps: StepDefinitions = ({ given, when, then }) => {
  let ctx: TestContext | undefined;
  let reached: string[] = [];

  afterEach(() => {
    ctx?.dispose();
    ctx = undefined;
  });

  given(/^a reviewer signed in with the role "(.*)"$/, async (value: string) => {
    const role = REVIEWER_ROLES.find((known) => known === value);
    if (!role) throw new Error(`Unknown reviewer role ${value}`);
    ctx = createTestContext();
    await ctx.ready;
    await ctx.repositories.users.insert({
      id: 'c2000000-0000-4000-8000-000000000061',
      email: EMAIL,
      role,
      note: null,
      addedBy: null,
      autoAddManifest: null,
      createdAt: new Date('2026-12-28T00:00:00.000Z'),
      deactivatedAt: null,
      deactivatedBy: null,
    });
  });

  when('they call every operation that needs a credential', async () => {
    const { app } = ctx as TestContext;
    const guarded = operations().filter(({ access }) => access !== 'public');
    // Guard against a vacuous pass if route discovery ever stops working.
    expect(guarded.length).toBeGreaterThan(150);
    reached = [];
    for (const operation of guarded) {
      const url = operation.path.replace(/[:*]\w+/g, 'x');
      const send = SENDERS[operation.method];
      if (!send) throw new Error(`Unsupported method ${operation.method}`);
      const { status } = await send(request(app), url).set(MOCK_USER_HEADER, EMAIL);
      if (status !== 401 && status !== 403) reached.push(name(operation));
    }
  });

  then(/^the operations they were not refused should be "(.*)"$/, (expected: string) => {
    expect(reached.sort()).toEqual(expected === '' ? [] : expected.split(', '));
  });

  then('the public writes should be:', (table: { operation: string }[]) => {
    const writes = operations().filter(({ access, method }) => access === 'public' && method !== 'GET');
    expect(writes.map(name).sort()).toEqual(table.map((row) => row.operation).sort());
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'reviewer-access.api.feature'))], [steps]);
