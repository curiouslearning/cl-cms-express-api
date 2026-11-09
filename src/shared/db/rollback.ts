import { sql } from 'drizzle-orm';
import type { Database } from './client';
import { DB_EXIT, DbCommandError } from './exit-codes';
import { MIGRATIONS_FOLDER, MIGRATIONS_LOCK } from './migrate';
import { readDown, readJournal, type DownGuard, type ReversibleDown } from './migrations';
import { headOf, pendingOf, planRollback, UNKNOWN_MIGRATION, type AppliedMigration, type RollbackTarget } from './rollback-plan';

/**
 * Runs down migrations on Postgres (spec 016). Drizzle tracks applied migrations in `drizzle.__drizzle_migrations`
 * (`created_at` = the journal entry's `when`) and applies every entry newer than the newest row; rolling back a
 * migration runs its down and deletes its row, so a later `migrate` applies it again.
 */

type Executor = Pick<Database, 'execute'>;


/** The tracking rows (none when Drizzle's table does not exist yet). */
export async function appliedMigrations(db: Executor): Promise<AppliedMigration[]> {
  const exists = await db.execute<{ found: boolean }>(sql`select to_regclass('drizzle.__drizzle_migrations') is not null as found`);
  if (exists.rows[0]?.found !== true) return [];
  const result = await db.execute<{ created_at: string | number }>(sql`select created_at from drizzle.__drizzle_migrations`);
  return result.rows.map((row) => ({ createdAt: Number(row.created_at) }));
}

export interface MigrationStatus {
  /** The newest applied tag, `none` or `unknown` (applied by a newer image). */
  head: string;
  /** Tracking rows. */
  applied: number;
  /** Journal entries in this image. */
  known: number;
  /** What `migrate` would apply. */
  pending: string[];
  /** Applied rows this image's journal does not have. */
  unknown: number;
}

export async function migrationStatus(db: Executor, folder: string = MIGRATIONS_FOLDER): Promise<MigrationStatus> {
  const journal = readJournal(folder);
  const applied = await appliedMigrations(db);
  const whens = new Set(journal.map((entry) => entry.when));
  const head = headOf(journal, applied);
  return {
    head,
    applied: applied.length,
    known: journal.length,
    pending: head === UNKNOWN_MIGRATION ? [] : pendingOf(journal, applied).map((entry) => entry.tag),
    unknown: applied.filter((row) => !whens.has(row.createdAt)).length,
  };
}

export interface RollbackOptions {
  target: RollbackTarget;
  /** Let a down drop a guarded table with rows or a guarded column with values. */
  allowDataLoss?: boolean;
  /** Plan and check the guards, change nothing. */
  dryRun?: boolean;
  folder?: string;
}

export interface RollbackReport {
  from: string;
  to: string;
  /** Rolled back (or, in a dry run, to be rolled back), newest first. */
  rolledBack: string[];
  /** Guarded tables and columns that held data (dropped with `allowDataLoss`). */
  holdingData: string[];
  dryRun: boolean;
}

const describeGuard = (guard: DownGuard): string =>
  guard.kind === 'table' ? `table ${guard.table}` : `column ${guard.table}.${guard.column}`;

/** Tables, views and materialized views of `public` (a guard can name any of them). */
const RELATION_KINDS = sql`('r', 'p', 'v', 'm')`;

/**
 * Does the guarded relation have a row, or the guarded column a non-null value (one that differs from the guard's
 * default, when it names one)? (No: it does not exist.) The default is bound as a parameter, never interpolated.
 */
async function holdsData(db: Executor, guard: DownGuard): Promise<boolean> {
  const table = sql.identifier(guard.table);
  if (guard.kind === 'table') {
    const exists = await db.execute<{ found: boolean }>(
      sql`select exists (select 1 from pg_class
        where relnamespace = 'public'::regnamespace and relname = ${guard.table} and relkind in ${RELATION_KINDS}) as found`,
    );
    if (exists.rows[0]?.found !== true) return false;
    const result = await db.execute<{ found: boolean }>(sql`select exists (select 1 from ${table}) as found`);
    return result.rows[0]?.found === true;
  }
  const exists = await db.execute<{ found: boolean }>(
    sql`select exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relnamespace = 'public'::regnamespace and c.relname = ${guard.table} and c.relkind in ${RELATION_KINDS}
        and a.attname = ${guard.column} and a.attnum > 0 and not a.attisdropped) as found`,
  );
  if (exists.rows[0]?.found !== true) return false;
  const result = await db.execute<{ found: boolean }>(
    guard.default === undefined
      ? sql`select exists (select 1 from ${table} where ${sql.identifier(guard.column)} is not null) as found`
      : sql`select exists (select 1 from ${table} where ${sql.identifier(guard.column)} is not null and ${sql.identifier(guard.column)} ::text is distinct from ${guard.default}::text) as found`,
  );
  return result.rows[0]?.found === true;
}

