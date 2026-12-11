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

export interface CopyTables {
  read: (table: string) => Promise<Row[]>;
  count: (table: string) => Promise<number>;
  /** Runs `work` in one transaction holding the copy lock; `{ locked: false }` at once when another run holds it. */
  transaction: <T>(work: (tx: CopyTablesWriter) => Promise<T>) => Promise<Exclusive<T>>;
}

const clone = (rows: readonly Row[]): Row[] => rows.map((row) => structuredClone(row));

/** In-memory tables seeded with `seed` (copied); a transaction restores the tables when its work throws. */
export function createMemoryCopyTables(seed: Readonly<Record<string, readonly Row[]>> = {}): CopyTables & {
  /** Counter resets done, in order (tests check that every moved table had one). */
  readonly counterResets: string[];
} {
  let tables = new Map<string, Row[]>(Object.entries(seed).map(([name, rows]) => [name, clone(rows)]));
  let locked = false;
  const counterResets: string[] = [];
  const count = (table: string): Promise<number> => Promise.resolve(tables.get(table)?.length ?? 0);
  return {
    counterResets,
    read: (table) => Promise.resolve(clone(tables.get(table) ?? [])),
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
