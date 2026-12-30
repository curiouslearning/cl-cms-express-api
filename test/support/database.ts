import { randomBytes } from 'node:crypto';
import { getTableName, is, sql, type SQL } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { createDatabase, type DatabaseHandle } from '@/shared/db/client';
import * as schema from '@/shared/db/schema';
import { seedDatabase } from '@/shared/db/seed';
import { scratchDatabasePrefix, TEST_DATABASE_ENV } from './database-env';

/**
 * A stalled Postgres (a loaded machine) must not fail the cleanup after a slow step and hide its cause; below
 * `testTimeout` in jest.db.config.ts, so a dead one is still reported as a connection error (Git Issue #192).
 */
export const TEST_CONNECT_TIMEOUT_MS = 30_000;

let handle: DatabaseHandle | undefined;

/** True inside `npm run test:db` (the global setup created a throwaway database). */
export const hasTestDatabase = (): boolean => process.env[TEST_DATABASE_ENV] !== undefined;

/** URL of this run's throwaway database. */
export function testDatabaseUrl(): string {
  const url = process.env[TEST_DATABASE_ENV];
  if (!url) throw new Error('No test database: run these scenarios with `npm run test:db`');
  return url;
}

/** The test file's pool to the throwaway database (closed after the file by db-setup.ts). */
export function testDatabase(): DatabaseHandle {
  handle ??= createDatabase({ url: testDatabaseUrl(), poolMax: 4, idleMs: 10_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS });
  return handle;
}

/** Every table of the aggregator, for truncation between scenarios. */
export const tableNames = (): string[] =>
  Object.values(schema).flatMap((value: unknown) => (is(value, PgTable) ? [getTableName(value)] : []));

/** Empties every table (restarting insertion order) and reseeds the fixtures: a fresh database per scenario. */
export async function resetTestDatabase(): Promise<void> {
  const { db } = testDatabase();
  const names = tableNames().map((name) => sql.identifier(name));
  await db.execute(sql`truncate table ${sql.join(names, sql`, `)} restart identity`);
  await seedDatabase(db);
}

export interface ScratchDatabase {
  url: string;
  name: string;
  drop: () => Promise<void>;
}

/** A second, empty database for scenarios that create or wipe a whole schema (the db scripts). */
export async function createScratchDatabase(): Promise<ScratchDatabase> {
  const adminUrl = process.env['DATABASE_URL'];
  if (!adminUrl) throw new Error('No DATABASE_URL: run these scenarios with `npm run test:db`');
  const runDatabase = new URL(testDatabaseUrl()).pathname.slice(1);
  const name = `${scratchDatabasePrefix(runDatabase)}${randomBytes(6).toString('hex')}_scratch`;
  const run = async (statement: SQL): Promise<void> => {
    const admin = createDatabase({ url: adminUrl, poolMax: 1, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS });
    try {
      await admin.db.execute(statement);
    } finally {
      await admin.close();
    }
  };
  await run(sql`create database ${sql.identifier(name)}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    name,
    drop: () => run(sql`drop database if exists ${sql.identifier(name)} with (force)`),
  };
}

export async function closeTestDatabase(): Promise<void> {
  await handle?.close();
  handle = undefined;
}

/**
 * How long `eventually` waits under `npm run test:db`: a stall of Postgres (27 s was seen) must not fail it, and it
 * stays below `testTimeout` in jest.db.config.ts, so the assertion's own error is reported (Git Issue #199).
 */
const EVENTUALLY_DB_WAIT_MS = 30_000;

/** Retries an assertion until it passes or the time is up (for effects the server applies asynchronously). */
export async function eventually(
  assertion: () => unknown,
  { timeoutMs = hasTestDatabase() ? EVENTUALLY_DB_WAIT_MS : 3_000, intervalMs = 50 }: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await assertion();
      return;
    } catch (error: unknown) {
      if (Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
}
