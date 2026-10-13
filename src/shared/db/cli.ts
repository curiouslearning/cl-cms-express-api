import { loadDatabaseConfig, loadObjectStoreConfig } from '@/config/env';
import type { ObjectStore } from '@/shared/storage/object-store';
import { createConfiguredObjectStore } from '@/shared/storage/object-store-config';
import { createDatabase, type Database } from './client';
import { assertLocalDatabaseUrl, describeDatabaseUrl } from './local';
import { runMigrations } from './migrate';
import { resetDatabase } from './reset';
import { seedDatabase } from './seed';

/** What a db command works with: the database, the configured object store and the environment it was run with. */
export interface DbCommandContext {
  db: Database;
  /** The object store OBJECT_STORE_DRIVER names (no seed blobs); only for commands that declare `objects: true`. */
  objects: ObjectStore;
  env: NodeJS.ProcessEnv;
}

export interface DbCommand {
  /** Refuse a database that is not on this machine. */
  local: boolean;
  /** Open the configured object store (otherwise touching `objects` is a programming error). */
  objects: boolean;
  /** Does the work; a returned string is appended to the report. */
  run: (context: DbCommandContext) => Promise<string | undefined>;
}

const done = async (work: Promise<void>): Promise<undefined> => {
  await work;
  return undefined;
};

/** The named commands of `npm run db:<command>`. */
export const DB_COMMANDS: Record<string, DbCommand> = {
  /** Applies pending migrations. Not destructive, so not limited to local databases. */
  migrate: { local: false, objects: false, run: ({ db }) => done(runMigrations(db)) },
  /** Loads the fixtures (mock data); a second run changes nothing. */
  seed: { local: true, objects: false, run: ({ db }) => done(seedDatabase(db)) },
  /** Drops and recreates the schema, then migrates and seeds. */
  reset: { local: true, objects: false, run: ({ db }) => done(resetDatabase(db)) },
};

/** Stands in for the object store of a command that did not ask for one. */
const NO_OBJECTS: ObjectStore = new Proxy({} as ObjectStore, {
  get: () => {
    throw new Error('This db command did not declare `objects: true`, so it has no object store');
  },
});

export interface DbCommandOptions {
  /** Where DATABASE_URL, the PG_POOL_* and the object store settings come from (the environment, filled from `.env`). */
  source: NodeJS.ProcessEnv;
  /** The command map (tests pass their own). */
  commands?: Record<string, DbCommand>;
}

/**
 * Runs `npm run db:<command>` against DATABASE_URL (whatever DATA_SOURCE says) and returns the one-line report.
 * Local-only commands refuse a database that is not on this machine. Throws with a message on failure.
 */
export async function runDbCommand(command: string, { source, commands = DB_COMMANDS }: DbCommandOptions): Promise<string> {
  const entry = Object.hasOwn(commands, command) ? commands[command] : undefined;
  if (!entry) throw new Error(`usage: db <${Object.keys(commands).join('|')}> (got "${command}")`);
  const config = loadDatabaseConfig(source);
  if (entry.local) assertLocalDatabaseUrl(config.url, `db:${command}`);
  const objects = entry.objects ? await createConfiguredObjectStore(loadObjectStoreConfig(source)) : NO_OBJECTS;
  const database = createDatabase({ ...config, poolMax: 1 });
  let detail: string | undefined;
  try {
    detail = await entry.run({ db: database.db, objects, env: source });
  } finally {
    await database.close();
  }
  return `db:${command}: done (${describeDatabaseUrl(config.url)})${detail ? `\n${detail}` : ''}`;
}
