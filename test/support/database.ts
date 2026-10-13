import { createDatabase, type DatabaseHandle } from '@/shared/db/client';
import { TEST_DATABASE_ENV } from './database-env';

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
  handle ??= createDatabase({ url: testDatabaseUrl(), poolMax: 4, idleMs: 10_000, connectTimeoutMs: 5_000 });
  return handle;
}

export async function closeTestDatabase(): Promise<void> {
  await handle?.close();
  handle = undefined;
}

/** Retries an assertion until it passes or the time is up (for effects the server applies asynchronously). */
export async function eventually(
  assertion: () => unknown,
  { timeoutMs = 3_000, intervalMs = 50 }: { timeoutMs?: number; intervalMs?: number } = {},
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
