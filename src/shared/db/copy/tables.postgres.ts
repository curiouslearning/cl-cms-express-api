import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../client';
import { MOVED_TABLES } from './copy-plan';
import type { CopyTables, SnapshotSql, CopyTablesWriter, Exclusive, Row, SnapshotRead } from './tables';

/**
 * The content copy's tables on Postgres (spec 084, research R1 to R3). Generic over the moved tables: rows are read
 * with `row_to_json` (column names as keys, timestamps as ISO text, json columns as nested values) and written with
 * `json_populate_recordset`, so Postgres converts every value back exactly. `overriding system value` keeps the copied
 * `seq` of identity columns; `resetCounters` then moves every sequence past the copied rows. Table names come only
 * from the copy plan, never from input.
 */

/** The advisory lock every copy-load holds for its whole transaction: one load at a time per database. */
export const COPY_LOAD_LOCK = 'cl-cms:copy-load';

type Executor = Pick<Database, 'execute'>;

const MOVED = new Set(MOVED_TABLES.map((table) => table.name));

const tableRef = (table: string): SQL => {
  if (!MOVED.has(table)) throw new Error(`"${table}" is not a table the copy moves`);
  return sql`${sql.identifier(table)}`;
};

const countIn = async (db: Executor, table: string): Promise<number> => {
  const result = await db.execute<{ n: number }>(sql`select count(*)::int as n from ${tableRef(table)}`);
  return result.rows[0]?.n ?? 0;
};

function writerFor(tx: Executor): CopyTablesWriter {
  return {
    count: (table) => countIn(tx, table),
    insert: async (table, rows) => {
      if (rows.length === 0) return;
      const ref = tableRef(table);
      await tx.execute(sql`insert into ${ref} overriding system value select * from json_populate_recordset(null::${ref}, ${JSON.stringify(rows)}::json)`);
    },
    resetCounters: async (table) => {
      tableRef(table);
      const sequences = await tx.execute<{ column: string; sequence: string }>(sql`
        select a.attname as column, pg_get_serial_sequence(quote_ident(${table}), a.attname) as sequence
        from pg_attribute a
        where a.attrelid = to_regclass(quote_ident(${table})) and a.attnum > 0 and not a.attisdropped
          and pg_get_serial_sequence(quote_ident(${table}), a.attname) is not null`);
      for (const { column, sequence } of sequences.rows) {
        const col = sql.identifier(column);
        // The next value continues after the copied rows; an empty table starts again at 1.
        await tx.execute(sql`select setval(${sequence}::regclass,
          coalesce((select max(${col}) from ${tableRef(table)}), 1),
          (select max(${col}) from ${tableRef(table)}) is not null)`);
      }
    },
  };
}

const readIn = async (db: Executor, table: string): Promise<Row[]> => {
  const result = await db.execute<{ row: Row }>(sql`select row_to_json(t) as row from ${tableRef(table)} t`);
  return result.rows.map((entry) => entry.row);
};

/**
 * One read-only, repeatable-read transaction (Git Issue #105, finding (g)): every read in it sees the same snapshot.
 * The session time zone is UTC inside it, so `row_to_json` writes every timestamp as `+00:00` on any database and the
 * row digests of source and target compare (finding (d)).
 */
function snapshotOf(db: Database) {
  return <T>(work: (read: SnapshotRead, sql: SnapshotSql) => Promise<T>): Promise<T> =>
    db.transaction(
      async (tx) => {
        await tx.execute(sql`set local time zone 'UTC'`);
        return work((table) => readIn(tx, table), tx);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
}

export function createPostgresCopyTables(db: Database): CopyTables {
  const snapshot = snapshotOf(db);
  return {
    read: (table) => snapshot((read) => read(table)),
    snapshot,
    count: (table) => countIn(db, table),
    transaction: <T>(work: (tx: CopyTablesWriter) => Promise<T>): Promise<Exclusive<T>> =>
      db.transaction(async (tx): Promise<Exclusive<T>> => {
        const lock = await tx.execute<{ locked: boolean }>(sql`select pg_try_advisory_xact_lock(hashtext(${COPY_LOAD_LOCK})) as locked`);
        if (lock.rows[0]?.locked !== true) return { locked: false };
        return { locked: true, value: await work(writerFor(tx)) };
      }),
  };
}
