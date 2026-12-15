import type { Database } from '../client';
/**
 * The content copy's table port (spec 084): rows as plain JSON objects keyed by column name, so the copy moves them
 * exactly whatever their TypeScript shape. Postgres: `tables.postgres.ts`. The memory implementation below serves the
 * tests (and any dry run on mocks).
 */
export type Row = Record<string, unknown>;

/** What a write transaction can do; everything in it commits together or not at all. */
export interface CopyTablesWriter {
  count: (table: string) => Promise<number>;
  insert: (table: string, rows: readonly Row[]) => Promise<void>;
  /** Moves the table's identity and serial counters past its rows. */
  resetCounters: (table: string) => Promise<void>;
}

export type Exclusive<T> = { locked: false } | { locked: true; value: T };

/** Reads a table's rows inside a snapshot. */
export type SnapshotRead = (table: string) => Promise<Row[]>;

/** Runs SQL inside the snapshot (the schema head and the deployment marker; review of #106). */
export type SnapshotSql = Pick<Database, 'execute'>;

export interface CopyTables {
  read: (table: string) => Promise<Row[]>;
  /**
   * Runs `work` with reads that all see one snapshot of the database (Git Issue #105, finding (g)): a write committed
   * by another session meanwhile is not seen. Reads only. `sql` runs other queries in the same snapshot.
   */
  snapshot: <T>(work: (read: SnapshotRead, sql: SnapshotSql) => Promise<T>) => Promise<T>;
  count: (table: string) => Promise<number>;
  /** Runs `work` in one transaction holding the copy lock; `{ locked: false }` at once when another run holds it. */
  transaction: <T>(work: (tx: CopyTablesWriter) => Promise<T>) => Promise<Exclusive<T>>;
}

/** The memory tables' stand-in for a snapshot's SQL executor: they hold no database. */
const NO_SQL: SnapshotSql = {
  execute: (() => Promise.reject(new Error('the memory tables run no SQL'))) as unknown as SnapshotSql['execute'],
};

const clone = (rows: readonly Row[]): Row[] => rows.map((row) => structuredClone(row));

/** In-memory tables seeded with `seed` (copied); a transaction restores the tables when its work throws. */
export function createMemoryCopyTables(seed: Readonly<Record<string, readonly Row[]>> = {}): CopyTables & {
  /** Counter resets done, in order (tests check that every moved table had one). */
  readonly counterResets: string[];
  /** Every read, with the snapshot it ran in (1, 2, … in order; null outside a snapshot). */
  readonly reads: { table: string; snapshot: number | null }[];
} {
  let tables = new Map<string, Row[]>(Object.entries(seed).map(([name, rows]) => [name, clone(rows)]));
  let locked = false;
  const counterResets: string[] = [];
  const reads: { table: string; snapshot: number | null }[] = [];
  let snapshots = 0;
  const count = (table: string): Promise<number> => Promise.resolve(tables.get(table)?.length ?? 0);
  const readIn = (snapshot: number | null, table: string): Promise<Row[]> => {
    reads.push({ table, snapshot });
    return Promise.resolve(clone(tables.get(table) ?? []));
  };
  return {
    counterResets,
    reads,
    read: (table) => readIn(null, table),
    snapshot: <T>(work: (read: SnapshotRead, sql: SnapshotSql) => Promise<T>): Promise<T> => {
      snapshots += 1;
      const snapshot = snapshots;
      // The rows as they are now: writes made while `work` runs are not seen.
      const frozen = new Map([...tables].map(([name, rows]) => [name, clone(rows)]));
      return work(
        (table) => {
          reads.push({ table, snapshot });
          return Promise.resolve(clone(frozen.get(table) ?? []));
        },
        NO_SQL,
      );
    },
    count,
    transaction: async <T>(work: (tx: CopyTablesWriter) => Promise<T>): Promise<Exclusive<T>> => {
      if (locked) return { locked: false };
      locked = true;
      const before = new Map([...tables].map(([name, rows]) => [name, clone(rows)]));
      const resetsBefore = counterResets.length;
      try {
        const value = await work({
          count,
          insert: (table, rows) => {
            tables.set(table, [...(tables.get(table) ?? []), ...clone(rows)]);
            return Promise.resolve();
          },
          resetCounters: (table) => {
            counterResets.push(table);
            return Promise.resolve();
          },
        });
        return { locked: true, value };
      } catch (error: unknown) {
        tables = before;
        counterResets.splice(resetsBefore);
        throw error;
      } finally {
        locked = false;
      }
    },
  };
}
