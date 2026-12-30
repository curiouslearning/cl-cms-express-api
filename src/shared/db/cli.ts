import { rmSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { loadContentStoreConfig, loadDatabaseConfig, loadMigrateLockTimeout, loadObjectStoreConfig, loadPackLimits } from '@/config/env';
import { createPostgresRegistryWriter, LIBRARY_OBJECT_PREFIXES } from '@/features/library';
import { createPostgresLanguagesRepository, lockLanguageForShare } from '@/features/languages';
import {
  createPostgresPhonicsRepository,
  formatFtmReport,
  ftmSourceDir,
  PHONICS_OBJECT_PREFIXES,
  seedFtm,
} from '@/features/phonics';
import { assertContentKey } from '@/features/v2-format';
import { createLogger } from '@/shared/http/logging';
import type { ObjectStore } from '@/shared/storage/object-store';
import { createConfiguredObjectStore, type ObjectStoreConfig } from '@/shared/storage/object-store-config';
import { BACKFILL_PACKS_USAGE, runBackfillPacks } from './backfill-packs';
import { isCloudSqlDatabase, openDatabase, type CloudSqlConnector, type Database } from './client';
import { copyExportCommand, copyLoadCommand, copyVerifyCommand } from './copy-commands';
import { deploymentNameProblem, deploymentOf as markedDeploymentOf, markDeployment } from './deployment';
import { DB_EXIT, DbCommandError, exitCodeOf, outcomeOf } from './exit-codes';
import { assertLocalDatabase, describeDatabase, MIGRATIONS_ONLY } from './local';
import { MIGRATIONS_FOLDER, runMigrations } from './migrate';
import { resetDatabase } from './reset';
import { formatRollback, migrationStatus, rollbackMigrations, type MigrationStatus } from './rollback';
import { NO_MIGRATION, type RollbackTarget } from './rollback-plan';
import { REGISTER_LIBRARY_USAGE, runRegisterLibrary } from './register-library';
import { seedDatabase } from './seed';
import { describeDatabaseError, isDatabaseFailure } from './startup';

/** What a db command works with: the database, the configured object store and the environment it was run with. */
export interface DbCommandContext {
  db: Database;
  /** The object store OBJECT_STORE_DRIVER names (no seed blobs); only for commands that declare `objects: true`. */
  objects: ObjectStore;
  env: NodeJS.ProcessEnv;
  /** The command line after the command name (`db rollback --to 0011_apps` → `['--to', '0011_apps']`). */
  args: readonly string[];
}

export interface DbCommand {
  /** Refuse a database that is not on this machine. */
  local: boolean;
  /** Open the configured object store (otherwise touching `objects` is a programming error). */
  objects: boolean;
  /** Connections the command's pool may open (default 1; backfill-packs holds its lock on a second one). */
  connections?: number;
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
  const prefixes = [...PHONICS_OBJECT_PREFIXES, ...LIBRARY_OBJECT_PREFIXES];
  for (const prefix of prefixes) rmSync(path.resolve(config.dir, prefix), { recursive: true, force: true });
  return `object store: removed the phonics and library files (${prefixes.map((p) => `${p}/`).join(', ')}) under ${config.dir}`;
}

export interface MigrateCommandDeps {
  migrate?: (db: Database, options: { lockTimeoutMs: number }) => Promise<void>;
  mark?: (db: Database, deployment: string) => Promise<void>;
}

/**
 * Applies pending migrations, then marks the database with CMS_DEPLOYMENT when it is set (spec 015 T004). Not
 * destructive, so not limited to local databases. A CMS_DEPLOYMENT that is not a safe token (T015) is refused before any
 * migration runs, as the API refuses it at start-up (it is never trimmed: " test" must not quietly become "test").
 */
export function migrateCommand({
  migrate = (db, options) => runMigrations(db, MIGRATIONS_FOLDER, options),
  mark = markDeployment,
}: MigrateCommandDeps = {}): DbCommand {
  return {
    local: false,
    objects: false,
    run: async ({ db, env }) => {
      const deployment = env['CMS_DEPLOYMENT'] ?? '';
      // Checked before any migration runs: a name that cannot mark the database must not leave the schema forward.
      const problem = deployment === '' ? undefined : deploymentNameProblem(deployment);
      if (problem !== undefined) throw new Error(`${problem}; nothing was migrated`);
      await migrate(db, { lockTimeoutMs: loadMigrateLockTimeout(env) });
      if (deployment === '') return undefined;
      await mark(db, deployment);
      return `marked as the deployment "${deployment}"`;
    },
  };
}

type DeploymentOf = (db: Database) => Promise<string | null>;

/** `head:`, `applied:`, `pending:` and `deployment:` lines; `head:` is stable for scripts (contracts/rollback-cli.md). */
export function formatStatus(status: MigrationStatus, deployment: string | null): string {
  const unknown =
    status.unknown > 0
      ? `; ${String(status.unknown)} applied migration(s) are not in this image (a newer image applied them)`
      : '';
  return [
    `head: ${status.head}`,
    `applied: ${String(status.applied)} of ${String(status.known)} known to this image${unknown}`,
    `pending: ${status.pending.length > 0 ? status.pending.join(', ') : 'none'}`,
    `deployment: ${deployment ?? 'none'}`,
  ].join('\n');
}

export interface StatusCommandDeps {
  status?: (db: Database) => Promise<MigrationStatus>;
  deploymentOf?: DeploymentOf;
}

/** Read-only: where the schema is (spec 016). */
export function statusCommand({ status = migrationStatus, deploymentOf = markedDeploymentOf }: StatusCommandDeps = {}): DbCommand {
  return {
    local: false,
    objects: false,
    run: async ({ db }) => formatStatus(await status(db), await deploymentOf(db)),
  };
}

export const ROLLBACK_USAGE =
  'usage: db rollback (--to <tag|none> | --steps <n>) [--deployment <name>] [--allow-data-loss] [--dry-run]';

const rollbackFlags = z
  .object({
    to: z.string().min(1).optional(),
    steps: z
      .string()
      .regex(/^[1-9][0-9]*$/, '--steps takes a positive whole number')
      .transform(Number)
      .optional(),
    deployment: z.string().min(1, '--deployment takes the deployment name').optional(),
    'allow-data-loss': z.boolean().optional(),
    'dry-run': z.boolean().optional(),
  })
  .refine((flags) => (flags.to === undefined) !== (flags.steps === undefined), 'give exactly one of --to and --steps');

export interface RollbackFlags {
  target: RollbackTarget;
  deployment?: string;
  allowDataLoss: boolean;
  dryRun: boolean;
}

/** Parses the rollback flags; anything wrong is a usage error (2). */
export function parseRollbackArgs(args: readonly string[]): RollbackFlags {
  let values: unknown;
  try {
    values = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: false,
      options: {
        to: { type: 'string' },
        steps: { type: 'string' },
        deployment: { type: 'string' },
        'allow-data-loss': { type: 'boolean' },
        'dry-run': { type: 'boolean' },
      },
    }).values;
  } catch (error: unknown) {
    throw new DbCommandError(`${error instanceof Error ? error.message : String(error)}; ${ROLLBACK_USAGE}`, DB_EXIT.usage);
  }
  const parsed = rollbackFlags.safeParse(values);
  if (!parsed.success) {
    throw new DbCommandError(`${parsed.error.issues.map((issue) => issue.message).join('; ')}; ${ROLLBACK_USAGE}`, DB_EXIT.usage);
  }
  const flags = parsed.data;
  const target: RollbackTarget = flags.steps !== undefined ? { steps: flags.steps } : { to: flags.to ?? NO_MIGRATION };
  return {
    target,
    ...(flags.deployment !== undefined ? { deployment: flags.deployment } : {}),
    allowDataLoss: flags['allow-data-loss'] === true,
    dryRun: flags['dry-run'] === true,
  };
}

