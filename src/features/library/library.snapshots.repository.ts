import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { atomic, type DbTx, type MockUnit } from '@/shared/data/asset-registry';
import { asMockUnit, asTransaction } from '@/shared/data/unit-of-work';
import { snapshotDigest } from '@/shared/data/fingerprint';
import type { Database } from '@/shared/db/client';
import {
  byTypeThenKey,
  newestFirst,
  type LibraryAssetRecord,
  type NoLanguage,
  type SnapshotCreated,
  type SnapshotDraft,
  type SnapshotItemRecord,
  type SnapshotRecord,
  type SnapshotRepository,
} from './library.repository';
import { libraryAssetsTable, librarySnapshotItemsTable, librarySnapshotsTable } from './library.schema';

/** The day and number a new snapshot takes, and its id (`<language>-<YYYY-MM-DD>.<n>`). */
const idOf = (languageCode: string, day: string, n: number): string => `${languageCode}-${day}.${String(n)}`;

/** The UTC day of `at`, never earlier than the day of the language's latest snapshot (a clock step back keeps the order). */
const dayOf = (at: Date, latest: SnapshotRecord | undefined): string => {
  const day = at.toISOString().slice(0, 10);
  return latest && latest.day > day ? latest.day : day;
};

/** The items of a snapshot: a copy of each live registry row, by type then key. */
const itemsFor = (snapshotId: string, rows: readonly LibraryAssetRecord[]): SnapshotItemRecord[] =>
  rows
    .map((row) => ({
      snapshotId,
      assetId: row.id,
      assetType: row.assetType,
      key: row.key,
      text: row.text,
      contentFingerprint: row.contentFingerprint,
      audioFingerprint: row.audioFingerprint,
    }))
    .sort(byTypeThenKey);

const digestOf = (rows: readonly LibraryAssetRecord[]): string =>
  snapshotDigest(rows.map((row) => ({ assetId: row.id, contentFingerprint: row.contentFingerprint, audioFingerprint: row.audioFingerprint })));

export interface PostgresSnapshotsOptions {
  /** Locks the language row FOR SHARE in the transaction and says whether it exists. */
  lockLanguage: (tx: DbTx, code: string) => Promise<boolean>;
  /** Runs after the snapshot row is written and before its items are (tests inject a failure to prove the rollback). */
  beforeSnapshotItems: () => Promise<void>;
}

/** Rows per insert statement (a few thousand assets stay far below the parameter limit). */
const CHUNK = 1000;

export function createPostgresSnapshots(db: Database, { lockLanguage, beforeSnapshotItems }: PostgresSnapshotsOptions): SnapshotRepository {
  const itemsOf = async (tx: Pick<Database, 'select'>, snapshotId: string): Promise<SnapshotItemRecord[]> =>
    (await tx.select().from(librarySnapshotItemsTable).where(eq(librarySnapshotItemsTable.snapshotId, snapshotId))).sort(byTypeThenKey);
  const latestIn = async (tx: Pick<Database, 'select'>, languageCode: string): Promise<SnapshotRecord | undefined> =>
    (
      await tx
        .select()
        .from(librarySnapshotsTable)
        .where(eq(librarySnapshotsTable.languageCode, languageCode))
        .orderBy(desc(librarySnapshotsTable.day), desc(librarySnapshotsTable.n))
        .limit(1)
    )[0];

  const capture = async (tx: Pick<Database, 'select'>, languageCode: string, now: () => Date, createdBy: string): Promise<SnapshotDraft> => {
    const at = now();
    const rows = await tx
      .select()
      .from(libraryAssetsTable)
      .where(and(eq(libraryAssetsTable.languageCode, languageCode), isNull(libraryAssetsTable.retiredAt)));
    return { languageCode, rows, at, createdBy };
  };
  /** Stores what `draftOf` reads once the language's lock is held. */
  const store = async (tx: DbTx, languageCode: string, draftOf: () => Promise<SnapshotDraft>): Promise<SnapshotCreated | NoLanguage> => {
    // Two creates for one language run one after the other; an asset write that commits meanwhile is wholly in or out.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`library-snapshot:${languageCode}`}))`);
    if (!(await lockLanguage(tx, languageCode))) return 'no-language';
    const { rows, at, createdBy } = await draftOf();
    const digest = digestOf(rows);
    const latest = await latestIn(tx, languageCode);
    if (latest?.digest === digest) return { snapshot: latest, items: await itemsOf(tx, latest.id), unchanged: true };

    const day = dayOf(at, latest);
    const n = latest?.day === day ? latest.n + 1 : 1;
    const id = idOf(languageCode, day, n);
    const [snapshot] = await tx
      .insert(librarySnapshotsTable)
      .values({ id, languageCode, day, n, digest, assetCount: rows.length, createdAt: at, createdBy })
      .returning();
    if (!snapshot) throw new Error('The snapshot was not stored');
    await beforeSnapshotItems();
    const items = itemsFor(id, rows);
    for (let i = 0; i < items.length; i += CHUNK) await tx.insert(librarySnapshotItemsTable).values(items.slice(i, i + CHUNK));
    return { snapshot, items, unchanged: false };
  };

  return {
    create: (languageCode, now, createdBy) => db.transaction((tx) => store(tx, languageCode, () => capture(tx, languageCode, now, createdBy))),
    capture: (languageCode, now, createdBy) => capture(db, languageCode, now, createdBy),
    // The inner transaction is a savepoint of the unit's.
    keep: (draft, unit) => asTransaction(unit).transaction((tx) => store(tx, draft.languageCode, () => Promise.resolve(draft))),
    latest: (languageCode) => latestIn(db, languageCode),
    list: async (languageCode, limit, offset) => {
      const where = eq(librarySnapshotsTable.languageCode, languageCode);
      const [total] = await db.select({ n: count() }).from(librarySnapshotsTable).where(where);
      const items = await db
        .select()
        .from(librarySnapshotsTable)
        .where(where)
        .orderBy(desc(librarySnapshotsTable.day), desc(librarySnapshotsTable.n))
        .limit(limit)
        .offset(offset);
      return { items, total: total?.n ?? 0 };
    },
    get: async (id) => {
      const [snapshot] = await db.select().from(librarySnapshotsTable).where(eq(librarySnapshotsTable.id, id));
      return snapshot ? { snapshot, items: await itemsOf(db, id) } : undefined;
    },
    counts: async (snapshotIds) => {
      const out = new Map<string, Record<string, number>>();
      if (snapshotIds.length === 0) return out;
      const rows = await db
        .select({ snapshotId: librarySnapshotItemsTable.snapshotId, assetType: librarySnapshotItemsTable.assetType, n: count() })
        .from(librarySnapshotItemsTable)
        .where(inArray(librarySnapshotItemsTable.snapshotId, [...snapshotIds]))
        .groupBy(librarySnapshotItemsTable.snapshotId, librarySnapshotItemsTable.assetType);
      for (const row of rows) out.set(row.snapshotId, { ...(out.get(row.snapshotId) ?? {}), [row.assetType]: row.n });
      return out;
    },
    count: async (languageCode) =>
      (await db.select({ n: count() }).from(librarySnapshotsTable).where(eq(librarySnapshotsTable.languageCode, languageCode)))[0]?.n ?? 0,
  };
}

