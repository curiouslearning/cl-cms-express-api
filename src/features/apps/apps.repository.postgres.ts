import { and, count, countDistinct, desc, eq, getTableColumns, inArray, isNotNull, isNull, ne, notExists, or, sql, type SQL } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing, isUniqueViolation, uniqueViolationConstraint } from '@/shared/db/rows';
import { appsFixtures } from './apps.fixtures';
import {
  blockingContentsOf,
  byAppName,
  byCodeUnits,
  byContentName,
  byRevisionDesc,
  byUsage,
  versionSummaryOf,
  type ActivationWrite,
  type AppContentVersionRecord,
  type BlockingContentRecord,
  type AppContentDraftRecord,
  type AppContentDraftSummaryRecord,
  type ContentVersionPatch,
  type Deleted,
  type FirstContentVersion,
  type HasLive,
  type NewContentDraft,
  type NotPending,
  type AppContentVersionSummaryRecord,
  type NewReference,
  type ReferenceTargetRecord,
  type ReferencesGone,
  type UsageRecord,
  type AppContentRecord,
  type AppRecord,
  type AppSchemaActivationRecord,
  type AppsRepository,
  type AppsSeed,
  type InUse,
  type InsertSchemaVersionOptions,
  type NewSchemaVersion,
  type NoApp,
  type NoLanguage,
  type NotFound,
  type SchemaVersionWrite,
  type RefusedSchemaVersionWrite,
  type EngineTaken,
  type Taken,
} from './apps.repository';
import {
  appContentDraftsTable,
  appContentReferencesTable,
  appContentsTable,
  appContentVersionsTable,
  appSchemaActivationsTable,
  appSchemaVersionsTable,
  appsTable,
} from './apps.schema';
import { mirrorSchemaOf } from './apps.mirror';
import { compareVersions } from './apps.versioning';

const NOT_FOUND: NotFound = 'not-found';
const TAKEN: Taken = 'taken';
const ENGINE_TAKEN: EngineTaken = 'engine-taken';
/** The unique constraint of the engine link (spec 040). */
const ENGINE_LINK_CONSTRAINT = 'apps_engine_slug_unique';
const IN_USE: InUse = 'in-use';
const NO_APP: NoApp = 'no-app';
const NO_LANGUAGE: NoLanguage = 'no-language';
const NOT_PENDING: NotPending = 'not-pending';
const HAS_LIVE: HasLive = 'live';

type Queries = Pick<Database, 'select'>;

/** Runs a write; a violation of the engine link's constraint becomes `engine-taken` (checked before `orTaken`). */
async function orEngineTaken<T>(write: () => Promise<T>): Promise<T | EngineTaken> {
  try {
    return await write();
  } catch (error: unknown) {
    if (uniqueViolationConstraint(error) === ENGINE_LINK_CONSTRAINT) return ENGINE_TAKEN;
    throw error;
  }
}

/** Whether an insert refused by a conflict hit the app's id or name (else it hit the engine link). */
async function keyTaken(db: Queries, row: AppRecord): Promise<boolean> {
  const found = await db
    .select({ id: appsTable.id })
    .from(appsTable)
    .where(or(eq(appsTable.id, row.id), eq(appsTable.name, row.name)))
    .limit(1);
  return found.length > 0;
}

/** Runs a write; a unique violation (a rename to a taken key, even a racing one) becomes `taken`. */
async function orTaken<T>(write: () => Promise<T>): Promise<T | Taken> {
  try {
    return await write();
  } catch (error: unknown) {
    // The engine link's own violation is `engine-taken` (orEngineTaken), not a taken name.
    if (isUniqueViolation(error) && uniqueViolationConstraint(error) !== ENGINE_LINK_CONSTRAINT) return TAKEN;
    throw error;
  }
}

/** Every column except the document. */
const { data: _data, ...summaryColumns } = getTableColumns(appContentsTable);
/** Every activation column except the insertion order. */
const { seq: _seq, ...activationColumns } = getTableColumns(appSchemaActivationsTable);
/** A content version's columns without its documents (with `seq`, for ordering), and whether it has a snapshot. */
const { data: _cvData, resolved: _cvResolved, ...versionColumns } = getTableColumns(appContentVersionsTable);
const versionSummaryColumns = {
  ...versionColumns,
  hasSnapshot: sql<boolean>`${appContentVersionsTable.resolved} is not null`.mapWith(Boolean),
};
/** A draft's columns without its document (with `seq`, for ordering; Git Issue #120). */
const { data: _draftData, ...draftSummaryColumns } = getTableColumns(appContentDraftsTable);

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const withoutSeq = <T extends { seq: number }>({ seq: _s, ...rest }: T): Omit<T, 'seq'> => rest;