/**
 * A database marked as a deployment (spec 015) is rolled back only when `--deployment` names its marker; an unmarked
 * one refuses `--deployment` (the operator meant another database). Exit 5, before anything changes.
 */
export function confirmDeployment(marker: string | null, given: string | undefined): void {
  if (marker !== null && given === undefined) {
    throw new DbCommandError(
      `the database is marked as the deployment "${marker}": confirm with --deployment ${marker}; nothing was changed`,
      DB_EXIT.deployment,
    );
  }
  if (marker !== null && given !== marker) {
    throw new DbCommandError(
      `--deployment ${given ?? ''} does not match the database's marker "${marker}"; nothing was changed`,
      DB_EXIT.deployment,
    );
  }
  if (marker === null && given !== undefined) {
    throw new DbCommandError(
      `--deployment ${given} was given, but the database is not marked as a deployment (is this the right database?); nothing was changed`,
      DB_EXIT.deployment,
    );
  }
}

export interface RollbackCommandDeps {
  rollback?: typeof rollbackMigrations;
  deploymentOf?: DeploymentOf;
}

/**
 * Rolls the schema back (spec 016): `--to <tag|none>` or `--steps <n>`, in one transaction. Not local-only, like
 * migrate: a deploy rolls back the VM's database, behind `--deployment`.
 */
