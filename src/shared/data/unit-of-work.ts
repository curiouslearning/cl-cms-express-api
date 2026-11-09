import { atomic, type DbTx, type MockUnit } from './asset-registry';
import { sql } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';

declare const handleBrand: unique symbol;

/**
 * The opaque transaction handle of a unit of work. Repositories take it as the last argument of their batch writes and
 * hand it on to the registry writer; only the data layer knows what it is (a Drizzle transaction on Postgres, a
 * `MockUnit` of undo steps on the mocks), so no feature depends on either.
 */
export type UnitHandle = { readonly [handleBrand]: true };

/**
 * One all-or-nothing unit over everything written through its handle: `run` commits when `fn` resolves and undoes every
 * write when it rejects (the error is rethrown). Postgres: one `db.transaction`. Mock: `atomic` undo steps.
 */
export interface UnitOfWork {
  /**
   * `language`, when given, serialises the units of that language from the first statement to the end: Postgres takes
   * the transaction-scoped advisory lock `library-upsert:<language>` (bound parameter) before `fn` runs, the mock holds
   * its keyed language lock. Two units of one language never run at the same time; REST writes are not held back by it
   * (they wait on the row locks the unit takes, `UpsertAssetsWorkflow.lockAndReplan`).
   */
  run: <T>(fn: (unit: UnitHandle) => Promise<T>, options?: { language?: string }) => Promise<T>;
}

/** Why a batch write stopped: a unique key is taken, a row it references or updates is gone, the language is gone. */
export type BatchReason = 'taken' | 'missing' | 'not-found' | 'no-language';

/** A batch write that failed at item `index` of its list (nothing of the unit is committed; the caller maps it). */
export class BatchError extends Error {
  constructor(
    readonly index: number,
    readonly reason: BatchReason,
  ) {
    super(`Batch item ${String(index)} failed: ${reason}`);
    this.name = 'BatchError';
  }
}

/** The data layer's view of a handle (Postgres): the transaction it stands for. */
export const asTransaction = (unit: UnitHandle): DbTx => unit as unknown as DbTx;
/** The data layer's view of a handle (mocks): the unit that collects undo steps. */
export const asMockUnit = (unit: UnitHandle): MockUnit => unit as unknown as MockUnit;
/** The handle a transaction or mock unit stands for (for the unit of work's own `run`). */
const handleOf = (unit: DbTx | MockUnit): UnitHandle => unit as unknown as UnitHandle;

export const createPostgresUnitOfWork = (db: Database): UnitOfWork => ({
  run: (fn, options) =>
    db.transaction(async (tx) => {
      if (options?.language !== undefined) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`library-upsert:${options.language}`}))`);
      return fn(handleOf(tx));
    }),
});

export const createMockUnitOfWork = (lockLanguage: <T>(code: string, run: () => Promise<T>) => Promise<T> = (_code, run) => run()): UnitOfWork => ({
  run: (fn, options) => {
    const work = (): ReturnType<typeof fn> => atomic((unit) => fn(handleOf(unit)));
    return options?.language === undefined ? work() : lockLanguage(options.language, work);
  },
});
