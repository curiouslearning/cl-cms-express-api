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
export async function insertMissing<T extends PgTable>(db: Database, table: T, rows: PgInsertValue<T>[]): Promise<void> {
  if (rows.length === 0) return;
  await db.insert(table).values(rows).onConflictDoNothing();
}