export function rollbackCommand({ rollback = rollbackMigrations, deploymentOf = markedDeploymentOf }: RollbackCommandDeps = {}): DbCommand {
  return {
    local: false,
    objects: false,
    run: async ({ db, args }) => {
      const flags = parseRollbackArgs(args);
      confirmDeployment(await deploymentOf(db), flags.deployment);
      const report = await rollback(db, { target: flags.target, allowDataLoss: flags.allowDataLoss, dryRun: flags.dryRun });
      return formatRollback(report);
    },
  };
}

export interface RegisterLibraryCommandDeps {
  status?: (db: Database) => Promise<MigrationStatus>;
  deploymentOf?: DeploymentOf;
}

/**
 * Registers the phonics rows that have no live `library_assets` row (spec 019 T025): the one-off catch-up for a
 * deployed database, so not local-only. Refuses (before any write) a wrong deployment (5) and a schema that is not at
 * this image's head (7). Not for the mock data source: the db commands always work on DATABASE_URL.
 */
export function registerLibraryCommand({ status = migrationStatus, deploymentOf = markedDeploymentOf }: RegisterLibraryCommandDeps = {}): DbCommand {
  return {
    local: false,
    objects: false,
    run: ({ db, args, env }) =>
      runRegisterLibrary(db, args, {
        describeError: (error) => describeDatabaseError(error, loadDatabaseConfig(env)),
        confirm: async (database, given) => {
          confirmDeployment(await deploymentOf(database), given);
        },
        assertAtHead: schemaAtHead(status, REGISTER_LIBRARY_USAGE),
      }),
  };
}

/**
 * Refuses a schema that is not at this image's head: 6 when the database has a migration this image does not know, 7
 * when one is pending (the one-off catch-up commands need the newest tables and columns).
 */
export const schemaAtHead =
  (status: (db: Database) => Promise<MigrationStatus>, usage: string) =>
  async (database: Database): Promise<void> => {
    const current = await status(database);
    if (current.head === 'unknown') {
      throw new DbCommandError('the database has a migration this image does not know (a newer image applied it); use that image', DB_EXIT.unknownMigration);
    }
    if (current.pending.length > 0 || current.head === 'none') {
      throw new DbCommandError(
        `the schema is not at head (head: ${current.head}; pending: ${current.pending.join(', ') || 'all'}); run migrate first; ${usage}`,
        DB_EXIT.notAtHead,
      );
    }
  };

export interface BackfillPacksCommandDeps {
  status?: (db: Database) => Promise<MigrationStatus>;
  deploymentOf?: DeploymentOf;
  /** The public content store (default: the one the configuration names, as the API opens it). */
  openContent?: (env: NodeJS.ProcessEnv) => Promise<ObjectStore>;
}

/**
 * Gives the content items uploaded before spec 028 their public pack, icon and pack values (spec 034, CLT-205): the
 * one-off catch-up for a deployed database and its buckets, so not local-only, guarded like register-library.
 */
