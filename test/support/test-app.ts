import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAppWithCms, startCms, type Mount, type RateLimits } from '@/app';
import type { McpConfig, McpRegistry } from '@/features/mcp';
import { SchemaFetchError, type SchemaFetcher } from '@/features/apps';
import { createGoogleKeyStore, type AuthProviderName } from '@/features/session';
import { MOCK_USER_HEADER, MOCK_USERS } from '@/features/users';
import { createMockRepositories, createRepositories, type Repositories } from '@/shared/data/repositories';
import { createLogger, type LogLevel } from '@/shared/http/logging';
import { createGcsObjectStore } from '@/shared/storage/gcs-object-store';
import { createLocalObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { createDatabase } from '@/shared/db/client';
import { hasTestDatabase, resetTestDatabase, TEST_CONNECT_TIMEOUT_MS, testDatabase, testDatabaseUrl } from './database';
import { createFakeKeyServer, FIREBASE_TEST_NOW, TEST_FIREBASE, type FakeKeyServer } from './firebase-tokens';
import { fakeGcsBucket } from './fake-gcs-bucket';
import { listenOnLoopback, request, stopServer } from './test-server';
import type { UsersById } from '@/shared/auth/auth';

export const TEST_ALLOWED_ORIGIN = 'https://cms.example.org';

/**
 * Stands in for the apps' own servers (contract v2 §4): the app's schema fetcher reads from here, never the network.
 * A URL nothing serves fails like an HTTP 404.
 */
export interface StubSchemaServer {
  serve: (url: string, schema: Record<string, unknown>) => void;
  fail: (url: string, reason: string) => void;
  /** Every URL the API asked for, in order. */
  requests: string[];
  fetcher: SchemaFetcher;
}

export function createStubSchemaServer(): StubSchemaServer {
  const answers = new Map<string, Record<string, unknown> | SchemaFetchError>();
  const requests: string[] = [];
  return {
    serve: (url, schema) => answers.set(url, structuredClone(schema)),
    fail: (url, reason) => answers.set(url, new SchemaFetchError(reason)),
    requests,
    fetcher: (url) => {
      requests.push(url);
      const answer = answers.get(url) ?? new SchemaFetchError('HTTP 404');
      return answer instanceof SchemaFetchError ? Promise.reject(answer) : Promise.resolve(structuredClone(answer));
    },
  };
}

export interface TestContext {
  /** The app's own HTTP server, on 127.0.0.1 only; it listens once `ready` has resolved (Git Issue #192). */
  server: Server;
  /** The MCP tool registry of this app (register probe tools, call tools without HTTP). */
  mcp: McpRegistry;
  /** The app's usersById port (spec 037-user-ids). */
  usersById: UsersById;
  /** What the apps "serve" at their schema URLs. */
  schemas: StubSchemaServer;
  repositories: Repositories;
  /** Start-up reconciliation and the server's start; await it before the first request. */
  ready: Promise<void>;
  /** Runs the start-up work again on the same data, as a restart of the server would (spec 017 start-up sync). */
  restart: () => Promise<void>;
  /** Every JSON log line the app wrote (nothing reaches stdout in tests). */
  logs: string[];
  /** Puts the app into the draining state (readiness → 503), as a shutdown would. */
  drain: () => void;
  /** Closes the server, then the context's own pool, then removes the local object store's directory. */
  dispose: () => Promise<void>;
  /** Google's key document as the Firebase verifier sees it (authProvider `firebase` only). */
  firebaseKeys: FakeKeyServer;
  /** The CDN purger the publish calls (spec 032): what it was asked to clear, and a switch to make it fail. */
  cdn: { purges: string[][]; fail: (message: string) => void };
}

/** The publish clock in API scenarios (spec 032): revisions start and finish at this instant. */
export const REVISIONS_TEST_NOW = new Date('2026-11-20T09:30:00.000Z');

/**
 * The object-store driver behind the app: `memory` (default), `local` (a fresh temporary directory) or `gcs` (the GCS
 * driver over an in-memory fake bucket).
 */
export type TestObjectStore = 'memory' | 'local' | 'gcs';

/** `application_name` of a context's own pool (`poolMax`), so `pg_stat_activity` can tell its connections apart (CLT-163). */
export const OWN_POOL_APPLICATION_NAME = 'cms-test-own-pool';

const ownPoolUrl = (): string => {
  const url = new URL(testDatabaseUrl());
  url.searchParams.set('application_name', OWN_POOL_APPLICATION_NAME);
  return url.toString();
};

export interface TestContextOptions {
  authProvider?: AuthProviderName;
  /** Honour `X-Mock-User` (default true; production-like apps turn it off). */
  testIdentityHeader?: boolean;
  /** Upload size limits in bytes (defaults: 200 MB file, 2 MB icon). */
  uploadLimits?: { file?: number; icon?: number; media?: number; tempRoot?: string };
  logLevel?: LogLevel;
  /** Defaults to off in tests, so scenarios are not throttled by accident. */
  rateLimits?: RateLimits;
  /** Extra readiness checks next to the object store (Postgres mode adds `database`). */
  readinessChecks?: Record<string, () => Promise<unknown>>;
  /** PUBLIC_API_BASE (default: unset, so public URLs use the request's origin). */
  publicApiBase?: string;
  objectStore?: TestObjectStore;
  /** Express `trust proxy` hop count (TRUST_PROXY; default 0). */
  trustProxy?: number;
  /** FIREBASE_TENANT_ID under authProvider `firebase` (default: none). */
  firebaseTenantId?: string | null;
  /** Mark the session cookie `Secure`, as production does (default: off). */
  secureCookies?: boolean;
  /** CMS_DEPLOYMENT=test: start-up adds the M23 test admins (default: off). */
  seedTestAllowlist?: boolean;
  /** Routers mounted next to the real ones, e.g. a probe behind the `token` guard. */
  extraMounts?: Mount[];
  /** REVIEWERS_ENABLED (default in tests: on, so the reviewer roles are covered; the server's default is off). */
  reviewersEnabled?: boolean;
  /** MCP_ENABLED and the MCP limits (default: on, 120 and 30). */
  mcp?: McpConfig;
  /** Postgres only: the app's own pool of this size on the throwaway database (PG_POOL_MAX), instead of the shared test pool. */
  poolMax?: number;
  /** MCP_UPSERT_CONCURRENCY and the wait for the gate (default: 1 and 15 s). */
  upsert?: { concurrency: number; waitMs?: number };
  /** PACK_MAX_FILES / PACK_MAX_BYTES (default 2000 files, 300 MiB). */
  packLimits?: { maxFiles?: number; maxBytes?: number };
  /** Stands in for the server's shutdown signal (spec 028, FR-017). */
  shutdownSignal?: AbortSignal;
}

/**
 * Builds a fully wired app backed by fresh repositories: in-memory mocks, or, under `npm run test:db`, Postgres on
 * the throwaway database, emptied and reseeded for this context (spec 008). Requests are anonymous unless they send
 * `X-Mock-User` (see `as`) or a session cookie.
 */
export function createTestContext({
  authProvider = 'mock',
  testIdentityHeader = true,
  uploadLimits,
  logLevel = 'info',
  rateLimits = { enabled: false, max: 0, authMax: 0 },
  readinessChecks = {},
  publicApiBase,
  objectStore = 'memory',
  trustProxy = 0,
  firebaseTenantId = null,
  secureCookies = false,
  seedTestAllowlist = false,
  extraMounts = [],
  mcp,
  poolMax,
  upsert,
  packLimits,
  shutdownSignal,
  reviewersEnabled = true,
}: TestContextOptions = {}): TestContext {
  const firebaseKeys = createFakeKeyServer();
  const firebase =
    authProvider === 'firebase'
      ? {
          config: { ...TEST_FIREBASE, tenantId: firebaseTenantId },
          keys: createGoogleKeyStore({ fetch: firebaseKeys.fetch, now: () => FIREBASE_TEST_NOW.getTime() }),
          now: () => FIREBASE_TEST_NOW,
        }
      : undefined;
  const logs: string[] = [];
  let draining = false;
  const purges: string[][] = [];
  let purgeFailure: string | undefined;
  const purger = {
    purge: (paths: readonly string[]): Promise<void> => {
      purges.push([...paths]);
      return purgeFailure === undefined ? Promise.resolve() : Promise.reject(new Error(purgeFailure));
    },
  };
  const onPostgres = hasTestDatabase();
  const schemas = createStubSchemaServer();
  const ownPool = onPostgres && poolMax !== undefined ? createDatabase({ url: ownPoolUrl(), poolMax, idleMs: 10_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS }) : undefined;
  const base = onPostgres ? createRepositories('postgres', { db: (ownPool ?? testDatabase()).db }) : createMockRepositories();
  const localDir = objectStore === 'local' ? mkdtempSync(path.join(tmpdir(), 'cl-objects-')) : undefined;
  const objects: ObjectStore =
    localDir !== undefined
      ? createLocalObjectStore(localDir)
      : objectStore === 'gcs'
        ? createGcsObjectStore(fakeGcsBucket(new Map(), {}))
        : base.objects;
  const repositories: Repositories = { ...base, objects };
  const logger = createLogger({ level: logLevel, write: (line) => logs.push(line) });
  const start = (): Promise<void> => startCms({ repositories, seedTestAllowlist, publicApiBase, logger });
  const { app, cms } = createAppWithCms({
    repositories,
    authProvider,
    firebase,
    testIdentity: testIdentityHeader ? { defaultEmail: null } : undefined,
    secureCookies,
    uploadLimits,
    logger,
    readiness: { isDraining: () => draining, checks: readinessChecks },
    rateLimits,
    cors: { allowedOrigins: [TEST_ALLOWED_ORIGIN], allowLocalhost: false },
    schemaFetcher: schemas.fetcher,
    publicApiBase,
    trustProxy,
    reviewersEnabled,
    ...(mcp ? { mcp } : {}),
    ...(upsert ? { libraryUpsert: upsert } : {}),
    ...(packLimits ? { packLimits } : {}),
    ...(shutdownSignal ? { shutdownSignal } : {}),
    revisions: { purger, now: () => new Date(REVISIONS_TEST_NOW) },
  }, { extraMounts });
  const server = createServer(app);
  const listening = listenOnLoopback(server);
  const started = (onPostgres ? resetTestDatabase() : Promise.resolve()).then(start);
  return {
    server,
    mcp: cms.mcp,
    usersById: cms.usersById,
    schemas,
    repositories,
    ready: Promise.all([started, listening]).then(() => undefined),
    restart: start,
    logs,
    firebaseKeys,
    cdn: {
      purges,
      fail: (message) => {
        purgeFailure = message;
      },
    },
    drain: () => {
      draining = true;
    },
    dispose: async () => {
      // Requests first, then what they use. The server listens a moment after it was asked to: closing it earlier would
      // leave it open.
      await listening.then(
        () => stopServer(server),
        () => undefined,
      );
      await releaseStores(ownPool, localDir);
    },
  };
}

/** Closes a context's own pool, then removes its local object store's directory. */
export async function releaseStores(pool: { close: () => Promise<void> } | undefined, localDir: string | undefined): Promise<void> {
  try {
    await pool?.close();
  } finally {
    if (localDir !== undefined) rmSync(localDir, { recursive: true, force: true });
  }
}

export type TestRole = keyof typeof MOCK_USERS;

/** Maps Gherkin wording ("an admin", "an editor", "a contributor") to a mock user. */
export const roleFromPhrase = (phrase: string): TestRole => {
  const role = phrase.replace(/^(an?|the)\s+/, '');
  if (role === 'admin' || role === 'editor' || role === 'contributor') return role;
  throw new Error(`Unknown role phrase "${phrase}"`);
};

/** A supertest agent whose requests are made as the given mock user. */
export function as(server: Server, role: TestRole) {
  const email = MOCK_USERS[role];
  const agent = request(server);
  return {
    get: (url: string) => agent.get(url).set(MOCK_USER_HEADER, email),
    post: (url: string) => agent.post(url).set(MOCK_USER_HEADER, email),
    patch: (url: string) => agent.patch(url).set(MOCK_USER_HEADER, email),
    delete: (url: string) => agent.delete(url).set(MOCK_USER_HEADER, email),
  };
}

/** Resolves a .feature file that sits next to the calling step file. */
export const featurePath = (dir: string, file: string): string => path.join(dir, file);
