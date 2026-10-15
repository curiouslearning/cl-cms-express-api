import { sql } from 'drizzle-orm';
import type { Database } from './client';
import { runMigrations } from './migrate';
import { seedDatabase } from './seed';

/**
 * Returns a local database to the freshly migrated and seeded state: drops the `public` schema (every table, and
 * anything added by hand) and the migration journal (`drizzle`), recreates `public`, migrates and seeds. Works for
 * the database owner without superuser rights and without Docker. Callers check the URL is local first.
 */
export async function resetDatabase(db: Database): Promise<void> {
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`drop schema if exists public cascade`);
  await db.execute(sql`create schema public`);
  await runMigrations(db);
  await seedDatabase(db);
}
