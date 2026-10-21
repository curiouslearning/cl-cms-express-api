import type { Duplex } from 'node:stream';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Logger } from '@/shared/http/logging';

/** The query builder every Postgres repository receives. */
export type Database = NodePgDatabase;

/** Cloud SQL IP paths the connector can use (spec 013). */
export const CLOUD_SQL_IP_TYPES = ['PUBLIC', 'PRIVATE', 'PSC'] as const;
export type CloudSqlIpType = (typeof CLOUD_SQL_IP_TYPES)[number];

/** A Cloud SQL instance reached through the Cloud SQL Node.js connector with IAM database authentication. */
export interface CloudSqlTarget {
  /** `project:region:instance`. */
  instanceConnectionName: string;
  /** The IAM database user: the service account email without `.gserviceaccount.com`. */
  user: string;
  database: string;
  ipType: CloudSqlIpType;
}

/** Pool settings, from the PG_POOL_* variables (src/config/env.ts). */
export interface PoolSettings {
  /** Most connections the pool opens. */
  poolMax: number;
  /** How long an idle connection is kept before it is closed. */
  idleMs: number;
  /** How long opening a connection may take. */
  connectTimeoutMs: number;
}

/** A DATABASE_URL target (local development, the Cloud SQL Auth Proxy). */
export type UrlDatabaseConfig = PoolSettings & { url: string };
/** A Cloud SQL target (CLOUD_SQL_CONNECTION_NAME, DB_IAM_USER, DB_NAME; spec 013). */
export type CloudSqlDatabaseConfig = PoolSettings & { cloudSql: CloudSqlTarget };
/** Where the database is and how big the pool may grow. */
export type DatabaseConfig = UrlDatabaseConfig | CloudSqlDatabaseConfig;

/**
 * The part of `@google-cloud/cloud-sql-connector`'s `Connector` the API uses. Tests pass a fake: no test reaches
 * Google. `getOptions` resolves to driver options for `pg` (at least the socket factory `stream`).
 */
export interface CloudSqlConnector {
  getOptions: (options: {
    instanceConnectionName: string;
    authType: 'IAM';
    ipType: CloudSqlIpType;
  }) => Promise<{ stream: () => Duplex } & Partial<Pick<pg.PoolConfig, 'password' | 'ssl'>>>;
  close: () => void;
}

export interface DatabaseHandle {
  db: Database;
  /** Resolves when the database answers `select 1`; readiness uses it. */
  ping: () => Promise<void>;
  /** Closes every connection of the pool (and the Cloud SQL connector, if any). */
  close: () => Promise<void>;
}

export interface DatabaseDeps {
  logger?: Pick<Logger, 'warn'> | undefined;
}

export interface OpenDatabaseDeps extends DatabaseDeps {
  /** Creates the Cloud SQL connector (default: the real one, imported only when a Cloud SQL target is opened). */
  createConnector?: () => Promise<CloudSqlConnector>;
}

const poolOf = (settings: PoolSettings, extra: pg.PoolConfig): pg.Pool =>
  new pg.Pool({
    ...extra,
    max: settings.poolMax,
    idleTimeoutMillis: settings.idleMs,
    connectionTimeoutMillis: settings.connectTimeoutMs,
  });

const handleOf = (pool: pg.Pool, { logger }: DatabaseDeps, afterClose: () => void = () => undefined): DatabaseHandle => {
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
    close: async () => {
      try {
        await pool.end();
      } finally {
        afterClose();
      }
    },
  };
};

/**
 * True on a Cloud SQL for PostgreSQL instance, however it is reached (connector, Auth Proxy, any port, any user):
 * Cloud SQL always creates the role `cloudsqlsuperuser`, which a plain Postgres does not have.
 */
export async function isCloudSqlDatabase(db: Database): Promise<boolean> {
  const result = await db.execute<{ cloud_sql: boolean }>(
    sql`select exists(select 1 from pg_roles where rolname = 'cloudsqlsuperuser') as cloud_sql`,
  );
  return result.rows[0]?.cloud_sql === true;
}

/** One pool per process for a DATABASE_URL. Nothing connects until the first query. */
export function createDatabase(config: UrlDatabaseConfig, deps: DatabaseDeps = {}): DatabaseHandle {
  return handleOf(poolOf(config, { connectionString: config.url }), deps);
}

/** The real connector, adapted to the port. Loaded lazily: local development and tests never import it. */
const createGoogleConnector = async (): Promise<CloudSqlConnector> => {
  const { Connector, AuthTypes, IpAddressTypes } = await import('@google-cloud/cloud-sql-connector');
  const connector = new Connector();
  return {
    getOptions: ({ instanceConnectionName, ipType }) =>
      connector.getOptions({ instanceConnectionName, authType: AuthTypes.IAM, ipType: IpAddressTypes[ipType] }),
    close: () => {
      connector.close();
    },
  };
};

/**
 * Opens the database the configuration names: a DATABASE_URL pool as before, or a pool whose connections go through
 * the Cloud SQL connector as the IAM user (no password; the connector's ephemeral certificate carries the identity).
 * The connector fetches the instance's metadata here, so a wrong instance name or missing permission fails now.
 */
export async function openDatabase(
  config: DatabaseConfig,
  { createConnector = createGoogleConnector, ...deps }: OpenDatabaseDeps = {},
): Promise<DatabaseHandle> {
  if ('url' in config) return createDatabase(config, deps);
  const { instanceConnectionName, user, database, ipType } = config.cloudSql;
  const connector = await createConnector();
  try {
    const options = await connector.getOptions({ instanceConnectionName, authType: 'IAM', ipType });
    return handleOf(poolOf(config, { ...options, user, database }), deps, () => {
      connector.close();
    });
  } catch (error: unknown) {
    connector.close();
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cloud SQL connector could not open instance ${instanceConnectionName}: ${reason}`, { cause: error });
  }
}
