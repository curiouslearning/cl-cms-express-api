import { sql } from 'drizzle-orm';
import type { Express } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import request, { type Response } from 'supertest';
import { eventually, testDatabase, testDatabaseUrl } from '@test/support/database';
import { createTestContext, featurePath } from '@test/support/test-app';
import { createDatabase, type DatabaseHandle } from '../client';

const config = (url: string) => ({ url, poolMax: 2, idleMs: 30_000, connectTimeoutMs: 2_000 });

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let client: DatabaseHandle | undefined;
  let applicationName = '';
  let warnings: string[] = [];
  let pingError: unknown;

  const connectionsOfClient = async (): Promise<number> => {
    const result = await testDatabase().db.execute<{ count: number }>(
      sql`select count(*)::int as count from pg_stat_activity where application_name = ${applicationName}`,
    );
    return result.rows[0]?.count ?? 0;
  };

  beforeEach(() => {
    warnings = [];
    pingError = undefined;
    applicationName = `cms-client-test-${String(Date.now())}-${String(Math.random()).slice(2, 8)}`;
  });

  afterEach(async () => {
    await client?.close();
    client = undefined;
  });

  const open = (url: string): void => {
    const logger = {
      warn: (message: string) => {
        warnings.push(message);
      },
    };
    client = createDatabase(config(url), { logger });
  };

  given('a database client for the test database', () => {
    const url = new URL(testDatabaseUrl());
    url.searchParams.set('application_name', applicationName);
    open(url.toString());
  });

  given('a database client for a closed port', () => {
    open('postgres://cms:cms@127.0.0.1:1/cms');
  });

  const ping = async (): Promise<void> => {
    if (!client) throw new Error('No client');
    try {
      await client.ping();
      pingError = undefined;
    } catch (error: unknown) {
      pingError = error;
    }
  };

  when('I ping the database', ping);

  then('the ping should succeed', () => {
    expect(pingError).toBeUndefined();
  });

  then('the ping should fail', () => {
    expect(pingError).toBeInstanceOf(Error);
  });

  and('the client holds an idle connection', async () => {
    await ping();
    expect(pingError).toBeUndefined();
    expect(await connectionsOfClient()).toBe(1);
  });

  when('the server terminates that connection', async () => {
    await testDatabase().db.execute(
      sql`select pg_terminate_backend(pid) from pg_stat_activity where application_name = ${applicationName}`,
    );
  });

  then(/^the client should log a warning "(.*)"$/, async (message: string) => {
    await eventually(() => {
      expect(warnings).toContain(message);
    });
  });

  and('a later ping should succeed', async () => {
    await ping();
    expect(pingError).toBeUndefined();
  });

  when('I close the client', async () => {
    await client?.close();
    client = undefined;
  });

  then('the test database should have no connection from that client', async () => {
    await eventually(async () => {
      expect(await connectionsOfClient()).toBe(0);
    });
  });

  let app: Express | undefined;
  let readiness: Response | undefined;

  given('an app whose readiness pings a database client for a closed port', async () => {
    open('postgres://cms:cms@127.0.0.1:1/cms');
    const database = client;
    if (!database) throw new Error('No client');
    const ctx = createTestContext({ readinessChecks: { database: database.ping } });
    await ctx.ready;
    app = ctx.app;
  });

  when('I check readiness', async () => {
    if (!app) throw new Error('No app');
    readiness = await request(app).get('/health/ready');
  });

  then(
    /^readiness should answer 503 with the database "(.*)" and the object store "(.*)"$/,
    (database: string, objectStore: string) => {
      expect(readiness?.status).toBe(503);
      expect(readiness?.body).toEqual({ status: 'not-ready', checks: { objectStore, database } });
    },
  );

  and('liveness should still answer 200', async () => {
    if (!app) throw new Error('No app');
    expect((await request(app).get('/health/live')).status).toBe(200);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'client.db.feature'))], [steps]);