/** Per (content, schema version), the highest seq: the live version. */
const liveSeqs = (rows: readonly { contentId: string; schemaId: string; seq: number }[]): Map<string, number> => {
  const live = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.contentId}\u0000${row.schemaId}`;
    live.set(key, Math.max(live.get(key) ?? 0, row.seq));
  }
  return live;
};
const isLiveIn = (live: Map<string, number>, row: { contentId: string; schemaId: string; seq: number }): boolean =>
  live.get(`${row.contentId}\u0000${row.schemaId}`) === row.seq;

/** `(ref_type, target_id)` is one of the targets. */
const targetFilter = (targets: readonly ReferenceTargetRecord[]): SQL | undefined =>
  or(...targets.map((t) => and(eq(appContentReferencesTable.refType, t.type), eq(appContentReferencesTable.targetId, t.id))));

/**
 * Stores a content version inside the caller's transaction: the version, its references (replacing the rows of its
 * content and schema version), and the mirror when the version is now the content's source for it (spec 017, FR-017).
 * Returns the mirror columns to set (or nothing).
 */
async function storeVersion(
  tx: Tx,
  content: { id: string; appId: string },
  version: AppContentVersionRecord,
  references: readonly NewReference[],
): Promise<Pick<AppContentRecord, 'data' | 'schemaVersion'> | undefined> {
  await tx.insert(appContentVersionsTable).values(version);
  await tx
    .delete(appContentReferencesTable)
    .where(and(eq(appContentReferencesTable.contentId, content.id), eq(appContentReferencesTable.schemaId, version.schemaId)));
  if (references.length > 0) {
    await tx
      .insert(appContentReferencesTable)
      .values(references.map((r) => ({ ...r, contentVersionId: version.id, contentId: content.id, schemaId: version.schemaId })));
  }
  const [app] = await tx.select({ activeSchemaId: appsTable.activeSchemaId }).from(appsTable).where(eq(appsTable.id, content.appId));
  const active = app?.activeSchemaId ?? null;
  const served =
    active !== null &&
    (
      await tx
        .select({ id: appContentVersionsTable.id })
        .from(appContentVersionsTable)
        .where(and(eq(appContentVersionsTable.contentId, content.id), eq(appContentVersionsTable.schemaId, active)))
        .limit(1)
    ).length > 0;
  return version.schemaId === active || !served ? { data: version.data, schemaVersion: version.schemaVersion } : undefined;
}

/** The live version (highest seq) per content of an app for one schema version: content id → seq. */
async function liveSeqsFor(tx: Queries, appId: string, schemaId: string): Promise<Map<string, number>> {
  const rows = await tx
    .select({ contentId: appContentVersionsTable.contentId, seq: sql<number>`max(${appContentVersionsTable.seq})`.mapWith(Number) })
    .from(appContentVersionsTable)
    .where(and(eq(appContentVersionsTable.appId, appId), eq(appContentVersionsTable.schemaId, schemaId)))
    .groupBy(appContentVersionsTable.contentId);
  return new Map(rows.map((r) => [r.contentId, r.seq]));
}

/**
 * Stores a pending draft inside the caller's transaction (Git Issue #120): an earlier pending draft of the same
 * content and schema version becomes `superseded` first (the unique index allows one pending draft per pair).
 */
async function storeDraft(tx: Tx, draft: NewContentDraft): Promise<AppContentDraftRecord> {
  await tx
    .update(appContentDraftsTable)
    .set({ status: 'superseded' })
    .where(
      and(
        eq(appContentDraftsTable.contentId, draft.contentId),
        eq(appContentDraftsTable.schemaId, draft.schemaId),
        eq(appContentDraftsTable.status, 'pending'),
      ),
    );
  const [stored] = await tx.insert(appContentDraftsTable).values({ ...draft, status: 'pending' }).returning();
  if (!stored) throw new Error(`The draft ${draft.id} was not stored`);
  return withoutSeq(stored);
}

/**
 * Serialises the writes of one proposed document (Git Issue #120), which has no content row to lock: its drafts, its
 * acceptance (which creates the row) and its delete.
 */
async function lockProposal(tx: Tx, contentId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`app-content-proposal:${contentId}`}))`);
}

/** Pending drafts of documents that have no content row: proposed documents (Git Issue #120). */
const proposalPending = and(
  eq(appContentDraftsTable.status, 'pending'),
  isNotNull(appContentDraftsTable.name),
  notExists(sql`select 1 from ${appContentsTable} where ${appContentsTable.id} = ${appContentDraftsTable.contentId}`),
);

/** Refuses a draft review unless the draft is a pending draft of the content (its row locked FOR UPDATE). */
async function pendingDraftIn(tx: Tx, contentId: string, draftId: string): Promise<NotFound | NotPending | undefined> {
  const [draft] = await tx
    .select({ status: appContentDraftsTable.status })
    .from(appContentDraftsTable)
    .where(and(eq(appContentDraftsTable.contentId, contentId), eq(appContentDraftsTable.id, draftId)))
    .for('update');
  if (!draft) return NOT_FOUND;
  return draft.status === 'pending' ? undefined : NOT_PENDING;
}

/** The blocking contents of an app for a schema version (contract §8.1a), inside the caller's transaction. */
async function blockingFor(tx: Queries, appId: string, schemaId: string): Promise<{ blocking: BlockingContentRecord[]; live: Map<string, number> }> {
  const contents = await tx
    .select({
      id: appContentsTable.id,
      name: appContentsTable.name,
      langCode: appContentsTable.langCode,
      updatedAt: appContentsTable.updatedAt,
      syncedAt: appContentsTable.syncedAt,
    })
    .from(appContentsTable)
    .where(eq(appContentsTable.appId, appId));
  const live = await liveSeqsFor(tx, appId, schemaId);
  return { blocking: blockingContentsOf(contents, new Set(live.keys())), live };
}

/**
 * Inserts a schema version inside the caller's transaction (contract §3.4 "Rules on save", checked with the app row
 * locked); the app's first version is also activated.
 */
