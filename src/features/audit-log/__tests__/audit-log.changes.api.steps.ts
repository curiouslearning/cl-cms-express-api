import { Router } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { Response } from 'supertest';
import { mintToken } from '@test/support/mcp-token-fixture';
import { createTestContext, featurePath, roleFromPhrase, type TestContext } from '@test/support/test-app';
import { request } from '@test/support/test-server';
import { MOCK_USER_HEADER, MOCK_USER_IDS, MOCK_USERS } from '@/features/users';
import { ValidationError } from '@/shared/http/errors';
import type { AuditEntryRecord } from '../audit-log.repository';

/** Stand-ins for real routes: every outcome a write can have. */
const probe = (): Router => {
  const router = Router();
  router.post('/', (_req, res) => {
    res.status(201).location('/api/probe-changes/new-1').json({ id: 'new-1' });
  });
  router.get('/:id', (req, res) => {
    res.json({ id: req.params['id'] });
  });
  router.patch('/:id', (req, res) => {
    res.json({ id: req.params['id'] });
  });
  router.put('/:id/parts/:part', (_req, res) => {
    res.status(204).end();
  });
  router.delete('/:id', (_req, res) => {
    res.status(204).end();
  });
  router.post('/:id/refuse', () => {
    throw new ValidationError('refused on purpose', []);
  });
  router.post('/:id/crash', () => {
    throw new Error('crashed on purpose');
  });
  router.post('/:id/bad-location', (_req, res) => {
    res.status(201).location('/api/probe-changes/%E0%A4%A').json({ id: 'bad' });
  });
  router.patch('/:id/answer-then-throw', (_req, res) => {
    res.json({ answered: true });
    throw new Error('thrown after answering, on purpose');
  });
  return router;
};

const publicProbe = (): Router => {
  const router = Router();
  router.post('/', (_req, res) => {
    res.status(201).json({});
  });
  return router;
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let ctx: TestContext;
  let response: Response;
  let raw = '';
  let tokenId = '';

  afterEach(async () => {
    await ctx.dispose();
  });

  given('the probe routes are mounted', async () => {
    ctx = createTestContext({
      extraMounts: [
        { path: '/api/probe-changes', access: 'signed-in', router: probe() },
        { path: '/api/probe-session', access: 'session', router: probe() },
        { path: '/api/probe-public', access: 'public', router: publicProbe() },
        // The first router has no route: the request goes on to the second mount at the same path, as on /api/languages.
        { path: '/api/probe-twice', access: 'signed-in', router: Router() },
        { path: '/api/probe-twice', access: 'signed-in', router: probe() },
      ],
    });
    await ctx.ready;
  });

  // The answer waits for the store: a slow one keeps it held while the rest of the request runs.
  given('the audit store takes a moment to answer', () => {
    const { auditLog } = ctx.repositories;
    const append = auditLog.append.bind(auditLog);
    auditLog.append = async (entry) => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await append(entry);
    };
  });

  const send = (method: string, url: string) => {
    const agent = request(ctx.server);
    switch (method) {
      case 'GET':
        return agent.get(url);
      case 'POST':
        return agent.post(url);
      case 'PUT':
        return agent.put(url);
      case 'PATCH':
        return agent.patch(url);
      case 'DELETE':
        return agent.delete(url);
      default:
        throw new Error(`Unknown method ${method}`);
    }
  };

  when(/^(the editor|the admin|the contributor) sends (GET|POST|PUT|PATCH|DELETE) "(.*)"$/, async (who: string, method: string, url: string) => {
    response = await send(method, url).set(MOCK_USER_HEADER, MOCK_USERS[roleFromPhrase(who)]);
  });

  when(/^a bearer edit token of the editor sends (PATCH) "(.*)"$/, async (method: string, url: string) => {
    ({ raw, id: tokenId } = await mintToken(ctx, 'edit', 'user'));
    response = await send(method, url).set('Authorization', `Bearer ${raw}`);
  });

  when(/^nobody signed in sends (PATCH) "(.*)"$/, async (method: string, url: string) => {
    response = await send(method, url);
  });

  when(/^the contributor sends POST "(.*)" with the entries of one game$/, async (url: string) => {
    response = await request(ctx.server)
      .post(url)
      .set(MOCK_USER_HEADER, MOCK_USERS.contributor)
      .send({ entries: [{ engineSlug: 'ftm', langCode: 'es' }] });
  });

  then(/^the response status should be (\d+)$/, (status: string) => {
    expect(response.status).toBe(Number(status));
  });

  and(/^the response body should be (\{.*\})$/, (json: string) => {
    expect(response.body).toEqual(JSON.parse(json));
  });

  const changes = async (): Promise<AuditEntryRecord[]> => (await ctx.repositories.auditLog.findPage({ kind: 'change', limit: 50, offset: 0 })).rows;

  const only = async (): Promise<AuditEntryRecord> => {
    const rows = await changes();
    expect(rows).toHaveLength(1);
    return rows[0] as AuditEntryRecord;
  };

  and('the audit log should hold one change:', async (json: string) => {
    const row = await only();
    const expected = JSON.parse(json) as { actor: { userId: string; email: string }; change: Record<string, unknown> } & Record<string, unknown>;
    const { actor, change, ...rest } = expected;
    expect(row).toMatchObject({ ...rest, actorUserId: actor.userId, actorEmail: actor.email, ...change });
    expect(Number.isNaN(row.at.getTime())).toBe(false);
  });

  and(/^the audit log's change should have the operation "(.*)", the records "(.*)" and the status (\d+)$/, async (operation: string, records: string, status: string) => {
    expect(await only()).toMatchObject({ operation, records: records.split(', '), status: Number(status) });
  });

  and(/^the audit log's change should be made by the editor via "(.*)"$/, async (via: string) => {
    expect(await only()).toMatchObject({ actorUserId: MOCK_USER_IDS.editor, actorEmail: MOCK_USERS.editor, via });
  });

  and("the audit log's change should name the token by its id", async () => {
    expect(await only()).toMatchObject({ tokenId });
  });

  and('no audit entry should hold the token', async () => {
    const rows = (await ctx.repositories.auditLog.findPage({ limit: 50, offset: 0 })).rows;
    expect(JSON.stringify(rows)).not.toContain(raw);
  });

  and('the audit log should hold no change', async () => {
    expect(await changes()).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'audit-log.changes.api.feature'))], [steps]);
