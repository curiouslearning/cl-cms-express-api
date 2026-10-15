import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Logger } from '@/shared/http/logging';

/** The query builder every Postgres repository receives. */
export type Database = NodePgDatabase;

/** Connection settings, from DATABASE_URL and the PG_POOL_* variables (src/config/env.ts). */
export interface DatabaseConfig {
  url: string;
  /** Most connections the pool opens. */
  poolMax: number;
  /** How long an idle connection is kept before it is closed. */
  idleMs: number;
  /** How long opening a connection may take. */
  connectTimeoutMs: number;
}

export interface DatabaseHandle {
  db: Database;
  /** Resolves when the database answers `select 1`; readiness uses it. */
  ping: () => Promise<void>;
  /** Closes every connection of the pool. */
  close: () => Promise<void>;
}

export interface DatabaseDeps {
  logger?: Pick<Logger, 'warn'> | undefined;
}

/** One pool per process. Nothing connects until the first query. */
export function createDatabase(config: DatabaseConfig, { logger }: DatabaseDeps = {}): DatabaseHandle {
  const pool = new pg.Pool({
    connectionString: config.url,
    max: config.poolMax,
    idleTimeoutMillis: config.idleMs,
    connectionTimeoutMillis: config.connectTimeoutMs,
  });
  // An idle connection the server drops (restart, stop, terminate) is reported here. Without a listener the
  // pool's 'error' event would crash the process; the pool replaces the connection on the next query.
  pool.on('error', (error) => {
    logger?.warn('idle database connection failed', { err: error.message });
  });
  const db = drizzle({ client: pool });
  return {
    db,
    ping: async () => {
      await db.execute(sql`select 1`);
    },
    close: () => pool.end(),
  };
}
