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
   * `lock` says what a unit does when another one holds that lock: `wait` (default) queues; `try` never waits, it
   * rejects with `UnitBusyError` at once (Postgres: `pg_try_advisory_xact_lock`, the transaction rolls back and
   * releases its connection), so a waiting unit never pins a pooled connection.
   */
  run: <T>(fn: (unit: UnitHandle) => Promise<T>, options?: { language?: string; lock?: 'wait' | 'try' }) => Promise<T>;
}

/** A unit asked for the language lock with `lock: 'try'` and another unit holds it. */
export class UnitBusyError extends Error {
  constructor(readonly language: string) {
    super(`Another unit of work for "${language}" is running`);
    this.name = 'UnitBusyError';
  }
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
      const language = options?.language;
      if (language !== undefined) {
        const key = `library-upsert:${language}`;
        if (options?.lock === 'try') {
          const result = await tx.execute<{ locked: boolean }>(sql`select pg_try_advisory_xact_lock(hashtext(${key})) as locked`);
          if (result.rows[0]?.locked !== true) throw new UnitBusyError(language);
        } else {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
        }
      }
      return fn(handleOf(tx));
    }),
});

export const createMockUnitOfWork = (lockLanguage: <T>(code: string, run: () => Promise<T>) => Promise<T> = (_code, run) => run()): UnitOfWork => {
  /**
   * How many units hold each language's lock: a `wait` unit once its turn came, a `try` unit at once. A `try` unit of a
   * held language is refused, as `pg_try_advisory_xact_lock` is whichever way the other transaction took the lock.
   */
  const holders = new Map<string, number>();
  const hold = (language: string): (() => void) => {
    holders.set(language, (holders.get(language) ?? 0) + 1);
    return () => {
      const left = (holders.get(language) ?? 1) - 1;
      if (left === 0) holders.delete(language);
      else holders.set(language, left);
    };
  };
  return {
    run: (fn, options) => {
      const work = (): ReturnType<typeof fn> => atomic((unit) => fn(handleOf(unit)));
      const language = options?.language;
      if (language === undefined) return work();
      if (options?.lock !== 'try') {
        return lockLanguage(language, () => {
          const release = hold(language);
          return work().finally(release);
        });
      }
      if (holders.has(language)) return Promise.reject(new UnitBusyError(language));
      const release = hold(language);
      return lockLanguage(language, work).finally(release);
    },
  };
};
