import { parseArgs } from 'node:util';
import { z } from 'zod';
import { loadContentStoreConfig, loadObjectStoreConfig, loadPublicApiBase } from '@/config/env';
import { assertContentKey } from '@/features/v2-format';
import type { ObjectStore } from '@/shared/storage/object-store';
import { createConfiguredObjectStore } from '@/shared/storage/object-store-config';
import type { Database } from './client';
import { exportContent, formatExportReport } from './copy/export';
import { formatLoadReport, loadContent } from './copy/load';
import { describeStoreConfig, type BucketFlags, type Stores } from './copy/stores';
import type { CopyTables } from './copy/tables';
import { createPostgresCopyTables } from './copy/tables.postgres';
import { verifyContent } from './copy/verify';
import { deploymentOf as markedDeploymentOf } from './deployment';
import { DB_EXIT, DbCommandError } from './exit-codes';
import { migrationStatus, type MigrationStatus } from './rollback';
import { UNKNOWN_MIGRATION } from './rollback-plan';

/**
 * `db copy-export`, `db copy-load` and `db copy-verify` (spec 084, contracts/copy-cli.md): flags and wiring only; the
 * work is in `./copy/`. None is local-only: the export runs against test and the load against prod. The load's guards
 * (dry run by default, `--deployment`, the source's own deployment, the schema head, an empty target) are in
 * `copy/load.ts`. The command interface is structural here, so this file does not import `cli.ts` (which imports it).
 */

export const COPY_EXPORT_USAGE = 'usage: db copy-export --out <dir> [--exclude-language <code>]... [--allow-missing] [--api-base <url>]';
export const COPY_LOAD_USAGE =
  'usage: db copy-load --bundle <dir> [--apply] [--deployment <name>] [--uploads-bucket <name>] [--content-bucket <name>] [--api-base <url>]';
export const COPY_VERIFY_USAGE = 'usage: db copy-verify --bundle <dir> [--api-base <url>]';

type Options = NonNullable<NonNullable<Parameters<typeof parseArgs>[0]>['options']>;

/** `parseArgs` + Zod; anything wrong is a usage error (2) carrying the usage line. */
function parseFlags<T>(args: readonly string[], options: Options, schema: z.ZodType<T>, usage: string): T {
  let values: unknown;
  try {
    values = parseArgs({ args: [...args], strict: true, allowPositionals: false, options }).values;
  } catch (error: unknown) {
    throw new DbCommandError(`${error instanceof Error ? error.message : String(error)}; ${usage}`, DB_EXIT.usage);
  }
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    throw new DbCommandError(`${parsed.error.issues.map((issue) => issue.message).join('; ')}; ${usage}`, DB_EXIT.usage);
  }
  return parsed.data;
}

