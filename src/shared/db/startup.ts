import { DrizzleQueryError } from 'drizzle-orm';
import type { Database } from './client';
import { markDeployment } from './deployment';
import { describeDatabase, type DatabaseTarget } from './local';

const NETWORK_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTUNREACH', 'ECONNRESET']);

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  message?: unknown;
  cause?: unknown;
}

/**
 * The first `code` along the error and its causes (drizzle wraps driver errors in a query error). Checked by shape,
 * not `instanceof Error`: socket errors can come from another realm (e.g. under Jest).
 */
const findCode = (error: unknown): { code: string; message: string } | undefined => {
  let current: unknown = error;
  for (let depth = 0; typeof current === 'object' && current !== null && depth < 5; depth += 1) {
    const { code, message, cause } = current as ErrorLike;
    if (typeof code === 'string') return { code, message: typeof message === 'string' ? message : code };
    current = cause;
  }
  return undefined;
};

/** pg-pool's connect timeouts: a full pool that freed nothing in time, or a new connection that did not finish in time. */
const TIMEOUT_MESSAGES = new Set(['timeout exceeded when trying to connect', 'Connection terminated due to connection timeout']);

/** The first connect-timeout message along the error and its causes (these errors carry no `code`). */
const findTimeout = (error: unknown): string | undefined => {
  let current: unknown = error;
  for (let depth = 0; typeof current === 'object' && current !== null && depth < 5; depth += 1) {
    const { message, cause } = current as ErrorLike;
    if (typeof message === 'string' && TIMEOUT_MESSAGES.has(message)) return message;
    current = cause;
  }
  return undefined;
};

/**
 * A Postgres SQLSTATE: five digits or capital letters whose class starts with a digit or with F, H, P or X (the classes
 * of PostgreSQL's error codes). Node's system error codes start with E, some with five capital letters too (`EPERM`,
 * `EROFS`), and its own codes with `ERR_`, so neither is taken for one.
 */
const SQLSTATE = /^[0-9FHPX][0-9A-Z]{4}$/;

/**
 * Drizzle's query error, around every query that failed. drizzle-orm 0.45 never sets its name (it reads `Error`), so it
 * is known by its class, or by the name another copy of the class or a test gives it.
 */
const isQueryError = (value: object): boolean => value instanceof DrizzleQueryError || (value as ErrorLike).name === 'DrizzleQueryError';

/** Whether the error or one of its causes is drizzle's query error. */
const hasQueryError = (error: unknown): boolean => {
  let current: unknown = error;
  for (let depth = 0; typeof current === 'object' && current !== null && depth < 5; depth += 1) {
    if (isQueryError(current)) return true;
    current = (current as ErrorLike).cause;
  }
  return false;
};

/**
 * Whether a failure is the database's own, the kind `describeDatabaseError` explains: the error or one of its causes
 * carries a SQLSTATE `code` or one of the network codes, is pg-pool's connect timeout (no code, known by its message),
 * or is drizzle's query error (a connection closed while connecting has no code, but the query that met it failed).
 * Anything else (a file a db command could not write, an object store's refusal) is not the database's and keeps its
 * own message (Git Issue #152).
 */
export function isDatabaseFailure(error: unknown): boolean {
  const found = findCode(error);
  if (found !== undefined && (SQLSTATE.test(found.code) || NETWORK_CODES.has(found.code))) return true;
  return findTimeout(error) !== undefined || hasQueryError(error);
}

/**
 * One line that says what went wrong with the database at start-up and what to do, without the password.
 * The server logs it and exits instead of printing a stack trace.
 */
export function describeDatabaseError(error: unknown, database: DatabaseTarget | string): string {
  const found = findCode(error);
  const target = describeDatabase(database);
  const cloudSql = typeof database !== 'string' && 'cloudSql' in database ? database.cloudSql : undefined;
  const passwordFile = typeof database !== 'string' && 'url' in database ? database.passwordFile : undefined;
  const hostPort = cloudSql ? `Cloud SQL instance ${cloudSql.instanceConnectionName}` : target.replace(/^database .* on /, '');
  const timeout = findTimeout(error);
  if (timeout !== undefined) {
    return `${cloudSql ? hostPort : `Postgres at ${hostPort}`} did not answer within PG_POOL_CONNECT_TIMEOUT_MS; is it running and reachable, or is the pool (PG_POOL_MAX) busy? (${timeout})`;
  }
  switch (found?.code) {
    case '42P01':
      return `the database schema is missing; run "npm run db:migrate" (${target}: ${found.message})`;
    case '3D000':
      return `${found.message}; create it (env.README.md, "Local Postgres")`;
    case '28P01':
    case '28000':
      if (cloudSql) {
        return `Cloud SQL refused the IAM user ${cloudSql.user} on ${target} (${found.message}); is it a Cloud SQL IAM user with access to the database?`;
      }
      if (passwordFile !== undefined) {
        return `Postgres refused the user in DATABASE_URL with the password in DATABASE_PASSWORD_FILE (${passwordFile}) for ${target} (${found.message})`;
      }
      return `Postgres refused the credentials in DATABASE_URL for ${target} (${found.message})`;
    default:
      if (found && NETWORK_CODES.has(found.code)) {
        return cloudSql
          ? `cannot reach ${hostPort} (${found.code}); check CLOUD_SQL_CONNECTION_NAME and CLOUD_SQL_IP_TYPE`
          : `cannot reach Postgres at ${hostPort} (${found.code}); is it running? Check DATABASE_URL`;
      }
      return `database error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

export interface MarkDeploymentOptions {
  db: Database;
  /** CMS_DEPLOYMENT; unset = local development, nothing is marked. */
  deployment: string | undefined;
  logger: { warn: (message: string, fields?: Record<string, unknown>) => void };
  mark?: (db: Database, deployment: string) => Promise<void>;
}

/**
 * Start-up: marks the database with CMS_DEPLOYMENT (spec 015 T004), so the db scripts refuse to seed or reset it
 * however they reach it. A failure (e.g. a role that may not create the marker's schema) is a warning: serving goes
 * on, and `db:migrate` marks it too.
 */
export async function markDatabaseDeployment({
  db,
  deployment,
  logger,
  mark = markDeployment,
}: MarkDeploymentOptions): Promise<void> {
  if (deployment === undefined || deployment === '') return;
  try {
    await mark(db, deployment);
  } catch (error: unknown) {
    logger.warn('could not mark the database with its deployment', {
      deployment,
      err: error instanceof Error ? error.message : String(error),
    });
  }
}
