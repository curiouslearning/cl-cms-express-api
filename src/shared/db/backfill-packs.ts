import { parseArgs } from 'node:util';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  backfillNeedsAttention,
  backfillPacks,
  createPostgresContentItemsRepository,
  formatBackfillReport,
  type PackLimits,
} from '@/features/content-items';
import type { Logger } from '@/shared/http/logging';
import type { ObjectStore } from '@/shared/storage/object-store';
import type { Database } from './client';
import { DB_EXIT, DbCommandError } from './exit-codes';

/**
 * `db backfill-packs` (spec 034, CLT-205): gives the content items uploaded before spec 028 their public pack, icon and
 * pack values, with the content-items feature's `backfillPacks`. This file only parses the flags, checks the database
 * and wires the stores; the work and its rules are in `content-items.backfill.ts`.
 */

export const BACKFILL_PACKS_USAGE = 'usage: db backfill-packs [--dry-run] [--deployment <name>]';

const flagsSchema = z.object({
  deployment: z.string().min(1, '--deployment takes the deployment name').optional(),
  'dry-run': z.boolean().optional(),
});

export interface BackfillPacksFlags {
  deployment?: string;
  dryRun: boolean;
}

/** Parses the flags; anything wrong is a usage error (2). */
export function parseBackfillPacksArgs(args: readonly string[]): BackfillPacksFlags {
  let values: unknown;
  try {
    values = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: false,
      options: { deployment: { type: 'string' }, 'dry-run': { type: 'boolean' } },
    }).values;
  } catch (error: unknown) {
    throw new DbCommandError(`${error instanceof Error ? error.message : String(error)}; ${BACKFILL_PACKS_USAGE}`, DB_EXIT.usage);
  }
  const parsed = flagsSchema.safeParse(values);
  if (!parsed.success) {
    throw new DbCommandError(`${parsed.error.issues.map((issue) => issue.message).join('; ')}; ${BACKFILL_PACKS_USAGE}`, DB_EXIT.usage);
  }
  return {
    ...(parsed.data.deployment !== undefined ? { deployment: parsed.data.deployment } : {}),
    dryRun: parsed.data['dry-run'] === true,
  };
}

/** The advisory lock every backfill-packs run holds on its database: one run at a time (code review, T008). */
export const BACKFILL_PACKS_LOCK = 'cl-cms:backfill-packs';

/**
 * Runs `work` while holding a transaction-level advisory lock on `name`, or returns `{ locked: false }` at once when
 * another session holds it. The lock lives on the transaction's own connection, which stays checked out for the whole
 * run (the pool's idle timeout cannot close it), and ends with the transaction, also when the process dies. Needs a
 * pool of at least two connections: `work` uses the other one.
 */
export async function runExclusively<T>(db: Database, name: string, work: () => Promise<T>): Promise<{ locked: false } | { locked: true; value: T }> {
  return db.transaction(async (tx) => {
    const result = await tx.execute<{ locked: boolean }>(sql`select pg_try_advisory_xact_lock(hashtext(${name})) as locked`);
    if (result.rows[0]?.locked !== true) return { locked: false as const };
    return { locked: true as const, value: await work() };
  });
}

export interface BackfillPacksDeps {
  /** The `--deployment` check (the command wires confirmDeployment). */
  confirm: (db: Database, given: string | undefined) => Promise<void>;
  /** Throws a DbCommandError unless the schema is at this image's head. */
  assertAtHead: (db: Database) => Promise<void>;
  /** The public content store the configuration names. */
  openContent: () => Promise<ObjectStore>;
  /** PACK_MAX_FILES / PACK_MAX_BYTES. */
  limits: () => PackLimits;
  /** Where clean-up problems go (a failed delete): stderr in the command, so the operator sees the real cause. */
  logger: Pick<Logger, 'warn' | 'debug'>;
}

/**
 * Runs the command: flags (2), deployment (5), schema at head (6, 7), the lock (1 when another run holds it), then the
 * backfill over the uploads store and the content store. Returns the report; when an item failed or misses a stored file, throws exit 1 with the report.
 */
export async function runBackfillPacks(
  db: Database,
  args: readonly string[],
  uploads: ObjectStore,
  { confirm, assertAtHead, openContent, limits, logger }: BackfillPacksDeps,
): Promise<string> {
  const flags = parseBackfillPacksArgs(args);
  await confirm(db, flags.deployment);
  await assertAtHead(db);
  const content = await openContent();
  const run = await runExclusively(db, BACKFILL_PACKS_LOCK, () =>
    backfillPacks({
      repository: createPostgresContentItemsRepository(db),
      uploads,
      content,
      limits: limits(),
      dryRun: flags.dryRun,
      logger,
    }),
  );
  if (!run.locked) {
    throw new DbCommandError('another backfill-packs is running on this database; nothing was done (run it again once that one ends)', DB_EXIT.failed);
  }
  const report = run.value;
  const lines = formatBackfillReport(report).join('\n');
  if (backfillNeedsAttention(report)) {
    const count = report.items.filter((item) => item.outcome === 'failed' || item.outcome === 'missing').length;
    throw new DbCommandError(
      `${String(count)} item(s) failed or are missing a stored file; ${flags.dryRun ? 'dry run: nothing was written' : 'the other items were backfilled'} (see the report)`,
      DB_EXIT.failed,
      lines,
    );
  }
  return lines;
}