export function backfillPacksCommand({
  status = migrationStatus,
  deploymentOf = markedDeploymentOf,
  openContent = (env) => createConfiguredObjectStore(loadContentStoreConfig(env), { assertKey: assertContentKey }),
}: BackfillPacksCommandDeps = {}): DbCommand {
  return {
    local: false,
    objects: true,
    connections: 2,
    run: ({ db, objects, env, args }) =>
      runBackfillPacks(db, args, objects, {
        confirm: async (database, given) => {
          confirmDeployment(await deploymentOf(database), given);
        },
        assertAtHead: schemaAtHead(status, BACKFILL_PACKS_USAGE),
        openContent: () => openContent(env),
        limits: () => loadPackLimits(env),
        logger: createLogger({ level: 'warn', write: (line) => process.stderr.write(`${line}\n`) }),
      }),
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
        repository: createPostgresPhonicsRepository(db, { lockLanguage: lockLanguageForShare, registry: createPostgresRegistryWriter() }),
        objects,
        languageExists: async (code) => (await languages.findByCode(code)) !== undefined,
        sourceDir: ftmSourceDir(env),
      });
      return formatFtmReport(report);
    },
  },
  /** Where the schema is: the head, applied and pending migrations, the deployment marker (spec 016). */
  status: statusCommand(),
  /** Rolls migrations back with their downs (spec 016; contracts/rollback-cli.md). */
  rollback: rollbackCommand(),
  /** Registers existing phonics rows that predate the library registry (spec 019 T025); idempotent. */
  'register-library': registerLibraryCommand(),
  /** Puts the packs and icons of items uploaded before spec 028 in the content store (spec 034); idempotent. */
  'backfill-packs': backfillPacksCommand(),
  /** Writes the moved content of this database and its stores into a bundle folder; reads only (spec 084). */
  'copy-export': copyExportCommand(),
  /** Loads a bundle into an empty database and its stores: a dry run unless --apply (spec 084). */
  'copy-load': copyLoadCommand({ confirm: confirmDeployment }),
  /** Compares this database and its stores with a bundle; exit 1 on any difference (spec 084). */
  'copy-verify': copyVerifyCommand(),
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
  /** The command line after the command name. */
  args?: readonly string[];
}

/**
 * Runs `npm run db:<command>` against DATABASE_URL or, when CLOUD_SQL_CONNECTION_NAME is set, the Cloud SQL instance
 * through the connector (spec 013), whatever DATA_SOURCE says, and returns the one-line report. Local-only commands
 * refuse a database that is not on this machine. Throws with a message on failure.
 */
export async function runDbCommand(
  command: string,
  {
    source,
    commands = DB_COMMANDS,
    createConnector,
    isCloudSql = isCloudSqlDatabase,
    deploymentOf = markedDeploymentOf,
    args = [],
  }: DbCommandOptions,
): Promise<string> {
  const entry = Object.hasOwn(commands, command) ? commands[command] : undefined;
  if (!entry) throw new DbCommandError(`usage: db <${Object.keys(commands).join('|')}> (got "${command}")`, DB_EXIT.usage);
  const config = loadDatabaseConfig(source);
  if (entry.local) assertLocalDatabase(config, `db:${command}`);
  const objects = entry.objects ? await createConfiguredObjectStore(loadObjectStoreConfig(source)) : NO_OBJECTS;
  const database = await openDatabase({ ...config, poolMax: entry.connections ?? 1 }, createConnector ? { createConnector } : {});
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
    detail = await entry.run({ db: database.db, objects, env: source, args });
  } finally {
    await database.close();
  }
  return `db:${command}: done (${describeDatabase(config)})${detail ? `\n${detail}` : ''}`;
}

export interface DbFailure {
  /** The one line for stderr: `db:<command>: failed|usage|refused: <reason>` (never a line break). */
  line: string;
  exitCode: number;
  /** More for the operator, for stdout (an irreversible migration's manual steps). */
  stdout?: string;
}

/** Any line breaks in a reason (a driver message, a SQL error with its context) become spaces. */
const oneLine = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, ' ').trim();

/**
 * How `node dist/db.js` reports a failure (spec 016): a DbCommandError keeps its message and exit code (2–6, or 1); the
 * database's own failure (`isDatabaseFailure`) gets the same one-line hint as the server's start-up, naming the target
 * but never a password; anything else, a file-system error included, keeps its message (Git Issue #152), with exit
 * code 1.
 */
export function describeFailure(command: string, error: unknown, source: NodeJS.ProcessEnv): DbFailure {
  const exitCode = exitCodeOf(error);
  if (error instanceof DbCommandError) {
    const outcome = outcomeOf(error);
    // The unknown-command message already starts with "usage:".
    const message = error.message.startsWith(`${outcome}: `) ? error.message.slice(outcome.length + 2) : error.message;
    return {
      line: `db:${command}: ${outcome}: ${oneLine(message)}`,
      exitCode,
      ...(error.details !== undefined ? { stdout: error.details } : {}),
    };
  }
  let target: ReturnType<typeof loadDatabaseConfig> | undefined;
  try {
    target = loadDatabaseConfig(source);
  } catch {
    target = undefined;
  }
  const message =
    target && isDatabaseFailure(error) ? describeDatabaseError(error, target) : error instanceof Error ? error.message : String(error);
  return { line: `db:${command}: failed: ${oneLine(message)}`, exitCode };
}
