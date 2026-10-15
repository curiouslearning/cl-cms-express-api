import { describeDatabaseUrl } from './local';

const NETWORK_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTUNREACH', 'ECONNRESET']);

interface ErrorLike {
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

/**
 * One line that says what went wrong with the database at start-up and what to do, without the password.
 * The server logs it and exits instead of printing a stack trace.
 */
export function describeDatabaseError(error: unknown, url: string): string {
  const found = findCode(error);
  const target = describeDatabaseUrl(url);
  const hostPort = target.replace(/^database .* on /, '');
  switch (found?.code) {
    case '42P01':
      return `the database schema is missing; run "npm run db:migrate" (${target}: ${found.message})`;
    case '3D000':
      return `${found.message}; create it (env.README.md, "Local Postgres")`;
    case '28P01':
    case '28000':
      return `Postgres refused the credentials in DATABASE_URL for ${target} (${found.message})`;
    default:
      if (found && NETWORK_CODES.has(found.code)) {
        return `cannot reach Postgres at ${hostPort} (${found.code}); is it running? Check DATABASE_URL`;
      }
      return `database error: ${error instanceof Error ? error.message : String(error)}`;
  }
}
