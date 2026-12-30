// Alias-free on purpose: the `test:db` global setup imports it without Jest's moduleNameMapper.
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { NodePgClient } from 'drizzle-orm/node-postgres/session';
import pg from 'pg';
import { DB_EXIT, DbCommandError } from './exit-codes';

/** Generated SQL migrations (`npm run db:generate`), relative to the working directory (the repository root). */
export const MIGRATIONS_FOLDER = 'drizzle';

/**
 * How long a migration waits for a lock another query holds before it gives up (Git Issue #200). While it waits, every
 * later write on that table queues behind it. MIGRATE_LOCK_TIMEOUT_MS overrides it for `db:migrate`.
 */
export const DEFAULT_MIGRATE_LOCK_TIMEOUT_MS = 5000;

/** Postgres's lock_not_available: `lock_timeout` ran out. Drizzle wraps the driver's error, keeping it as the cause. */
const isLockTimeout = (error: unknown): boolean =>
  error instanceof Error && ((error as { code?: unknown }).code === '55P03' || isLockTimeout(error.cause));

/**
 * The advisory lock `rollback` takes for the length of its transaction (spec 016 T009). `migrate` takes the same key at
 * session level (MIGRATIONS_SESSION_LOCK): transaction and session advisory locks on one key conflict, so one waits for
 * the other, and each plans from what the other committed.
 */
export const MIGRATIONS_LOCK = sql`select pg_advisory_xact_lock(hashtext('cms.migrations'))`;
const MIGRATIONS_SESSION_LOCK = sql`select pg_advisory_lock(hashtext('cms.migrations'))`;
const MIGRATIONS_SESSION_UNLOCK = sql`select pg_advisory_unlock(hashtext('cms.migrations'))`;

/** The node-postgres client behind a Drizzle database (`$client` is set at runtime but not part of the type). */
function clientOf(db: NodePgDatabase): NodePgClient {
  const client = (db as NodePgDatabase & { $client?: NodePgClient }).$client;
  if (client === undefined) throw new Error('runMigrations needs a node-postgres database (drizzle(pool or client))');
  return client;
}

/**
 * Applies every pending migration in order; already applied ones are skipped (drizzle.__drizzle_migrations). On one
 * dedicated connection: takes the migrations lock at session level, runs Drizzle's migrator there (its single
 * transaction: a failing migration rolls back every migration of this run) and unlocks in `finally`. No transaction
 * wraps the migrator, so it never sends a nested BEGIN (spec 016 T016). Once it has the migrations lock, a statement
 * waits at most `lockTimeoutMs` for any other lock (Git Issue #200).
 */
export async function runMigrations(
  db: NodePgDatabase,
  folder: string = MIGRATIONS_FOLDER,
  { lockTimeoutMs = DEFAULT_MIGRATE_LOCK_TIMEOUT_MS }: { lockTimeoutMs?: number } = {},
): Promise<void> {
  const client = clientOf(db);
  // A pool hands out one connection for the whole run: the session lock belongs to the connection that took it.
  const connection = client instanceof pg.Pool ? await client.connect() : client;
  // `destroy`: close the connection instead of returning it to the pool.
  const release = (destroy = false): void => {
    if (connection !== client) (connection as pg.PoolClient).release(destroy);
  };
  const session = drizzle({ client: connection });
  try {
    await session.execute(MIGRATIONS_SESSION_LOCK);
  } catch (error: unknown) {
    release(true);
    throw error;
  }
  try {
    // After the migrations lock: waiting for another migrate or rollback is meant, and is not cut short.
    await session.execute(sql`select set_config('lock_timeout', ${String(lockTimeoutMs)}, false)`);
    await migrate(session, { migrationsFolder: path.resolve(folder) });
  } catch (error: unknown) {
    if (!isLockTimeout(error)) throw error;
    throw new DbCommandError(
      `gave up after ${String(lockTimeoutMs)} ms waiting for a database lock another query holds; the migrations were rolled back. Run db:migrate again once that query has finished, or set MIGRATE_LOCK_TIMEOUT_MS to wait longer`,
      DB_EXIT.failed,
    );
  } finally {
    try {
      await session.execute(sql`reset lock_timeout`);
      await session.execute(MIGRATIONS_SESSION_UNLOCK);
      release();
    } catch {
      // Could not unlock: drop the connection rather than return it to the pool still holding the lock (closing a
      // session releases its advisory locks).
      release(true);
    }
  }
}