/**
 * Takes ACCESS EXCLUSIVE locks, in name order, on every guarded table that exists, for the rest of the transaction: a
 * transaction writing to one is waited for (its rows are then seen by the guard check), and no write lands between
 * the check and the drop. Materialized views cannot be locked (Postgres refuses) and change only by REFRESH; views
 * hold no rows.
 */
async function lockGuardedTables(db: Executor, downs: ReversibleDown[]): Promise<void> {
  const names = [...new Set(downs.flatMap((down) => down.guards.map((guard) => guard.table)))].sort();
  for (const name of names) {
    const exists = await db.execute<{ found: boolean }>(
      sql`select exists (select 1 from pg_class
        where relnamespace = 'public'::regnamespace and relname = ${name} and relkind in ('r', 'p')) as found`,
    );
    if (exists.rows[0]?.found === true) await db.execute(sql`lock table ${sql.identifier(name)} in access exclusive mode`);
  }
}

/** The down of each step; refuses (4) a step without a down file or with an irreversible one, printing its steps. */
function reversibleDowns(folder: string, tags: string[]): ReversibleDown[] {
  return tags.map((tag) => {
    let down: ReturnType<typeof readDown>;
    try {
      down = readDown(folder, tag);
    } catch (error: unknown) {
      // npm test rejects a malformed down, so this is a hand-edited image: a failure (1), not a refusal.
      throw new DbCommandError(`${error instanceof Error ? error.message : String(error)}; nothing was changed`, DB_EXIT.failed);
    }
    if (!down) {
      throw new DbCommandError(
        `${tag} has no down file (drizzle/down/${tag}.sql), so it cannot be rolled back automatically; nothing was changed`,
        DB_EXIT.irreversible,
      );
    }
    if (down.kind === 'irreversible') {
      // One line for stderr (the steps joined by "; "); the steps one per line for stdout.
      throw new DbCommandError(
        `${tag} is irreversible (${down.reason}); nothing was changed. Roll back no further than ${tag}, or by hand: ` +
          down.manualSteps.join('; '),
        DB_EXIT.irreversible,
        [`manual steps for ${tag}:`, ...down.manualSteps.map((step) => `  ${step}`)].join('\n'),
      );
    }
    return down;
  });
}

/**
 * Rolls back to the target in one transaction: either every step (its down and its tracking row) is undone, or none.
 * Every refusal (DbCommandError 2–6) is decided before the first change; a failing statement throws a DbCommandError
 * with code 1 after the transaction rolled back.
 */
export async function rollbackMigrations(db: Database, options: RollbackOptions): Promise<RollbackReport> {
  const folder = options.folder ?? MIGRATIONS_FOLDER;
  const journal = readJournal(folder);
  return db.transaction(async (tx) => {
    // The lock migrate takes too: rollbacks and migrations run one after the other.
    await tx.execute(MIGRATIONS_LOCK);
    const plan = planRollback(journal, await appliedMigrations(tx), options.target);
    const downs = reversibleDowns(
      folder,
      plan.steps.map((step) => step.tag),
    );
    // Lock what the guards name before looking at it: a write between the check and the drop would slip past the guard.
    await lockGuardedTables(tx, downs);
    const holdingData: string[] = [];
    for (const down of downs) {
      for (const guard of down.guards) {
        if (await holdsData(tx, guard)) holdingData.push(`${describeGuard(guard)} (${down.tag})`);
      }
    }
    if (holdingData.length > 0 && options.allowDataLoss !== true) {
      throw new DbCommandError(
        `rolling back to ${plan.to} would destroy data in ${holdingData.join(', ')}; nothing was changed. ` +
          'Back it up and re-run with --allow-data-loss only if that data may go, or fix forward',
        DB_EXIT.dataLoss,
      );
    }
    const report: RollbackReport = {
      from: plan.from,
      to: plan.to,
      rolledBack: plan.steps.map((step) => step.tag),
      holdingData,
      dryRun: options.dryRun === true,
    };
    if (options.dryRun === true) return report;
    for (const [index, down] of downs.entries()) {
      const step = plan.steps[index];
      if (!step) continue;
      try {
        for (const statement of down.statements) await tx.execute(sql.raw(statement));
      } catch (error: unknown) {
        const reason = error instanceof Error ? (error.cause instanceof Error ? error.cause.message : error.message) : String(error);
        throw new DbCommandError(`rolling back ${down.tag} failed, so nothing was changed: ${reason}`, DB_EXIT.failed);
      }
      await tx.execute(sql`delete from drizzle.__drizzle_migrations where created_at = ${step.when}`);
    }
    return report;
  });
}

/** One line for the report: what was (or would be) rolled back and the head after. */
export function formatRollback(report: RollbackReport): string {
  if (report.rolledBack.length === 0) return `nothing to roll back: head is already ${report.to}`;
  const verb = report.dryRun ? 'dry run: would roll back' : 'rolled back';
  const head = report.dryRun ? `head would be ${report.to}` : `head is now ${report.to}`;
  const data = report.holdingData.length > 0 ? `; data ${report.dryRun ? 'would be' : 'was'} dropped from ${report.holdingData.join(', ')}` : '';
  return `${verb} ${report.rolledBack.join(', ')}; ${head}${data}`;
}