async function writeSchemaVersion(
  tx: Tx,
  row: NewSchemaVersion,
  baseRevision: number | null,
  { activationId, schemaFetchedAt = null }: InsertSchemaVersionOptions,
): Promise<SchemaVersionWrite> {
  // The app row lock serialises saves (and activations) of one app.
  const [app] = await tx.select({ id: appsTable.id }).from(appsTable).where(eq(appsTable.id, row.appId)).for('update');
  if (!app) return { outcome: 'not-found' };
  const own = await tx
    .select({ revision: appSchemaVersionsTable.revision, schemaVersion: appSchemaVersionsTable.schemaVersion })
    .from(appSchemaVersionsTable)
    .where(eq(appSchemaVersionsTable.appId, row.appId));
  const latest = own.reduce<(typeof own)[number] | undefined>((a, v) => (a === undefined || v.revision > a.revision ? v : a), undefined);
  if ((latest?.revision ?? null) !== baseRevision) return { outcome: 'conflict', latestRevision: latest?.revision ?? null };
  const taken = own.find((v) => v.schemaVersion === row.schemaVersion);
  if (taken) return { outcome: 'version-taken', revision: taken.revision };
  if (latest && compareVersions(row.schemaVersion, latest.schemaVersion) <= 0) {
    return { outcome: 'version-not-greater', latestSchemaVersion: latest.schemaVersion };
  }
  const [version] = await tx
    .insert(appSchemaVersionsTable)
    .values({ ...row, revision: (latest?.revision ?? 0) + 1 })
    .returning();
  if (!version) throw new Error('The schema version insert returned no row');
  const first = latest === undefined;
  if (first) {
    await tx
      .update(appsTable)
      .set({
        activeSchemaId: version.id,
        schema: mirrorSchemaOf(version.compiled),
        schemaVersion: version.schemaVersion,
        schemaFetchedAt,
        updatedAt: version.createdAt,
      })
      .where(eq(appsTable.id, row.appId));
    await tx.insert(appSchemaActivationsTable).values({
      id: activationId,
      appId: version.appId,
      schemaId: version.id,
      revision: version.revision,
      previousSchemaId: null,
      activatedAt: version.createdAt,
      activatedBy: version.createdBy,
    });
  }
  return { outcome: 'inserted', version, activated: first };
}

export interface PostgresAppsOptions {
  /**
   * Locks the referenced phonics rows FOR SHARE inside the write's transaction and returns the keys (`type:id`) of
   * those that exist (phonics' `lockReferenceTargets`, wired in src/shared/data/repositories.ts), so a delete of a
   * referenced item and the save that references it cannot both succeed (spec 019 R6a). Default: every target exists.
   */
  lockReferenceTargets?: (tx: Tx, targets: readonly ReferenceTargetRecord[]) => Promise<Set<string>>;
  /**
   * Locks the language row FOR SHARE inside the write's transaction and says whether it exists (the languages
   * feature's `lockLanguageForShare`, wired in src/shared/data/repositories.ts). Default: every language exists.
   */
  lockLanguage?: (tx: Queries, code: string) => Promise<boolean>;
}

/**
 * Contents in a language, inside the caller's transaction: the languages feature counts them after locking the
 * language row, so a racing content write is either seen or refused.
 */
export async function countAppContentRows(tx: Queries, langCode: string): Promise<number> {
  return (await tx.select({ n: count() }).from(appContentsTable).where(eq(appContentsTable.langCode, langCode)))[0]?.n ?? 0;
}

/** Distinct contents with a live version referencing any target, inside the caller's transaction (spec 019 R6a). */
export async function countReferencesIn(tx: Queries, targets: readonly ReferenceTargetRecord[]): Promise<number> {
  if (targets.length === 0) return 0;
  const [row] = await tx
    .select({ n: countDistinct(appContentReferencesTable.contentId) })
    .from(appContentReferencesTable)
    .innerJoin(appContentsTable, eq(appContentsTable.id, appContentReferencesTable.contentId))
    .where(targetFilter(targets));
  return row?.n ?? 0;
}

/** The references whose targets no longer exist (locks the others), in the caller's transaction. */
async function goneReferences(
  tx: Tx,
  lock: PostgresAppsOptions['lockReferenceTargets'],
  references: readonly NewReference[],
): Promise<ReferencesGone | undefined> {
  if (!lock || references.length === 0) return undefined;
  const found = await lock(tx, references.map((r) => ({ type: r.refType, id: r.targetId })));
  const gone = references.filter((r) => !found.has(`${r.refType}:${r.targetId}`));
  return gone.length === 0 ? undefined : { referencesGone: gone.map((r) => ({ path: r.path, refType: r.refType, targetId: r.targetId })) };
}

/**
 * Postgres implementation of AppsRepository; behaves like the mock (apps.repository.feature). A content write locks
 * its app row and its language row FOR SHARE; an app delete locks the app row FOR UPDATE before counting contents,
 * so a racing content insert is either seen by the delete or refused (research R7).
 */
