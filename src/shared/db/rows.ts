import type { PgInsertValue, PgTable } from 'drizzle-orm/pg-core';
import type { Database } from './client';

/** The one row a write with RETURNING produced; a missing row means the statement did not do what it must. */
export function single<T>(rows: T[], what: string): T {
  const [row] = rows;
  if (row === undefined) throw new Error(`Expected one ${what} row, got none`);
  return row;
}

/**
 * Seeding: inserts the rows whose key is not taken yet and leaves existing rows as they are, so running it twice
 * changes nothing. An empty list sends no statement (drizzle refuses `values([])`).
 */
export async function insertMissing<T extends PgTable>(db: Pick<Database, 'insert'>, table: T, rows: PgInsertValue<T>[]): Promise<void> {
  if (rows.length === 0) return;
  await db.insert(table).values(rows).onConflictDoNothing();
}

/** Postgres SQLSTATE for a unique-constraint violation. */
const UNIQUE_VIOLATION = '23505';

/**
 * True when `error` (or an error it wraps as `cause`, as drizzle does) is a unique-constraint violation, for writes
 * that report a taken key instead of failing.
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth += 1) {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * The name of the unique constraint `error` (or an error it wraps as `cause`) violated, or undefined when it is not a
 * unique violation or the driver did not say, for tables with more than one unique key (spec 040).
 */
export function uniqueViolationConstraint(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth += 1) {
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };
    if (code === UNIQUE_VIOLATION) return typeof constraint === 'string' ? constraint : undefined;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Ids per `IN` list, far below Postgres' 65,535 parameters. */
const CHUNK = 1000;

/** The items in parts of at most `CHUNK`, for reads by a list of ids that has no upper bound. */
export const inChunks = <T>(items: readonly T[]): T[][] =>
  Array.from({ length: Math.ceil(items.length / CHUNK) }, (_part, index) => items.slice(index * CHUNK, (index + 1) * CHUNK));
