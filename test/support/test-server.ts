import { createServer, type Server } from 'node:http';
import type { Express } from 'express';
import supertest, { type Test } from 'supertest';

/**
 * Starts `server` on 127.0.0.1 only, on a free port unless one is named. Without the address Node binds every address,
 * and macOS then hands out a port another program already holds on 127.0.0.1: that program answers the requests
 * instead of the app (Git Issue #192).
 */
export function listenOnLoopback(server: Server, port = 0): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
}

/** Closes `server` and drops the connections still open on it, so a held request cannot keep the test file alive. */
export function stopServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
    server.closeAllConnections();
  });
}

/** The port of a test server; throws unless it listens on 127.0.0.1. */
export function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === 'string' || address.address !== '127.0.0.1') {
    throw new Error('The test server is not listening on 127.0.0.1: await ctx.ready first, or use withTestServer for an app of your own');
  }
  return address.port;
}

export type TestAgent = ReturnType<typeof supertest>;

/**
 * The tests' only way to supertest, which would start a server of its own, on every address, for a bare app.
 *
 * Requests ask to keep the connection, as browsers do. Otherwise Node closes it straight after the answer, and an
 * answer sent before a large body was read (a 401) is lost on macOS: the client, still writing, gets `ECONNRESET`.
 */
export function request(server: Server): TestAgent {
  portOf(server);
  const methods = Object.entries(supertest(server)) as [string, (url: string) => Test][];
  return Object.fromEntries(methods.map(([name, send]) => [name, (url: string) => send(url).set('Connection', 'keep-alive')])) as unknown as TestAgent;
}

/** Serves an app that has no test context on 127.0.0.1 while `use` runs. */
export async function withTestServer<T>(app: Express, use: (agent: TestAgent) => PromiseLike<T>): Promise<T> {
  const server = createServer(app);
  await listenOnLoopback(server);
  try {
    return await use(request(server));
  } finally {
    await stopServer(server);
  }
}
