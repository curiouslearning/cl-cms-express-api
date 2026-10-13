import { loadDatabaseConfig } from '@/config/env';
import { createDatabase, type Database } from './client';
import { assertLocalDatabaseUrl, describeDatabaseUrl } from './local';
import { runMigrations } from './migrate';
import { resetDatabase } from './reset';
import { seedDatabase } from './seed';

const COMMANDS = {
  /** Applies pending migrations. Not destructive, so not limited to local databases. */
  migrate: { local: false, run: (db: Database) => runMigrations(db) },
  /** Loads the fixtures (mock data); a second run changes nothing. */
  seed: { local: true, run: seedDatabase },
  /** Drops and recreates the schema, then migrates and seeds. */
  reset: { local: true, run: resetDatabase },
} as const;

type Command = keyof typeof COMMANDS;

const isCommand = (value: string): value is Command => Object.hasOwn(COMMANDS, value);

export interface DbCommandOptions {
  /** Where DATABASE_URL and the PG_POOL_* settings come from (the environment, filled from `.env`). */
  source: NodeJS.ProcessEnv;
}

/**
 * Runs `npm run db:<command>` against DATABASE_URL (whatever DATA_SOURCE says) and returns the one-line report.
 * Seed and reset refuse a database that is not on this machine. Throws with a message on failure.
 */
export async function runDbCommand(command: string, { source }: DbCommandOptions): Promise<string> {
  if (!isCommand(command)) throw new Error(`usage: db <${Object.keys(COMMANDS).join('|')}> (got "${command}")`);
  const { local, run } = COMMANDS[command];
  const config = loadDatabaseConfig(source);
  if (local) assertLocalDatabaseUrl(config.url, `db:${command}`);
  const database = createDatabase({ ...config, poolMax: 1 });
  try {
    await run(database.db);
  } finally {
    await database.close();
  }
  return `db:${command}: done (${describeDatabaseUrl(config.url)})`;
}
