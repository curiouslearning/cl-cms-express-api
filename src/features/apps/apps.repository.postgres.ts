import { and, count, eq, getTableColumns } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing, isUniqueViolation } from '@/shared/db/rows';
import { appsFixtures } from './apps.fixtures';
import {
  byAppName,
  byContentName,
  type AppContentRecord,
  type AppRecord,
  type AppsRepository,
  type AppsSeed,
  type InUse,
  type NoApp,
  type NoLanguage,
  type NotFound,
  type Taken,
} from './apps.repository';
import { appContentsTable, appsTable } from './apps.schema';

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
        await tx.delete(appsTable).where(eq(appsTable.id, id));
        return app;
      }),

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
  await insertMissing(
    db,
    appContentsTable,
    seed.contents.filter((content) => appIds.has(content.appId)),
  );
}