/** A URL as it may be shown: any user name and password replaced by `***` (third review of #108). */
const withoutUserInfo = (value: string): string => value.replace(/^([^:/?#]*:\/\/)[^/?#]*@/, '$1***@');

/**
 * `--api-base <url>` (Git Issue #105, finding (a)): checked and normalised as PUBLIC_API_BASE is (an absolute http(s)
 * URL without query, fragment, user name or password, trailing slashes removed). A usage error (2) otherwise, which
 * never shows a user name or password.
 */
function apiBaseFlag(value: string | undefined, usage: string): { apiBase?: string } {
  if (value === undefined) return {};
  let apiBase: string | undefined;
  try {
    apiBase = loadPublicApiBase({ PUBLIC_API_BASE: value });
  } catch {
    throw new DbCommandError(
      `--api-base must be an absolute http(s) URL without query, fragment, user name or password, e.g. https://cms-api.example.org (got ${JSON.stringify(withoutUserInfo(value))}); ${usage}`,
      DB_EXIT.usage,
    );
  }
  if (apiBase === undefined) throw new DbCommandError(`--api-base takes the API's base URL; ${usage}`, DB_EXIT.usage);
  return { apiBase };
}

const apiBaseOption = { 'api-base': { type: 'string' } } as const;

const folder = (flag: string) => z.string({ error: `${flag} <dir> is required` }).min(1, `${flag} takes a folder`);

export interface CopyExportFlags {
  out: string;
  excludeLanguages: string[];
  allowMissing: boolean;
  apiBase?: string;
}

export function parseCopyExportArgs(args: readonly string[]): CopyExportFlags {
  const flags = parseFlags(
    args,
    { out: { type: 'string' }, 'exclude-language': { type: 'string', multiple: true }, 'allow-missing': { type: 'boolean' }, ...apiBaseOption },
    z.object({
      out: folder('--out'),
      'exclude-language': z.array(z.string().min(1, '--exclude-language takes a language code')).optional(),
      'allow-missing': z.boolean().optional(),
      'api-base': z.string().optional(),
    }),
    COPY_EXPORT_USAGE,
  );
  return {
    out: flags.out,
    excludeLanguages: flags['exclude-language'] ?? [],
    allowMissing: flags['allow-missing'] === true,
    ...apiBaseFlag(flags['api-base'], COPY_EXPORT_USAGE),
  };
}

export interface CopyLoadFlags {
  bundle: string;
  apply: boolean;
  deployment?: string;
  /** `--uploads-bucket` and `--content-bucket` (Git Issue #105, finding (b)). */
  buckets: BucketFlags;
  apiBase?: string;
}

export function parseCopyLoadArgs(args: readonly string[]): CopyLoadFlags {
  const flags = parseFlags(
    args,
    {
      bundle: { type: 'string' },
      apply: { type: 'boolean' },
      deployment: { type: 'string' },
      'uploads-bucket': { type: 'string' },
      'content-bucket': { type: 'string' },
      ...apiBaseOption,
    },
    z.object({
      bundle: folder('--bundle'),
      apply: z.boolean().optional(),
      deployment: z.string().min(1, '--deployment takes the deployment name').optional(),
      'uploads-bucket': z.string().min(1, '--uploads-bucket takes the bucket name').optional(),
      'content-bucket': z.string().min(1, '--content-bucket takes the bucket name').optional(),
      'api-base': z.string().optional(),
    }),
    COPY_LOAD_USAGE,
  );
  const uploads = flags['uploads-bucket'];
  const content = flags['content-bucket'];
  return {
    bundle: flags.bundle,
    apply: flags.apply === true,
    ...(flags.deployment !== undefined ? { deployment: flags.deployment } : {}),
    buckets: { ...(uploads !== undefined ? { uploads } : {}), ...(content !== undefined ? { content } : {}) },
    ...apiBaseFlag(flags['api-base'], COPY_LOAD_USAGE),
  };
}

export function parseCopyVerifyArgs(args: readonly string[]): { bundle: string; apiBase?: string } {
  const flags = parseFlags(
    args,
    { bundle: { type: 'string' }, ...apiBaseOption },
    z.object({ bundle: folder('--bundle'), 'api-base': z.string().optional() }),
    COPY_VERIFY_USAGE,
  );
  return { bundle: flags.bundle, ...apiBaseFlag(flags['api-base'], COPY_VERIFY_USAGE) };
}

/** The API base: `--api-base`, else PUBLIC_API_BASE of the settings the command runs with. */
const apiBaseOf = (flag: string | undefined, env: NodeJS.ProcessEnv): string | undefined => flag ?? loadPublicApiBase(env);

/** What the head and marker queries need: a database or a transaction (the export's read snapshot). */
type SqlExecutor = Pick<Database, 'execute'>;

/** What a copy command runs with (the db command context of `cli.ts`, structurally). */
export interface CopyCommandContext {
  db: Database;
  objects: ObjectStore;
  env: NodeJS.ProcessEnv;
  args: readonly string[];
}

export interface CopyCommand {
  local: false;
  objects: true;
  run: (context: CopyCommandContext) => Promise<string | undefined>;
}

export interface CopyCommandDeps {
  /** The copy port over the database (default: Postgres). */
  tablesFor?: (db: Database) => CopyTables;
  status?: (db: SqlExecutor) => Promise<MigrationStatus>;
  deploymentOf?: (db: SqlExecutor) => Promise<string | null>;
  /** The `--deployment` check of the db commands (`confirmDeployment` in `cli.ts`). */
  confirm?: (marker: string | null, given: string | undefined) => void;
  /** The public content store (default: the one the configuration names, as the API and backfill-packs open it). */
  openContent?: (env: NodeJS.ProcessEnv) => Promise<ObjectStore>;
  /** The two stores as the configuration names them (default: the uploads and content store settings). */
  storesOf?: (env: NodeJS.ProcessEnv) => Stores;
  now?: () => Date;
}

const defaults = {
  tablesFor: createPostgresCopyTables,
  status: migrationStatus,
  deploymentOf: markedDeploymentOf,
  confirm: (): void => {
    throw new Error('copy-load needs the --deployment check (cli.ts passes confirmDeployment)');
  },
  openContent: (env: NodeJS.ProcessEnv) => createConfiguredObjectStore(loadContentStoreConfig(env), { assertKey: assertContentKey }),
  storesOf: (env: NodeJS.ProcessEnv): Stores => ({
    uploads: describeStoreConfig(loadObjectStoreConfig(env)),
    content: describeStoreConfig(loadContentStoreConfig(env)),
  }),
  now: () => new Date(),
};

/** This image's head, or a refusal: 6 when the database has a migration this image does not know, 7 when one is pending. */
async function headOf(status: (db: SqlExecutor) => Promise<MigrationStatus>, db: SqlExecutor): Promise<string> {
  const current = await status(db);
  if (current.head === UNKNOWN_MIGRATION) {
    throw new DbCommandError('the database has a migration this image does not know (a newer image applied it); use that image', DB_EXIT.unknownMigration);
  }
  if (current.pending.length > 0 || current.head === 'none') {
    throw new DbCommandError(`the schema is not at head (head: ${current.head}; pending: ${current.pending.join(', ') || 'all'}); run migrate first`, DB_EXIT.notAtHead);
  }
  return current.head;
}

/** `copy-export`: reads only. */
export function copyExportCommand(deps: CopyCommandDeps = {}): CopyCommand {
  const { tablesFor, status, deploymentOf, openContent, storesOf, now } = { ...defaults, ...deps };
  return {
    local: false,
    objects: true,
    run: async ({ db, objects, env, args }) => {
      const flags = parseCopyExportArgs(args);
      const report = await exportContent({
        tables: tablesFor(db),
        uploads: objects,
        content: await openContent(env),
        stores: storesOf(env),
        apiBase: apiBaseOf(flags.apiBase, env),
        outDir: flags.out,
        excludeLanguages: flags.excludeLanguages,
        allowMissing: flags.allowMissing,
        // Read inside the export's read snapshot, so they describe the same moment as the rows (review of #106).
        source: async (sql) => ({ head: await headOf(status, sql), deployment: await deploymentOf(sql) }),
        now,
      });
      return formatExportReport(report);
    },
  };
}

/** `copy-load`: a dry run unless `--apply`. */
export function copyLoadCommand(deps: CopyCommandDeps = {}): CopyCommand {
  const { tablesFor, status, deploymentOf, confirm, openContent, storesOf } = { ...defaults, ...deps };
  return {
    local: false,
    objects: true,
    run: async ({ db, objects, env, args }) => {
      const flags = parseCopyLoadArgs(args);
      // The marker first: a wrong database says "wrong database" (exit 5), not "run migrate first" (Git Issue #84).
      const deployment = await deploymentOf(db);
      // An unmarked target is often one that `migrate` (which writes the marker) has not run on yet: say so.
      if (deployment === null && flags.deployment !== undefined) {
        throw new DbCommandError(
          `--deployment ${flags.deployment} was given, but the database is not marked as a deployment (is this the right database, or not migrated yet?); nothing was changed`,
          DB_EXIT.deployment,
        );
      }
      confirm(deployment, flags.deployment);
      const report = await loadContent({
        bundleDir: flags.bundle,
        target: {
          tables: tablesFor(db),
          uploads: objects,
          content: await openContent(env),
          stores: storesOf(env),
          // A marked target takes its base from --api-base only (review of #106); loadContent decides.
          apiBase: flags.apiBase,
          settingsApiBase: loadPublicApiBase(env),
          deployment,
          head: await headOf(status, db),
        },
        ...(flags.deployment !== undefined ? { deployment: flags.deployment } : {}),
        buckets: flags.buckets,
        confirm,
        apply: flags.apply,
      });
      return formatLoadReport(report);
    },
  };
}

/** `copy-verify`: reads only; exit 1 with the report when anything differs. */
export function copyVerifyCommand(deps: CopyCommandDeps = {}): CopyCommand {
  const { tablesFor, deploymentOf, openContent, storesOf } = { ...defaults, ...deps };
  return {
    local: false,
    objects: true,
    run: async ({ db, objects, env, args }) => {
      const flags = parseCopyVerifyArgs(args);
      const report = await verifyContent({ bundleDir: flags.bundle, target: { tables: tablesFor(db), uploads: objects, content: await openContent(env), stores: storesOf(env), apiBase: flags.apiBase, settingsApiBase: loadPublicApiBase(env), deployment: await deploymentOf(db) },
      });
      const text = report.lines.join('\n');
      if (!report.ok) throw new DbCommandError(`verify found ${String(report.differences)} difference(s) (see the report)`, DB_EXIT.failed, text);
      return text;
    },
  };
}
