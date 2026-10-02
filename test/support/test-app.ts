import path from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { createApp, startCms, type RateLimits } from '@/app';
import type { AuthProviderName } from '@/features/session';
import { MOCK_USER_HEADER, MOCK_USERS } from '@/features/users';
import { createMockRepositories, type Repositories } from '@/shared/data/repositories';
import { createDb, type DbHandle } from '@/shared/db/client';
import { createLogger, type LogLevel } from '@/shared/http/logging';

export const MIGRATIONS_DIR = path.resolve(__dirname, '../../drizzle');

export const TEST_ALLOWED_ORIGIN = 'https://cms.example.org';

export interface TestContext {
  app: Express;
  handle: DbHandle;
  repositories: Repositories;
  /** Start-up reconciliation; await it before the first request. */
  ready: Promise<void>;
  /** Every JSON log line the app wrote (nothing reaches stdout in tests). */
  logs: string[];
  /** Puts the app into the draining state (readiness → 503), as a shutdown would. */
  drain: () => void;
}

export interface TestContextOptions {
  authProvider?: AuthProviderName;
  /** Honour `X-Mock-User` (default true; production-like apps turn it off). */
  testIdentityHeader?: boolean;
  /** Upload size limits in bytes (defaults: 200 MB file, 2 MB icon). */
  uploadLimits?: { file?: number; icon?: number; tempRoot?: string };
  logLevel?: LogLevel;
  /** Defaults to off in tests, so scenarios are not throttled by accident. */
  rateLimits?: RateLimits;
}

/**
 * Builds a fully wired app backed by a fresh, migrated in-memory database and fresh mock
 * repositories. Requests are anonymous unless they send `X-Mock-User` (see `as`) or a session cookie.
 */
export function createTestContext({
  authProvider = 'mock',
  testIdentityHeader = true,
  uploadLimits,
  logLevel = 'info',
  rateLimits = { enabled: false, max: 0, authMax: 0 },
}: TestContextOptions = {}): TestContext {
  const logs: string[] = [];
  let draining = false;
  const handle = createDb(':memory:', MIGRATIONS_DIR);
  const repositories = createMockRepositories();
  const app = createApp({
    db: handle.db,
    repositories,
    authProvider,
    testIdentity: testIdentityHeader ? { defaultEmail: null } : undefined,
    secureCookies: false,
    uploadLimits,
    logger: createLogger({ level: logLevel, write: (line) => logs.push(line) }),
    readiness: { isDraining: () => draining },
    rateLimits,
    cors: { allowedOrigins: [TEST_ALLOWED_ORIGIN], allowLocalhost: false },
  });
  return {
    app,
    handle,
    repositories,
    ready: startCms({ repositories }),
    logs,
    drain: () => {
      draining = true;
    },
  };
}

export type TestRole = keyof typeof MOCK_USERS;

/** Maps Gherkin wording ("an admin", "an editor", "a contributor") to a mock user. */
export const roleFromPhrase = (phrase: string): TestRole => {
  const role = phrase.replace(/^(an?|the)\s+/, '');
  if (role === 'admin' || role === 'editor' || role === 'contributor') return role;
  throw new Error(`Unknown role phrase "${phrase}"`);
};

/** A supertest agent whose requests are made as the given mock user. */
export function as(app: Express, role: TestRole) {
  const email = MOCK_USERS[role];
  const agent = request(app);
  return {
    get: (url: string) => agent.get(url).set(MOCK_USER_HEADER, email),
    post: (url: string) => agent.post(url).set(MOCK_USER_HEADER, email),
    patch: (url: string) => agent.patch(url).set(MOCK_USER_HEADER, email),
    delete: (url: string) => agent.delete(url).set(MOCK_USER_HEADER, email),
  };
}

/** Resolves a .feature file that sits next to the calling step file. */
export const featurePath = (dir: string, file: string): string => path.join(dir, file);
