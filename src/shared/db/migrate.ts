// Alias-free on purpose: the `test:db` global setup imports it without Jest's moduleNameMapper.
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

/** Generated SQL migrations (`npm run db:generate`), relative to the working directory (the repository root). */
export const MIGRATIONS_FOLDER = 'drizzle';

/**
 * The advisory lock `migrate` and `rollback` take for the length of their transaction (spec 016 T009): one waits for
 * the other, and each plans from what the other committed.
 */
export const MIGRATIONS_LOCK = sql`select pg_advisory_xact_lock(hashtext('cms.migrations'))`;

/**
 * Applies every pending migration in order; already applied ones are skipped (drizzle.__drizzle_migrations). Runs in
 * one transaction holding MIGRATIONS_LOCK; Drizzle's own transaction becomes a savepoint inside it.
 */
export async function runMigrations(db: NodePgDatabase, folder: string = MIGRATIONS_FOLDER): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(MIGRATIONS_LOCK);
    // A transaction has everything Drizzle's migrator uses (its dialect and session) but not the pool (`$client`),
    // which the migrator never touches; the cast only drops that member from the type.
    await migrate(tx as unknown as NodePgDatabase, { migrationsFolder: path.resolve(folder) });
  });
}
