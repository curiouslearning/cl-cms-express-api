import { Router } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { Test } from 'supertest';
import { createTestContext, featurePath, type TestContext } from '@test/support/test-app';
import { request, type TestAgent } from '@test/support/test-server';
import { buildCms, type Access } from '@/app';
import type { ToolContext } from '@/features/mcp';
import { MOCK_USER_HEADER } from '@/features/users';
import { REVIEWER_ROLES, type ReviewerRole } from '@/shared/auth/auth';
import { createMockRepositories } from '@/shared/data/repositories';

const ID = 'c2000000-0000-4000-8000-000000000061';
const EMAIL = 'reviewer@example.org';

interface Operation {
  method: string;
  path: string;
  access: Access;
}

const SENDERS: Record<string, (agent: TestAgent, url: string) => Test> = {
  GET: (agent, url) => agent.get(url),
  POST: (agent, url) => agent.post(url),
  PUT: (agent, url) => agent.put(url),
  PATCH: (agent, url) => agent.patch(url),
  DELETE: (agent, url) => agent.delete(url),
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/**
 * Every route of these mounts (`route.path` and `route.methods` are public in Express 5). A router this cannot list, or
 * one mounted inside another, would hide its routes from this feature, so it throws.
 */
const operationsOf = (mounts: readonly { path: string; access: Access; router: unknown }[]): Operation[] =>
  mounts.flatMap((mount) => {
    const { stack } = mount.router as { stack?: unknown };
    if (!Array.isArray(stack)) throw new Error(`${mount.path}: not a router whose routes can be listed`);
    return stack.flatMap((layer: unknown) => {
      if (!isRecord(layer)) throw new Error(`${mount.path}: a layer that cannot be read`);
      if (!isRecord(layer['route'])) {
        if (Array.isArray((layer['handle'] as { stack?: unknown } | undefined)?.stack)) {
          throw new Error(`${mount.path}: a router inside the router; list its routes here too`);
        }
        return [];
      }
      const { path, methods } = layer['route'];
      if (typeof path !== 'string' || !isRecord(methods)) throw new Error(`${mount.path}: a route that cannot be read`);
      return Object.keys(methods)
        .filter((method) => method !== '_all')
        .map((method) => ({ method: method.toUpperCase(), path: `${mount.path}${path === '/' ? '' : path}`, access: mount.access }));
    });
  });

const operations = (): Operation[] => operationsOf(buildCms({ repositories: createMockRepositories(), authProvider: 'mock' }).mounts);

const name = ({ method, path }: Operation): string => `${method} ${path}`;

const steps: StepDefinitions = ({ given, when, then }) => {
  let ctx: TestContext | undefined;
  let role: ReviewerRole;
  let reached: string[] = [];

  afterEach(async () => {
    await ctx?.dispose();
    ctx = undefined;
  });

  let outer: Router;

  given('a mount whose router has another router inside', () => {
    const inner = Router();
    inner.post('/hidden', () => undefined);
    outer = Router();
    outer.use('/inside', inner);
  });

  then(/^listing its routes should fail with "(.*)"$/, (message: string) => {
    expect(() => operationsOf([{ path: '/api/widgets', access: 'signed-in', router: outer }])).toThrow(message);
  });

  given(/^a reviewer signed in with the role "(.*)"$/, async (value: string) => {
    const known = REVIEWER_ROLES.find((reviewer) => reviewer === value);
    if (!known) throw new Error(`Unknown reviewer role ${value}`);
    role = known;
    ctx = createTestContext();
    await ctx.ready;
    await ctx.repositories.users.insert({
      id: ID,
      email: EMAIL,
      role,
      note: null,
      addedBy: null,
      autoAddManifest: null,
      reviewLanguages: ['fr'],
      createdAt: new Date('2026-12-28T00:00:00.000Z'),
      deactivatedAt: null,
      deactivatedBy: null,
    });
  });

  when('they call every operation that needs a credential', async () => {
    const { server } = ctx as TestContext;
    const guarded = operations().filter(({ access }) => access !== 'public');
    // Guard against a vacuous pass if route discovery ever stops working.
    expect(guarded.length).toBeGreaterThan(150);
    reached = [];
    for (const operation of guarded) {
      const url = operation.path.replace(/[:*]\w+/g, 'x');
      const send = SENDERS[operation.method];
      if (!send) throw new Error(`Unsupported method ${operation.method}`);
      const { status } = await send(request(server), url).set(MOCK_USER_HEADER, EMAIL);
      if (status !== 401 && status !== 403) reached.push(name(operation));
    }
  });

  then(/^the operations they were not refused should be "(.*)"$/, (expected: string) => {
    expect(reached.sort()).toEqual(expected === '' ? [] : expected.split(', '));
  });

  then("no MCP tool should be listed or run for them, whatever their token's permission", async () => {
    const { mcp } = ctx as TestContext;
    expect(mcp.tools().length).toBeGreaterThan(50);
    for (const permission of ['upload', 'edit'] as const) {
      const caller: ToolContext = {
        user: { id: ID, email: EMAIL, role, credential: 'bearer' },
        role,
        ownerRole: role,
        tokenId: 'e0000000-0000-4000-8000-000000000061',
        permission,
        publicBase: 'https://api.example.org',
        ownerKey: EMAIL,
        touched: () => undefined,
      };
      expect(mcp.listTools(caller)).toEqual([]);
      const ran: string[] = [];
      for (const tool of mcp.tools()) {
        const result = await mcp.callTool(caller, tool.name, {});
        if (!(result.isError === true && result.code === 'FORBIDDEN')) ran.push(tool.name);
      }
      expect(ran).toEqual([]);
    }
  });

  then('the public writes should be:', (table: { operation: string }[]) => {
    const writes = operations().filter(({ access, method }) => access === 'public' && method !== 'GET');
    expect(writes.map(name).sort()).toEqual(table.map((row) => row.operation).sort());
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'reviewer-access.api.feature'))], [steps]);
