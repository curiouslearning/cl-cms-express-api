// Alias-free on purpose: the `test:db` global setup imports it without Jest's moduleNameMapper.
import path from 'node:path';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

/** Generated SQL migrations (`npm run db:generate`), relative to the working directory (the repository root). */
export const MIGRATIONS_FOLDER = 'drizzle';

/** Applies every pending migration in order; already applied ones are skipped (drizzle.__drizzle_migrations). */
export async function runMigrations(db: NodePgDatabase, folder: string = MIGRATIONS_FOLDER): Promise<void> {
  await migrate(db, { migrationsFolder: path.resolve(folder) });
}
