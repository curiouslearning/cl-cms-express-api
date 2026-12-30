import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express, { type Express } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createTestContext, featurePath, releaseStores, type TestContext } from '../test-app';
import { listenOnLoopback, portOf, request, withTestServer } from '../test-server';

const root = path.resolve(__dirname, '../../..');
/** The one file that may import supertest. */
const HELPER = 'test/support/test-server.ts';

const testFiles = (dir: string): string[] =>
  readdirSync(path.join(root, dir)).flatMap((name) => {
    const file = `${dir}/${name}`;
    if (statSync(path.join(root, file)).isDirectory()) return testFiles(file);
    return file.endsWith('.ts') && /^test\/|\/__tests__\//.test(file) ? [file] : [];
  });

/** Every way to load supertest or superagent (a file inside them too) but `import type`, which is gone at run time. */
const CLIENT = String.raw`(?:supertest|superagent)(?:/[^'"\`]*)?`;
const LOADS = [
  new RegExp(String.raw`\b(?:import|export)\s+(?!type\b)[^;'"\`]*?\bfrom\s*(['"])${CLIENT}\1`, 'g'),
  new RegExp(String.raw`\bimport\s*(['"])${CLIENT}\1`, 'g'),
  new RegExp(String.raw`(?:(?<!\btypeof\s+)\bimport|\brequire|\brequireActual(?:\s*<[\s\S]{0,200}?>)?)\s*\(\s*(['"\`])${CLIENT}\1`, 'g'),
];

const REMEDY = 'use `request` or `withTestServer` from test/support/test-server.ts (a server that is not the app may listen on 127.0.0.1 by name)';

/** The calls to `listen` that do not name 127.0.0.1 in their own arguments (a callback's calls do not count). */
const listensAnywhere = (source: string): string[] =>
  [...source.matchAll(/\.listen\(/g)].flatMap(({ index }) => {
    let depth = 0;
    let own = '';
    for (const char of source.slice(index)) {
      if (char === ')') depth -= 1;
      if (depth <= 1) own += char;
      if (char === '(') depth += 1;
      if (depth === 0 && char === ')') break;
    }
    return /(['"`])127\.0\.0\.1\1/.test(own) ? [] : [own];
  });

const violations = (source: string, isHelper = false): string[] =>
  [...(isHelper ? [] : LOADS.flatMap((load) => [...source.matchAll(load)].map(([text]) => text))), ...listensAnywhere(source)].map(
    (text) => `${text}: ${REMEDY}`,
  );

const errorCode = (error: unknown): unknown => (error as NodeJS.ErrnoException).code;

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let ctx: TestContext | undefined;
  let port = 0;
  let other: Server | undefined;
  let app: Express;

  afterEach(async () => {
    await ctx?.dispose();
    ctx = undefined;
    const server = other;
    other = undefined;
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  const context = (): TestContext => {
    if (!ctx) throw new Error('No test context');
    return ctx;
  };

  given('a test context that is ready', async () => {
    ctx = createTestContext();
    await ctx.ready;
  });

  then(/^its server should listen on "(.*)"$/, (address: string) => {
    expect((context().server.address() as AddressInfo).address).toBe(address);
  });

  then(/^GET "(.*)" on it should answer (\d+)$/, async (url: string, status: string) => {
    expect((await request(context().server).get(url)).status).toBe(Number(status));
  });

  when('the context is disposed of', () => context().dispose());

  given('a test context that is disposed of straight away', async () => {
    ctx = createTestContext();
    await ctx.dispose();
  });

  then('its server should not listen', () => {
    expect(context().server.listening).toBe(false);
  });

  given('another program listening on 127.0.0.1', async () => {
    const server = createServer();
    other = server;
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  then(/^starting a test server on that program's port should fail with "(.*)"$/, async (code: string) => {
    const server = createHttpServer();
    const outcome = await listenOnLoopback(server, port).then(() => 'started', errorCode);
    server.close();
    expect(outcome).toBe(code);
  });

  given("an app of a test's own that answers with the address it was reached on", () => {
    app = express().get('/', (req, res) => {
      res.send(req.socket.localAddress);
    });
  });

  then(/^GET "(.*)" through a server of its own should answer "(.*)"$/, async (url: string, address: string) => {
    expect((await withTestServer(app, (agent) => agent.get(url))).text).toBe(address);
  });

  then('that server should be closed afterwards, also when the exchange fails', async () => {
    for (const fail of [false, true]) {
      let server: HttpServer | undefined;
      const exchange = withTestServer(app, async (agent) => {
        const sent = agent.get('/');
        server = (sent as unknown as { app: HttpServer }).app;
        expect(server.listening).toBe(true);
        await sent;
        if (fail) throw new Error('failed on purpose');
      });
      if (fail) await expect(exchange).rejects.toThrow('failed on purpose');
      else await exchange;
      expect(server?.listening).toBe(false);
    }
  });

  let connections: (string | undefined)[] = [];

  given("an app of a test's own that refuses every request with 401 without reading its body", () => {
    connections = [];
    app = express().use((req, res) => {
      connections.push(req.headers.connection);
      res.status(401).json({});
    });
  });

  then(/^a (\d+) MB body posted to it (\d+) times should be answered (\d+) each time$/, async (mb: string, times: string, status: string) => {
    const body = JSON.stringify({ pad: 'x'.repeat(Number(mb) * 1024 * 1024) });
    for (let i = 0; i < Number(times); i += 1) {
      const response = await withTestServer(app, (agent) => agent.post('/').set('Content-Type', 'application/json').send(body));
      expect(response.status).toBe(Number(status));
    }
    expect(connections).toHaveLength(Number(times));
  });

  then('each request should have asked to keep its connection open', () => {
    expect([...new Set(connections)]).toEqual(['keep-alive']);
  });

  let storeDir = '';

  given('a local object store directory and a pool that fails to close', () => {
    storeDir = mkdtempSync(path.join(tmpdir(), 'cl-objects-'));
    writeFileSync(path.join(storeDir, 'object'), 'x');
  });

  then(/^releasing them should fail with "(.*)"$/, async (message: string) => {
    const pool = { close: () => Promise.reject(new Error('pool did not close')) };
    await expect(releaseStores(pool, storeDir)).rejects.toThrow(message);
  });

  and('the directory should be gone', () => {
    const left = existsSync(storeDir);
    rmSync(storeDir, { recursive: true, force: true });
    expect(left).toBe(false);
  });

  then(/^a request to a server that is not listening should be refused with "(.*)"$/, (message: string) => {
    const server: HttpServer = createHttpServer();
    expect(() => request(server)).toThrow(message);
    expect(() => portOf(server)).toThrow(message);
  });

  then('no test file should reach supertest or listen except through 127.0.0.1', () => {
    const files = [...testFiles('src'), ...testFiles('test')];
    expect(files.length).toBeGreaterThan(300);
    expect(files).toContain(HELPER);
    const offenders = files.flatMap((file) =>
      violations(readFileSync(path.join(root, file), 'utf8'), file === HELPER).map((text) => `${file}: ${text}`),
    );
    expect(offenders).toEqual([]);
  });

  then(/^the test source "(.*)" should be reported as (a violation|fine)$/, (source: string, verdict: string) => {
    expect(violations(source)).toEqual(verdict === 'a violation' ? [expect.stringContaining(REMEDY)] : []);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'test-server.service.feature'))], [steps]);
