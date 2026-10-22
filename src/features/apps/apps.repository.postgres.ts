import { and, count, countDistinct, desc, eq, getTableColumns, inArray } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing, isUniqueViolation } from '@/shared/db/rows';
import { appsFixtures } from './apps.fixtures';
import {
  byAppName,
  byContentName,
  byRevisionDesc,
  versionSummaryOf,
  type AppContentRecord,
  type AppRecord,
  type AppSchemaActivationRecord,
  type AppsRepository,
  type AppsSeed,
  type InUse,
  type NoApp,
  type NoLanguage,
  type NotFound,
  type SchemaVersionWrite,
  type Taken,
} from './apps.repository';
import { appContentsTable, appContentVersionsTable, appSchemaActivationsTable, appSchemaVersionsTable, appsTable } from './apps.schema';
import { compareVersions } from './apps.versioning';

const NOT_FOUND: NotFound = 'not-found';
const TAKEN: Taken = 'taken';
const IN_USE: InUse = 'in-use';
const NO_APP: NoApp = 'no-app';
const NO_LANGUAGE: NoLanguage = 'no-language';

type Queries = Pick<Database, 'select'>;

/** Runs a write; a unique violation (a rename to a taken key, even a racing one) becomes `taken`. */
async function orTaken<T>(write: () => Promise<T>): Promise<T | Taken> {
  try {
    return await write();
  } catch (error: unknown) {
    if (isUniqueViolation(error)) return TAKEN;
    throw error;
  }
}

/** Every column except the document. */
const { data: _data, ...summaryColumns } = getTableColumns(appContentsTable);
/** Every activation column except the insertion order. */
const { seq: _seq, ...activationColumns } = getTableColumns(appSchemaActivationsTable);

export interface PostgresAppsOptions {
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

/**
 * Postgres implementation of AppsRepository; behaves like the mock (apps.repository.feature). A content write locks
 * its app row and its language row FOR SHARE; an app delete locks the app row FOR UPDATE before counting contents,
 * so a racing content insert is either seen by the delete or refused (research R7).
 */
export function createPostgresAppsRepository(
  db: Database,
  { lockLanguage = () => Promise.resolve(true) }: PostgresAppsOptions = {},
): AppsRepository {
  const findApp = async (id: string) => (await db.select().from(appsTable).where(eq(appsTable.id, id)))[0];
  const findContent = async (id: string) =>
    (await db.select().from(appContentsTable).where(eq(appContentsTable.id, id)))[0];

  return {
    listApps: async () => (await db.select().from(appsTable)).sort(byAppName),
    contentCounts: async () =>
      new Map(
        (
          await db.select({ appId: appContentsTable.appId, n: count() }).from(appContentsTable).groupBy(appContentsTable.appId)
        ).map((row) => [row.appId, row.n]),
      ),
    findApp,
    insertApp: async (row) => (await db.insert(appsTable).values(row).onConflictDoNothing().returning())[0] ?? TAKEN,
    updateApp: async (id, patch) =>
      Object.keys(patch).length === 0
        ? ((await findApp(id)) ?? NOT_FOUND)
        : orTaken(async () => (await db.update(appsTable).set(patch).where(eq(appsTable.id, id)).returning())[0] ?? NOT_FOUND),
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
    insertSchemaVersion: (row, baseRevision, { activationId, schemaFetchedAt = null }) =>
      db.transaction(async (tx): Promise<SchemaVersionWrite> => {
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
              schema: version.compiled,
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
    insertContent: (row) =>
      db.transaction(async (tx): Promise<AppContentRecord | NoApp | NoLanguage | Taken> => {
        const app = await tx.select({ id: appsTable.id }).from(appsTable).where(eq(appsTable.id, row.appId)).for('share');
        if (app.length === 0) return NO_APP;
        if (!(await lockLanguage(tx, row.langCode))) return NO_LANGUAGE;
        return (await tx.insert(appContentsTable).values(row).onConflictDoNothing().returning())[0] ?? TAKEN;
      }),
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
              return (await tx.update(appContentsTable).set(patch).where(eq(appContentsTable.id, id)).returning())[0] ?? NOT_FOUND;
            }),
          ),
    deleteContent: async (id) =>
      (await db.delete(appContentsTable).where(eq(appContentsTable.id, id)).returning())[0] ?? NOT_FOUND,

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
}
