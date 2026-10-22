import { DB_EXIT, DbCommandError } from './exit-codes';
import type { JournalEntry } from './migrations';

/**
 * What a rollback would undo (spec 016), from the image's journal and the database's tracking rows; no database here.
 * A tracking row (`drizzle.__drizzle_migrations`) maps to the journal entry whose `when` equals its `created_at`.
 */

/** No migration applied (or no tracking table yet); also the `--to` target that rolls back every migration. */
export const NO_MIGRATION = 'none';
/** The database's newest migration is not in this image's journal. */
export const UNKNOWN_MIGRATION = 'unknown';

export interface AppliedMigration {
  createdAt: number;
}

/** `--to <tag|none>`: roll back what is newer than the tag (idempotent). `--steps <n>`: the newest n. */
export type RollbackTarget = { to: string } | { steps: number };

export interface RollbackPlan {
  /** The head before: a tag or `none`. */
  from: string;
  /** The head after: a tag or `none`. */
  to: string;
  /** What to roll back, newest first (empty: nothing to do). */
  steps: JournalEntry[];
}

interface Mapped {
  known: JournalEntry[];
  unknown: number[];
}

/** Applied rows as journal entries (oldest first), plus the `created_at` values the journal does not have. */
function mapApplied(journal: readonly JournalEntry[], applied: readonly AppliedMigration[]): Mapped {
  const byWhen = new Map(journal.map((entry) => [entry.when, entry]));
  const known: JournalEntry[] = [];
  const unknown: number[] = [];
  for (const { createdAt } of [...applied].sort((a, b) => a.createdAt - b.createdAt)) {
    const entry = byWhen.get(createdAt);
    if (entry) known.push(entry);
    else unknown.push(createdAt);
  }
  return { known, unknown };
}

/** The database's head as `status` prints it: the newest applied tag, `none`, or `unknown`. */
export function headOf(journal: readonly JournalEntry[], applied: readonly AppliedMigration[]): string {
  if (applied.length === 0) return NO_MIGRATION;
  const newest = Math.max(...applied.map((row) => row.createdAt));
  return journal.find((entry) => entry.when === newest)?.tag ?? UNKNOWN_MIGRATION;
}

/** The journal entries that `migrate` would apply: newer than the newest applied row. */
export function pendingOf(journal: readonly JournalEntry[], applied: readonly AppliedMigration[]): JournalEntry[] {
  const newest = applied.length === 0 ? -Infinity : Math.max(...applied.map((row) => row.createdAt));
  return journal.filter((entry) => entry.when > newest);
}

/**
 * Plans a rollback. Refuses (DbCommandError) a database with a migration this image does not know (6), and a target
 * that is unknown, not applied, or beyond what is applied (2). A target equal to the head gives an empty plan.
 */
export function planRollback(
  journal: readonly JournalEntry[],
  applied: readonly AppliedMigration[],
  target: RollbackTarget,
): RollbackPlan {
  const { known, unknown } = mapApplied(journal, applied);
  if (unknown.length > 0) {
    throw new DbCommandError(
      `the database has ${String(unknown.length)} applied migration(s) this image does not know (created_at ${unknown.join(', ')}): ` +
        'it was migrated by a newer image; run the rollback with the image that applied them',
      DB_EXIT.unknownMigration,
    );
  }
  const from = known.at(-1)?.tag ?? NO_MIGRATION;
  let keep: number;
  if ('to' in target) {
    if (target.to === NO_MIGRATION) keep = 0;
    else {
      const entry = journal.find((candidate) => candidate.tag === target.to);
      if (!entry) {
        const range = journal.length > 0 ? ` (this image knows ${journal[0]?.tag ?? ''} … ${journal.at(-1)?.tag ?? ''})` : '';
        throw new DbCommandError(`--to ${target.to} is not a migration of this image${range}`, DB_EXIT.usage);
      }
      keep = known.findIndex((candidate) => candidate.tag === entry.tag) + 1;
      if (keep === 0) {
        throw new DbCommandError(`--to ${target.to} is not applied (head is ${from}): nothing to roll back to`, DB_EXIT.usage);
      }
    }
  } else {
    if (target.steps > known.length) {
      throw new DbCommandError(
        `--steps ${String(target.steps)} is more than the ${String(known.length)} applied migration(s)`,
        DB_EXIT.usage,
      );
    }
    keep = known.length - target.steps;
  }
  return { from, to: known[keep - 1]?.tag ?? NO_MIGRATION, steps: known.slice(keep).reverse() };
}