export interface MockSnapshotsOptions {
  /** The live registry rows of a language (the mock registry's). */
  liveRows: (languageCode: string) => LibraryAssetRecord[];
  languageExists: (code: string) => Promise<boolean>;
  lockLanguage: <T>(code: string, run: () => Promise<T>) => Promise<T>;
  beforeSnapshotItems: () => Promise<void>;
}

export function createMockSnapshots({ liveRows, languageExists, lockLanguage, beforeSnapshotItems }: MockSnapshotsOptions): SnapshotRepository {
  const snapshots = new Map<string, SnapshotRecord>();
  const items = new Map<string, SnapshotItemRecord[]>();
  const copy = <T>(value: T): T => structuredClone(value);
  const inLanguage = (languageCode: string): SnapshotRecord[] => [...snapshots.values()].filter((s) => s.languageCode === languageCode).sort(newestFirst);

  const capture = (languageCode: string, now: () => Date, createdBy: string): SnapshotDraft => ({ languageCode, rows: liveRows(languageCode), at: now(), createdBy });
  const store = (languageCode: string, draftOf: () => SnapshotDraft, outer?: MockUnit): Promise<SnapshotCreated | NoLanguage> =>
    lockLanguage(languageCode, () =>
      atomic(async (unit: MockUnit): Promise<SnapshotCreated | NoLanguage> => {
        if (!(await languageExists(languageCode))) return 'no-language';
        const { rows, at, createdBy } = draftOf();
        const digest = digestOf(rows);
        const latest = inLanguage(languageCode)[0];
        if (latest?.digest === digest) return { snapshot: copy(latest), items: copy(items.get(latest.id) ?? []), unchanged: true };
        const day = dayOf(at, latest);
        const n = latest?.day === day ? latest.n + 1 : 1;
        const id = idOf(languageCode, day, n);
        const snapshot: SnapshotRecord = { id, languageCode, day, n, digest, assetCount: rows.length, createdAt: at, createdBy };
        snapshots.set(id, snapshot);
        unit.undo.push(() => snapshots.delete(id));
        await beforeSnapshotItems();
        const stored = itemsFor(id, rows);
        items.set(id, stored);
        unit.undo.push(() => items.delete(id));
        outer?.undo.push(...unit.undo);
        return { snapshot: copy(snapshot), items: copy(stored), unchanged: false };
      }),
    );

  return {
    create: (languageCode, now, createdBy) => store(languageCode, () => capture(languageCode, now, createdBy)),
    capture: (languageCode, now, createdBy) => Promise.resolve(capture(languageCode, now, createdBy)),
    keep: (draft, unit) => store(draft.languageCode, () => draft, asMockUnit(unit)),
    latest: (languageCode) => Promise.resolve(copy(inLanguage(languageCode)[0])),
    list: (languageCode, limit, offset) => {
      const all = inLanguage(languageCode);
      return Promise.resolve({ items: copy(all.slice(offset, offset + limit)), total: all.length });
    },
    get: (id) => {
      const snapshot = snapshots.get(id);
      return Promise.resolve(snapshot ? { snapshot: copy(snapshot), items: copy(items.get(id) ?? []) } : undefined);
    },
    counts: (snapshotIds) => {
      const out = new Map<string, Record<string, number>>();
      for (const id of snapshotIds) {
        const byType: Record<string, number> = {};
        for (const item of items.get(id) ?? []) byType[item.assetType] = (byType[item.assetType] ?? 0) + 1;
        out.set(id, byType);
      }
      return Promise.resolve(out);
    },
    count: (languageCode) => Promise.resolve(inLanguage(languageCode).length),
  };
}