export function createPostgresAppsRepository(
  db: Database,
  { lockLanguage = () => Promise.resolve(true), lockReferenceTargets }: PostgresAppsOptions = {},
): AppsRepository {
  const findApp = async (id: string) => (await db.select().from(appsTable).where(eq(appsTable.id, id)))[0];
  const findContent = async (id: string) =>
    (await db.select().from(appContentsTable).where(eq(appContentsTable.id, id)))[0];

  /** A proposed document's acceptance (Git Issue #120): its draft must be pending, then its row and first version. */
  const acceptProposal = async (
    tx: Tx,
    draftId: string,
    row: AppContentRecord,
    first: FirstContentVersion,
  ): Promise<AppContentRecord | NotFound | NotPending | NoApp | NoLanguage | Taken | ReferencesGone> => {
    await lockProposal(tx, row.id);
    const refused = await pendingDraftIn(tx, row.id, draftId);
    if (refused !== undefined) return refused;
    return insertContentIn(tx, row, first);
  };

  /** `insertContent` inside the caller's transaction (also a proposed document's acceptance, Git Issue #120). */
  const insertContentIn = async (
    tx: Tx,
    row: AppContentRecord,
    first: FirstContentVersion | undefined,
  ): Promise<AppContentRecord | NoApp | NoLanguage | Taken | ReferencesGone> => {
    const app = await tx.select({ id: appsTable.id }).from(appsTable).where(eq(appsTable.id, row.appId)).for('share');
    if (app.length === 0) return NO_APP;
    if (!(await lockLanguage(tx, row.langCode))) return NO_LANGUAGE;
    const gone = first && (await goneReferences(tx, lockReferenceTargets, first.references));
    if (gone) return gone;
    const [inserted] = await tx.insert(appContentsTable).values({ ...row, syncedAt: row.updatedAt }).onConflictDoNothing().returning();
    if (!inserted) return TAKEN;
    if (!first) return inserted;
    const mirror = await storeVersion(tx, inserted, first.version, first.references);
    if (!mirror) return inserted;
    return (await tx.update(appContentsTable).set(mirror).where(eq(appContentsTable.id, row.id)).returning())[0] ?? inserted;
  };

  /**
   * A content version's write inside the caller's transaction, with the content row locked (`insertContentVersion`'s
   * rules); `before` runs once the row is locked and may refuse the write.
   */
  const writeVersion = async <R>(
    tx: Tx,
    contentId: string,
    version: AppContentVersionRecord,
    references: readonly NewReference[],
    patch: ContentVersionPatch,
    before: () => Promise<R | undefined> = () => Promise.resolve(undefined),
  ): Promise<AppContentRecord | NotFound | NoLanguage | ReferencesGone | R> => {
    const [current] = await tx.select().from(appContentsTable).where(eq(appContentsTable.id, contentId)).for('update');
    if (!current) return NOT_FOUND;
    const refused = await before();
    if (refused !== undefined) return refused;
    // An activation of the app waits for this write, and this write for it (the app row).
    await tx.select({ id: appsTable.id }).from(appsTable).where(eq(appsTable.id, current.appId)).for('share');
    if (patch.langCode !== undefined && patch.langCode !== current.langCode && !(await lockLanguage(tx, patch.langCode))) {
      return NO_LANGUAGE;
    }
    const gone = await goneReferences(tx, lockReferenceTargets, references);
    if (gone) return gone;
    const mirror = await storeVersion(tx, current, version, references);
    return (
      (
        await tx
          .update(appContentsTable)
          .set({ ...patch, ...mirror, syncedAt: patch.updatedAt })
          .where(eq(appContentsTable.id, contentId))
          .returning()
      )[0] ?? NOT_FOUND
    );
  };


  return {
    listApps: async () => (await db.select().from(appsTable)).sort(byAppName),
    contentCounts: async () =>
      new Map(
        (
          await db.select({ appId: appContentsTable.appId, n: count() }).from(appContentsTable).groupBy(appContentsTable.appId)
        ).map((row) => [row.appId, row.n]),
      ),
    findApp,
    insertApp: (row, first) =>
      orTaken(() =>
        db.transaction(async (tx): Promise<AppRecord | Taken | EngineTaken> => {
          const [inserted] = await tx.insert(appsTable).values(row).onConflictDoNothing().returning();
          // Refused: a taken id or name wins over a taken engine (spec 040), as in the mock. Without a link the conflict
          // can only be the id or name, even if that row was deleted since (review T006).
          if (!inserted) return row.engineSlug !== null && !(await keyTaken(tx, row)) ? ENGINE_TAKEN : TAKEN;
          if (!first) return inserted;
          const write = await writeSchemaVersion(tx, { ...first.version, appId: row.id }, null, first);
          // Cannot happen for a new app; throwing rolls the app back with it.
          if (write.outcome !== 'inserted') throw new Error(`The first schema version was refused: ${write.outcome}`);
          return (await tx.select().from(appsTable).where(eq(appsTable.id, row.id)))[0] ?? inserted;
        }),
      ),
    updateApp: async (id, patch) =>
      Object.keys(patch).length === 0
        ? ((await findApp(id)) ?? NOT_FOUND)
        : orEngineTaken(() =>
            orTaken(async () => (await db.update(appsTable).set(patch).where(eq(appsTable.id, id)).returning())[0] ?? NOT_FOUND),
          ),
    updateAppWithVersion: (id, patch, version) =>
      orEngineTaken(() =>
        orTaken(() =>
          db.transaction(async (tx): Promise<AppRecord | NotFound | RefusedSchemaVersionWrite> => {
            if (version) {
              // Locks the app row and applies the rules on save; a refused version has written nothing.
              const write = await writeSchemaVersion(tx, version.row, version.baseRevision, version.options);
              if (write.outcome === 'not-found') return NOT_FOUND;
              if (write.outcome !== 'inserted') return write;
            }
            // A taken name or engine throws here, and the transaction takes the version back with the change.
            const [app] =
              Object.keys(patch).length === 0
                ? await tx.select().from(appsTable).where(eq(appsTable.id, id))
                : await tx.update(appsTable).set(patch).where(eq(appsTable.id, id)).returning();
            return app ?? NOT_FOUND;
          }),
        ),
      ),
    findAppByEngine: async (engineSlug) => (await db.select().from(appsTable).where(eq(appsTable.engineSlug, engineSlug)))[0],
    deleteApp: (id) =>
      db.transaction(async (tx): Promise<AppRecord | NotFound | InUse> => {
        const [app] = await tx.select().from(appsTable).where(eq(appsTable.id, id)).for('update');
        if (!app) return NOT_FOUND;
        const used = await tx
          .select({ id: appContentsTable.id })
          .from(appContentsTable)
          .where(eq(appContentsTable.appId, id))
          .limit(1);
        if (used.length > 0) return IN_USE;
        await tx.delete(appSchemaActivationsTable).where(eq(appSchemaActivationsTable.appId, id));
        await tx.delete(appSchemaVersionsTable).where(eq(appSchemaVersionsTable.appId, id));
        await tx.delete(appsTable).where(eq(appsTable.id, id));
        return app;
      }),

    listSchemaVersions: async (appId) => {
      const [app] = await db.select({ activeSchemaId: appsTable.activeSchemaId }).from(appsTable).where(eq(appsTable.id, appId));
      const versions = await db.select().from(appSchemaVersionsTable).where(eq(appSchemaVersionsTable.appId, appId));
      if (versions.length === 0) return [];
      const total = (await db.select({ n: count() }).from(appContentsTable).where(eq(appContentsTable.appId, appId)))[0]?.n ?? 0;
      // Contents of the app (still existing) with at least one content version for each schema version.
      const withVersion = new Map(
        (
          await db
            .select({ schemaId: appContentVersionsTable.schemaId, n: countDistinct(appContentVersionsTable.contentId) })
            .from(appContentVersionsTable)
            .innerJoin(appContentsTable, eq(appContentsTable.id, appContentVersionsTable.contentId))
            .where(
              and(
                eq(appContentVersionsTable.appId, appId),
                inArray(
                  appContentVersionsTable.schemaId,
                  versions.map((v) => v.id),
                ),
              ),
            )
            .groupBy(appContentVersionsTable.schemaId)
        ).map((row) => [row.schemaId, row.n]),
      );
      const latest = Math.max(...versions.map((v) => v.revision));
      return versions
        .map((v) => {
          const contentCount = withVersion.get(v.id) ?? 0;
          return {
            ...versionSummaryOf(v),
            active: app?.activeSchemaId === v.id,
            latest: v.revision === latest,
            contentCount,
            missingContentCount: total - contentCount,
          };
        })
        .sort(byRevisionDesc);
    },
    findSchemaVersion: async (appId, revision) =>
      (
        await db
          .select()
          .from(appSchemaVersionsTable)
          .where(and(eq(appSchemaVersionsTable.appId, appId), eq(appSchemaVersionsTable.revision, revision)))
      )[0],
    findSchemaVersionById: async (id) => (await db.select().from(appSchemaVersionsTable).where(eq(appSchemaVersionsTable.id, id)))[0],
    insertSchemaVersion: (row, baseRevision, options) => db.transaction((tx) => writeSchemaVersion(tx, row, baseRevision, options)),
    readiness: async (appId, schemaId) => (await blockingFor(db, appId, schemaId)).blocking,
    activateSchemaVersion: (appId, schemaId, { activationId, by, at, schemaFetchedAt }) =>
      db.transaction(async (tx): Promise<ActivationWrite> => {
        // The app row lock serialises activations, saves and content writes of the app (they lock it FOR SHARE).
        const [app] = await tx.select().from(appsTable).where(eq(appsTable.id, appId)).for('update');
        if (!app) return { outcome: 'not-found' };
        const [target] = await tx
          .select()
          .from(appSchemaVersionsTable)
          .where(and(eq(appSchemaVersionsTable.id, schemaId), eq(appSchemaVersionsTable.appId, appId)));
        if (!target) return { outcome: 'not-found' };
        if (app.activeSchemaId === schemaId) return { outcome: 'already-active' };
        const { blocking, live } = await blockingFor(tx, appId, schemaId);
        if (blocking.length > 0) return { outcome: 'blocked', blocking };
        await tx
          .update(appsTable)
          .set({
            activeSchemaId: schemaId,
            schema: mirrorSchemaOf(target.compiled),
            schemaVersion: target.schemaVersion,
            schemaFetchedAt,
            updatedAt: at,
          })
          .where(eq(appsTable.id, appId));
        if (live.size > 0) {
          const sources = await tx
            .select({ contentId: appContentVersionsTable.contentId, data: appContentVersionsTable.data, schemaVersion: appContentVersionsTable.schemaVersion })
            .from(appContentVersionsTable)
            .where(inArray(appContentVersionsTable.seq, [...live.values()]));
          for (const source of sources) {
            await tx
              .update(appContentsTable)
              .set({ data: source.data, schemaVersion: source.schemaVersion, syncedAt: sql`${appContentsTable.updatedAt}` })
              .where(eq(appContentsTable.id, source.contentId));
          }
        }
        const [activation] = await tx
          .insert(appSchemaActivationsTable)
          .values({
            id: activationId,
            appId,
            schemaId,
            revision: target.revision,
            previousSchemaId: app.activeSchemaId,
            activatedAt: at,
            activatedBy: by,
          })
          .returning(activationColumns);
        if (!activation) throw new Error('The activation insert returned no row');
        return { outcome: 'activated', activation };
      }),
    listSchemaHeads: async () => {
      const rows = await db
        .select({
          appId: appSchemaVersionsTable.appId,
          id: appSchemaVersionsTable.id,
          revision: appSchemaVersionsTable.revision,
          activeSchemaId: appsTable.activeSchemaId,
        })
        .from(appSchemaVersionsTable)
        .innerJoin(appsTable, eq(appsTable.id, appSchemaVersionsTable.appId));
      const heads = new Map<string, { activeRevision: number | null; latestRevision: number }>();
      for (const row of rows) {
        const head = heads.get(row.appId) ?? { activeRevision: null, latestRevision: 0 };
        if (row.activeSchemaId === row.id) head.activeRevision = row.revision;
        head.latestRevision = Math.max(head.latestRevision, row.revision);
        heads.set(row.appId, head);
      }
      return heads;
    },
    listActivations: async (appId): Promise<AppSchemaActivationRecord[]> =>
      db
        .select(activationColumns)
        .from(appSchemaActivationsTable)
        .where(eq(appSchemaActivationsTable.appId, appId))
        .orderBy(desc(appSchemaActivationsTable.activatedAt), desc(appSchemaActivationsTable.seq)),

    listContents: async (appId, langCode) =>
      (
        await db
          .select(summaryColumns)
          .from(appContentsTable)
          .where(
            langCode === undefined
              ? eq(appContentsTable.appId, appId)
              : and(eq(appContentsTable.appId, appId), eq(appContentsTable.langCode, langCode)),
          )
      ).sort(byContentName),
    findContent,
    insertContent: (row, first) => db.transaction((tx) => insertContentIn(tx, row, first)),
    updateContent: async (id, patch) =>
      Object.keys(patch).length === 0
        ? ((await findContent(id)) ?? NOT_FOUND)
        : orTaken(() =>
            db.transaction(async (tx): Promise<AppContentRecord | NotFound | NoLanguage> => {
              const [current] = await tx.select().from(appContentsTable).where(eq(appContentsTable.id, id)).for('update');
              if (!current) return NOT_FOUND;
              if (patch.langCode !== undefined && patch.langCode !== current.langCode && !(await lockLanguage(tx, patch.langCode))) {
                return NO_LANGUAGE;
              }
              const syncedAt = patch.syncedAt === undefined ? (patch.updatedAt ?? current.updatedAt) : patch.syncedAt;
              return (
                (await tx.update(appContentsTable).set({ ...patch, syncedAt }).where(eq(appContentsTable.id, id)).returning())[0] ??
                NOT_FOUND
              );
            }),
          ),
    deleteContent: (id, options = {}) =>
      db.transaction(async (tx): Promise<AppContentRecord | NotFound | HasLive> => {
        if (options.keepLive) {
          // The row lock makes a racing version write (which locks it too) wait, or come first and be seen.
          const [row] = await tx.select({ id: appContentsTable.id }).from(appContentsTable).where(eq(appContentsTable.id, id)).for('update');
          if (!row) return NOT_FOUND;
          const live = await tx
            .select({ id: appContentVersionsTable.id })
            .from(appContentVersionsTable)
            .where(eq(appContentVersionsTable.contentId, id))
            .limit(1);
          if (live.length > 0) return HAS_LIVE;
        }
        const [deleted] = await tx.delete(appContentsTable).where(eq(appContentsTable.id, id)).returning();
        if (!deleted) return NOT_FOUND;
        await tx.delete(appContentReferencesTable).where(eq(appContentReferencesTable.contentId, id));
        await tx.delete(appContentVersionsTable).where(eq(appContentVersionsTable.contentId, id));
        await tx.delete(appContentDraftsTable).where(eq(appContentDraftsTable.contentId, id));
        return deleted;
      }),

    insertContentVersion: (contentId, version, references, patch) =>
      orTaken(() => db.transaction((tx) => writeVersion(tx, contentId, version, references, patch))),
    insertDraft: (draft) =>
      db.transaction(async (tx): Promise<AppContentDraftRecord | NotFound | NoApp | NoLanguage | Taken> => {
        const { name, langCode } = draft;
        if (name === null || langCode === null) {
          // The content row's lock serialises the drafts of one document (and a delete of it).
          const [current] = await tx.select({ id: appContentsTable.id }).from(appContentsTable).where(eq(appContentsTable.id, draft.contentId)).for('update');
          if (!current) return NOT_FOUND;
          return storeDraft(tx, draft);
        }
        // A proposed document: no content row yet.
        await lockProposal(tx, draft.contentId);
        const app = await tx.select({ id: appsTable.id }).from(appsTable).where(eq(appsTable.id, draft.appId)).for('share');
        if (app.length === 0) return NO_APP;
        if (!(await lockLanguage(tx, langCode))) return NO_LANGUAGE;
        const content = await tx
          .select({ id: appContentsTable.id })
          .from(appContentsTable)
          .where(
            or(
              eq(appContentsTable.id, draft.contentId),
              and(eq(appContentsTable.appId, draft.appId), eq(appContentsTable.langCode, langCode), eq(appContentsTable.name, name)),
            ),
          )
          .limit(1);
        if (content.length > 0) return TAKEN;
        const other = await tx
          .select({ id: appContentDraftsTable.id })
          .from(appContentDraftsTable)
          .where(
            and(
              proposalPending,
              eq(appContentDraftsTable.appId, draft.appId),
              eq(appContentDraftsTable.langCode, langCode),
              eq(appContentDraftsTable.name, name),
              ne(appContentDraftsTable.contentId, draft.contentId),
            ),
          )
          .limit(1);
        if (other.length > 0) return TAKEN;
        return storeDraft(tx, draft);
      }),
    findDraft: async (contentId, draftId) => {
      const [row] = await db
        .select()
        .from(appContentDraftsTable)
        .where(and(eq(appContentDraftsTable.contentId, contentId), eq(appContentDraftsTable.id, draftId)));
      return row ? withoutSeq(row) : undefined;
    },
    listDrafts: async (contentIds) => {
      const out = new Map<string, AppContentDraftSummaryRecord[]>();
      if (contentIds.length === 0) return out;
      const rows = await db
        .select(draftSummaryColumns)
        .from(appContentDraftsTable)
        .where(inArray(appContentDraftsTable.contentId, [...contentIds]))
        .orderBy(desc(appContentDraftsTable.seq));
      for (const row of rows) out.set(row.contentId, [...(out.get(row.contentId) ?? []), withoutSeq(row)]);
      return out;
    },
    listProposals: async (appId, langCode) =>
      (
        await db
          .select(draftSummaryColumns)
          .from(appContentDraftsTable)
          .where(
            and(
              proposalPending,
              eq(appContentDraftsTable.appId, appId),
              langCode === undefined ? undefined : eq(appContentDraftsTable.langCode, langCode),
            ),
          )
          .orderBy(desc(appContentDraftsTable.seq))
      ).map(withoutSeq),
    deleteProposal: (contentId) =>
      db.transaction(async (tx): Promise<Deleted | NotFound> => {
        await lockProposal(tx, contentId);
        const [content] = await tx.select({ id: appContentsTable.id }).from(appContentsTable).where(eq(appContentsTable.id, contentId));
        if (content) return NOT_FOUND;
        const deleted = await tx.delete(appContentDraftsTable).where(eq(appContentDraftsTable.contentId, contentId)).returning({ id: appContentDraftsTable.id });
        return deleted.length > 0 ? 'deleted' : NOT_FOUND;
      }),
    acceptDraft: (contentId, draftId, version, references, patch, review, newContent) =>
      orTaken(() =>
        db.transaction(async (tx) => {
          const written = newContent
            ? await acceptProposal(tx, draftId, newContent, { version, references })
            : await writeVersion(tx, contentId, version, references, patch, () => pendingDraftIn(tx, contentId, draftId));
          if (typeof written === 'object' && !('referencesGone' in written)) {
            await tx
              .update(appContentDraftsTable)
              .set({ status: 'accepted', reviewedBy: review.by, reviewedAt: review.at })
              .where(eq(appContentDraftsTable.id, draftId));
          }
          return written;
        }),
      ),
    discardDraft: (contentId, draftId, review) =>
      db.transaction(async (tx): Promise<AppContentDraftRecord | NotFound | NotPending> => {
        const [current] = await tx.select({ id: appContentsTable.id }).from(appContentsTable).where(eq(appContentsTable.id, contentId)).for('update');
        // A proposed document has no row: its own lock instead.
        if (!current) await lockProposal(tx, contentId);
        const refused = await pendingDraftIn(tx, contentId, draftId);
        if (refused !== undefined) return refused;
        const [discarded] = await tx
          .update(appContentDraftsTable)
          .set({ status: 'discarded', reviewedBy: review.by, reviewedAt: review.at })
          .where(eq(appContentDraftsTable.id, draftId))
          .returning();
        return discarded ? withoutSeq(discarded) : NOT_FOUND;
      }),
    listContentVersions: async (contentId) => {
      const rows = await db
        .select(versionSummaryColumns)
        .from(appContentVersionsTable)
        .where(eq(appContentVersionsTable.contentId, contentId))
        .orderBy(desc(appContentVersionsTable.seq));
      const live = liveSeqs(rows);
      return rows.map((row) => ({ ...withoutSeq(row), live: isLiveIn(live, row) }));
    },
    findContentVersion: async (contentId, versionId) => {
      const [row] = await db
        .select()
        .from(appContentVersionsTable)
        .where(and(eq(appContentVersionsTable.contentId, contentId), eq(appContentVersionsTable.id, versionId)));
      if (!row) return undefined;
      const [newest] = await db
        .select({ seq: appContentVersionsTable.seq })
        .from(appContentVersionsTable)
        .where(and(eq(appContentVersionsTable.contentId, contentId), eq(appContentVersionsTable.schemaId, row.schemaId)))
        .orderBy(desc(appContentVersionsTable.seq))
        .limit(1);
      return { ...withoutSeq(row), live: newest?.seq === row.seq };
    },
    liveContentVersions: async (contentIds) => {
      const out = new Map<string, AppContentVersionSummaryRecord[]>();
      if (contentIds.length === 0) return out;
      const rows = await db
        .select(versionSummaryColumns)
        .from(appContentVersionsTable)
        .where(inArray(appContentVersionsTable.contentId, [...contentIds]))
        .orderBy(desc(appContentVersionsTable.seq));
      const live = liveSeqs(rows);
      for (const row of rows) {
        if (!isLiveIn(live, row)) continue;
        out.set(row.contentId, [...(out.get(row.contentId) ?? []), withoutSeq(row)]);
      }
      return out;
    },
    liveContentVersion: async (contentId, schemaId) => {
      const [row] = await db
        .select()
        .from(appContentVersionsTable)
        .where(and(eq(appContentVersionsTable.contentId, contentId), eq(appContentVersionsTable.schemaId, schemaId)))
        .orderBy(desc(appContentVersionsTable.seq))
        .limit(1);
      return row ? withoutSeq(row) : undefined;
    },
    listReferences: async (ids) => {
      if (ids.length === 0) return [];
      const rows = await db.select().from(appContentReferencesTable).where(inArray(appContentReferencesTable.contentVersionId, [...ids]));
      const order = new Map(ids.map((id, i) => [id, i]));
      return rows.sort(
        (a, b) => (order.get(a.contentVersionId) ?? 0) - (order.get(b.contentVersionId) ?? 0) || byCodeUnits(a.path, b.path),
      );
    },
    countReferences: (targets) => countReferencesIn(db, targets),
    targetApps: async () =>
      db
        .selectDistinct({
          refType: appContentReferencesTable.refType,
          targetId: appContentReferencesTable.targetId,
          appId: appsTable.id,
          appName: appsTable.name,
        })
        .from(appContentReferencesTable)
        .innerJoin(appContentsTable, eq(appContentsTable.id, appContentReferencesTable.contentId))
        .innerJoin(appsTable, eq(appsTable.id, appContentsTable.appId)),
    appExists: async (id) => (await findApp(id)) !== undefined,
    findUsages: async (targets) => {
      if (targets.length === 0) return [];
      const rows = await db
        .select({
          contentVersionId: appContentReferencesTable.contentVersionId,
          path: appContentReferencesTable.path,
          type: appContentReferencesTable.refType,
          id: appContentReferencesTable.targetId,
          contentId: appContentsTable.id,
          contentName: appContentsTable.name,
          langCode: appContentsTable.langCode,
          appId: appsTable.id,
          appName: appsTable.name,
          activeSchemaId: appsTable.activeSchemaId,
          schemaId: appSchemaVersionsTable.id,
          schemaRevision: appSchemaVersionsTable.revision,
          schemaVersion: appSchemaVersionsTable.schemaVersion,
        })
        .from(appContentReferencesTable)
        .innerJoin(appContentsTable, eq(appContentsTable.id, appContentReferencesTable.contentId))
        .innerJoin(appsTable, eq(appsTable.id, appContentsTable.appId))
        .innerJoin(appSchemaVersionsTable, eq(appSchemaVersionsTable.id, appContentReferencesTable.schemaId))
        .where(targetFilter(targets));
      const usages = new Map<string, UsageRecord>();
      for (const row of rows) {
        const usage = usages.get(row.contentVersionId) ?? {
          appId: row.appId,
          appName: row.appName,
          contentId: row.contentId,
          contentName: row.contentName,
          langCode: row.langCode,
          contentVersionId: row.contentVersionId,
          schemaId: row.schemaId,
          schemaRevision: row.schemaRevision,
          schemaVersion: row.schemaVersion,
          active: row.activeSchemaId === row.schemaId,
          references: [],
        };
        usage.references.push({ path: row.path, type: row.type, id: row.id });
        usages.set(row.contentVersionId, usage);
      }
      return [...usages.values()]
        .map((u) => ({ ...u, references: u.references.sort((a, b) => byCodeUnits(a.path, b.path)) }))
        .sort(byUsage);
    },
    unsyncedContents: async (appId) => {
      const unsynced = or(isNull(appContentsTable.syncedAt), ne(appContentsTable.syncedAt, appContentsTable.updatedAt));
      const rows = await db
        .select()
        .from(appContentsTable)
        .where(appId === undefined ? unsynced : and(eq(appContentsTable.appId, appId), unsynced));
      return rows.sort((a, b) => byCodeUnits(a.id, b.id));
    },
    sweepOrphans: () =>
      db.transaction(async (tx) => {
        const contentGone = (column: typeof appContentVersionsTable.contentId | typeof appContentReferencesTable.contentId) =>
          notExists(tx.select({ one: sql`1` }).from(appContentsTable).where(eq(appContentsTable.id, column)));
        const appGone = (column: typeof appSchemaVersionsTable.appId | typeof appSchemaActivationsTable.appId) =>
          notExists(tx.select({ one: sql`1` }).from(appsTable).where(eq(appsTable.id, column)));
        const references = await tx
          .delete(appContentReferencesTable)
          .where(contentGone(appContentReferencesTable.contentId))
          .returning({ id: appContentReferencesTable.contentVersionId });
        const contentVersions = await tx
          .delete(appContentVersionsTable)
          .where(contentGone(appContentVersionsTable.contentId))
          .returning({ id: appContentVersionsTable.id });
        const activations = await tx
          .delete(appSchemaActivationsTable)
          .where(appGone(appSchemaActivationsTable.appId))
          .returning({ id: appSchemaActivationsTable.id });
        const schemaVersions = await tx
          .delete(appSchemaVersionsTable)
          .where(appGone(appSchemaVersionsTable.appId))
          .returning({ id: appSchemaVersionsTable.id });
        return {
          contentVersions: contentVersions.length,
          references: references.length,
          schemaVersions: schemaVersions.length,
          activations: activations.length,
        };
      }),

    countByLanguage: (langCode) => countAppContentRows(db, langCode),
  };
}

/** Loads the seed; existing rows are left as they are. A seed content is added only when its app is the seed's own. */
export async function seedApps(db: Database, seed: AppsSeed = appsFixtures()): Promise<void> {
  await insertMissing(db, appsTable, seed.apps);
  const appIds = new Set((await db.select({ id: appsTable.id }).from(appsTable)).map((row) => row.id));
  const ownApp = (row: { appId: string }): boolean => appIds.has(row.appId);
  await insertMissing(db, appContentsTable, seed.contents.filter(ownApp));
  await insertMissing(db, appSchemaVersionsTable, seed.schemaVersions.filter(ownApp));
  await insertMissing(db, appSchemaActivationsTable, seed.activations.filter(ownApp));
  const contentIds = new Set((await db.select({ id: appContentsTable.id }).from(appContentsTable)).map((row) => row.id));
  const ownContent = (row: { contentId: string }): boolean => contentIds.has(row.contentId);
  await insertMissing(db, appContentVersionsTable, seed.contentVersions.filter(ownContent));
  await insertMissing(db, appContentReferencesTable, seed.references.filter(ownContent));
}
