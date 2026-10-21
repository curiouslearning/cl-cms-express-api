import { rmSync } from 'node:fs';
import path from 'node:path';
import { loadDatabaseConfig, loadObjectStoreConfig } from '@/config/env';
import { createPostgresLanguagesRepository, lockLanguageForShare } from '@/features/languages';
import {
  createPostgresPhonicsRepository,
  formatFtmReport,
  ftmSourceDir,
  PHONICS_OBJECT_PREFIXES,
  seedFtm,
} from '@/features/phonics';
import type { ObjectStore } from '@/shared/storage/object-store';
import { createConfiguredObjectStore, type ObjectStoreConfig } from '@/shared/storage/object-store-config';
import { isCloudSqlDatabase, openDatabase, type CloudSqlConnector, type Database } from './client';
import { deploymentOf as markedDeploymentOf, markDeployment } from './deployment';
import { assertLocalDatabase, describeDatabase, MIGRATIONS_ONLY } from './local';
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

/**
 * After a reset no row points to a phonics file, so the local store's phonics folders are removed too (other files,
 * such as content-item seed blobs, stay). A bucket is never touched: reset is for local databases.
 */
export function clearLocalPhonicsFiles(config: ObjectStoreConfig): string {
  if (config.driver === 'gcs') return `object store: the GCS bucket ${config.bucket} left as it is (db:reset never touches a bucket)`;
  for (const prefix of PHONICS_OBJECT_PREFIXES) rmSync(path.resolve(config.dir, prefix), { recursive: true, force: true });
  return `object store: removed the phonics files (${PHONICS_OBJECT_PREFIXES.map((p) => `${p}/`).join(', ')}) under ${config.dir}`;
}

export interface MigrateCommandDeps {
  migrate?: (db: Database) => Promise<void>;
  mark?: (db: Database, deployment: string) => Promise<void>;
}

/**
 * Applies pending migrations, then marks the database with CMS_DEPLOYMENT when it is set (spec 015 T004). Not
 * destructive, so not limited to local databases. A CMS_DEPLOYMENT with surrounding whitespace is refused before any
 * migration runs, as the API refuses it at start-up (it is never trimmed: " test" must not quietly become "test").
 */
export function migrateCommand({ migrate = runMigrations, mark = markDeployment }: MigrateCommandDeps = {}): DbCommand {
  return {
    local: false,
    objects: false,
    run: async ({ db, env }) => {
      const deployment = env['CMS_DEPLOYMENT'] ?? '';
      if (deployment !== deployment.trim()) {
        throw new Error(`CMS_DEPLOYMENT must not have surrounding whitespace (got "${deployment}"); nothing was migrated`);
      }
      await migrate(db);
      if (deployment === '') return undefined;
      await mark(db, deployment);
      return `marked as the deployment "${deployment}"`;
    },
  };
}

/** The named commands of `npm run db:<command>`. */
export const DB_COMMANDS: Record<string, DbCommand> = {
  migrate: migrateCommand(),
  /** Loads the fixtures (mock data); a second run changes nothing. */
  seed: { local: true, objects: false, run: ({ db }) => done(seedDatabase(db)) },
  /** Drops and recreates the schema, then migrates and seeds; clears the local phonics files. */
  reset: {
    local: true,
    objects: false,
    run: async ({ db, env }) => {
      // Read first: an invalid object store setting stops the reset before anything is dropped.
      const config = loadObjectStoreConfig(env);
      await resetDatabase(db);
      return clearLocalPhonicsFiles(config);
    },
  },
  /**
   * Loads the Feed the Monster English tiles, words and audio (FTM_SOURCE_DIR) into the local database and the
   * configured object store; a second run changes nothing (spec 009).
   */
  'seed:ftm': {
    local: true,
    objects: true,
    run: async ({ db, objects, env }) => {
      const languages = createPostgresLanguagesRepository(db);
      const report = await seedFtm({
        repository: createPostgresPhonicsRepository(db, { lockLanguage: lockLanguageForShare }),
        objects,
        languageExists: async (code) => (await languages.findByCode(code)) !== undefined,
        sourceDir: ftmSourceDir(env),
      });
      return formatFtmReport(report);
    },
  },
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
  /** The Cloud SQL connector (tests pass a fake; default: Google's, loaded only for a Cloud SQL target). */
  createConnector?: () => Promise<CloudSqlConnector>;
  /** Asks the connected database whether it is Cloud SQL (tests stub it; default: the `cloudsqlsuperuser` query). */
  isCloudSql?: (db: Database) => Promise<boolean>;
  /** Reads the database's deployment marker (tests stub it; default: `cms_deployment.marker`). */
  deploymentOf?: (db: Database) => Promise<string | null>;
}

/**
 * Runs `npm run db:<command>` against DATABASE_URL or, when CLOUD_SQL_CONNECTION_NAME is set, the Cloud SQL instance
 * through the connector (spec 013), whatever DATA_SOURCE says, and returns the one-line report. Local-only commands
 * refuse a database that is not on this machine. Throws with a message on failure.
 */
export async function runDbCommand(
  command: string,
  { source, commands = DB_COMMANDS, createConnector, isCloudSql = isCloudSqlDatabase, deploymentOf = markedDeploymentOf }: DbCommandOptions,
): Promise<string> {
  const entry = Object.hasOwn(commands, command) ? commands[command] : undefined;
  if (!entry) throw new Error(`usage: db <${Object.keys(commands).join('|')}> (got "${command}")`);
  const config = loadDatabaseConfig(source);
  if (entry.local) assertLocalDatabase(config, `db:${command}`);
  const objects = entry.objects ? await createConfiguredObjectStore(loadObjectStoreConfig(source)) : NO_OBJECTS;
  const database = await openDatabase({ ...config, poolMax: 1 }, createConnector ? { createConnector } : {});
  let detail: string | undefined;
  try {
    // The authoritative check, before any write: a proxy can make a Cloud SQL instance look local, on any port.
    if (entry.local && (await isCloudSql(database.db))) {
      throw new Error(`db:${command} refuses a Cloud SQL instance (${describeDatabase(config)}): ${MIGRATIONS_ONLY}`);
    }
    // A deployed database is marked (db:migrate, start-up): an SSH tunnel to it looks local, so ask the database.
    const deployment = entry.local ? await deploymentOf(database.db) : null;
    if (deployment !== null) {
      throw new Error(
        `db:${command} refuses a database marked as the deployment "${deployment}" (${describeDatabase(config)}): ${MIGRATIONS_ONLY}`,
      );
    }
    detail = await entry.run({ db: database.db, objects, env: source });
  } finally {
    await database.close();
  }
  return `db:${command}: done (${describeDatabase(config)})${detail ? `\n${detail}` : ''}`;
}
