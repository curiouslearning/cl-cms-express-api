import { createServer, connect, type AddressInfo, type Server, type Socket } from 'node:net';
import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { Response } from 'supertest';
import { eventually, testDatabase, testDatabaseUrl } from '@test/support/database';
import { createTestContext, featurePath, type TestContext } from '@test/support/test-app';
import { request } from '@test/support/test-server';
import { createFakeCloudSqlConnector, type FakeCloudSqlConnector } from '@test/support/fake-cloud-sql-connector';
import { createDatabase, isCloudSqlDatabase, openDatabase, type DatabaseHandle } from '../client';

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

  let fake: FakeCloudSqlConnector | undefined;
  let whoAmI: { user: string; db: string } | undefined;

  let slowQuery: Promise<unknown> | undefined;

  afterEach(async () => {
    await slowQuery;
    slowQuery = undefined;
  });

  const throughFakeConnector = async (failFirst: boolean, connectTimeoutMs = 5_000): Promise<void> => {
    const url = new URL(testDatabaseUrl());
    fake = createFakeCloudSqlConnector({
      target: { host: url.hostname, port: Number(url.port || '5432') },
      password: decodeURIComponent(url.password),
      failFirst,
    });
    client = await openDatabase(
      {
        poolMax: 1,
        idleMs: 1_000,
        connectTimeoutMs,
        cloudSql: {
          instanceConnectionName: 'cl-cms-test:local:test-pg',
          user: decodeURIComponent(url.username),
          database: url.pathname.slice(1),
          ipType: 'PUBLIC',
        },
      },
      { createConnector: fake.createConnector, logger: { warn: (message: string) => warnings.push(message) } },
    );
  };

  given('a database client for the test database through a fake Cloud SQL connector', () => throughFakeConnector(false));

  given('a database client for the test database through a fake Cloud SQL connector whose first socket fails', () =>
    throughFakeConnector(true),
  );

  given('a database client for the test database through a fake Cloud SQL connector with a pool of 1', () =>
    throughFakeConnector(false, 300),
  );

  and("a slow query holds the pool's only connection", async () => {
    if (!client) throw new Error('No client');
    await client.ping();
    // Not awaited: it keeps the one connection busy while the next query waits for it.
    slowQuery = client.db.execute(sql`select pg_sleep(1)`).catch(() => undefined);
    await eventually(() => {
      expect(fake?.streams()).toBe(1);
    });
  });

  then(/^the ping should fail with "(.*)"$/, (message: string) => {
    expect(pingError).toBeInstanceOf(Error);
    // Drizzle wraps the driver's error ("Failed query: …") and keeps it as the cause.
    const error = pingError as Error & { cause?: unknown };
    const reasons = [error.message, error.cause instanceof Error ? error.cause.message : ''];
    expect(reasons.join('\n')).toContain(message);
  });

  then(/^the client should not have logged "(.*)"$/, (message: string) => {
    expect(warnings).not.toContain(message);
  });

  then(/^the fake connector should have handed out (\d+) sockets$/, (count: string) => {
    expect(fake?.streams()).toBe(Number(count));
  });

  then('the test database should not be detected as Cloud SQL', async () => {
    expect(await isCloudSqlDatabase(testDatabase().db)).toBe(false);
  });

  when('I ask the database who I am', async () => {
    if (!client) throw new Error('No client');
    const result = await client.db.execute<{ user: string; db: string }>(sql`select current_user as user, current_database() as db`);
    whoAmI = result.rows[0];
  });

  then("it should answer the test database's user and database name", () => {
    const url = new URL(testDatabaseUrl());
    expect(whoAmI).toEqual({ user: decodeURIComponent(url.username), db: url.pathname.slice(1) });
    expect(fake?.requests).toEqual([{ instanceConnectionName: 'cl-cms-test:local:test-pg', authType: 'IAM', ipType: 'PUBLIC' }]);
  });

  then('the fake connector should be closed', () => {
    expect(fake?.closed()).toBe(true);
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

  let ctx: TestContext | undefined;
  let readiness: Response | undefined;

  afterEach(async () => {
    await ctx?.dispose();
    ctx = undefined;
  });

  given('an app whose readiness pings a database client for a closed port', async () => {
    open('postgres://cms:cms@127.0.0.1:1/cms');
    const database = client;
    if (!database) throw new Error('No client');
    ctx = createTestContext({ readinessChecks: { database: database.ping } });
    await ctx.ready;
  });

  when('I check readiness', async () => {
    if (!ctx) throw new Error('No test context');
    readiness = await request(ctx.server).get('/health/ready');
  });

  then(
    /^readiness should answer 503 with the database "(.*)" and the object store "(.*)"$/,
    (database: string, objectStore: string) => {
      expect(readiness?.status).toBe(503);
      expect(readiness?.body).toEqual({ status: 'not-ready', checks: { objectStore, database } });
    },
  );

  // A TCP proxy in front of the test database: "the database goes away and comes back" without stopping the shared
  // local Postgres. While down it resets every open and new connection.
  let proxy: Server | undefined;
  let forwarding = true;
  const sockets = new Set<Socket>();

  afterEach(async () => {
    for (const socket of sockets) socket.destroy();
    sockets.clear();
    const server = proxy;
    proxy = undefined;
    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
    forwarding = true;
  });

  const track = (socket: Socket): void => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
  };

  const startProxy = async (target: URL): Promise<number> => {
    const server = createServer((incoming) => {
      track(incoming);
      if (!forwarding) {
        incoming.destroy();
        return;
      }
      const outgoing = connect(Number(target.port || 5432), target.hostname);
      track(outgoing);
      incoming.pipe(outgoing).pipe(incoming);
      incoming.on('close', () => outgoing.destroy());
      outgoing.on('close', () => incoming.destroy());
    });
    proxy = server;
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as AddressInfo).port;
  };

  given('an app whose readiness pings the test database through a proxy', async () => {
    const url = new URL(testDatabaseUrl());
    const port = await startProxy(url);
    const viaProxy = new URL(url);
    viaProxy.hostname = '127.0.0.1';
    viaProxy.port = String(port);
    open(viaProxy.toString());
    const database = client;
    if (!database) throw new Error('No client');
    ctx = createTestContext({ readinessChecks: { database: database.ping } });
    await ctx.ready;
    expect((await request(ctx.server).get('/health/ready')).status).toBe(200);
  });

  when('the proxy drops every connection and refuses new ones', () => {
    forwarding = false;
    for (const socket of sockets) socket.destroy();
  });

  when('the proxy forwards again', () => {
    forwarding = true;
  });

  then(
    /^readiness should answer 200 with the database "(.*)" and the object store "(.*)"$/,
    (database: string, objectStore: string) => {
      expect(readiness?.status).toBe(200);
      expect(readiness?.body).toEqual({ status: 'ready', checks: { objectStore, database } });
    },
  );

  and('liveness should still answer 200', async () => {
    if (!ctx) throw new Error('No test context');
    expect((await request(ctx.server).get('/health/live')).status).toBe(200);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'client.db.feature'))], [steps]);
