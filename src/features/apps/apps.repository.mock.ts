import { appsFixtures } from './apps.fixtures';
import {
  byAppName,
  byContentName,
  byRevisionDesc,
  summaryOf,
  versionSummaryOf,
  type AppContentRecord,
  type AppRecord,
  type AppSchemaActivationRecord,
  type AppSchemaVersionRecord,
  type AppsRepository,
  type AppsSeed,
  type SchemaVersionWrite,
} from './apps.repository';
import { compareVersions } from './apps.versioning';

const copy = <T>(value: T): T => structuredClone(value);

export interface MockAppsOptions {
  /** Whether a language exists (wired to the languages mock; default: every language). */
  languageExists?: (code: string) => Promise<boolean>;
  /** Serialises work per language with the languages mock (the mock's stand-in for row locks). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
}

/**
 * In-memory apps repository over a private copy of the seed. Every check and its write run in one tick (after the
 * language check), so they are atomic with each other and with app deletes.
 */
export function createMockAppsRepository(
  seed: AppsSeed = appsFixtures(),
  { languageExists = () => Promise.resolve(true), lockLanguage = (_code, run) => run() }: MockAppsOptions = {},
): AppsRepository {
  const data = copy(seed);
  const apps = new Map(data.apps.map((row) => [row.id, row]));
  const contents = new Map(data.contents.map((row) => [row.id, row]));
  /** In insertion order (the Postgres `seq`). */
  let versions: AppSchemaVersionRecord[] = data.schemaVersions;
  let activations: AppSchemaActivationRecord[] = data.activations;

  const appNameTaken = (name: string, except?: string): boolean =>
    [...apps.values()].some((app) => app.name === name && app.id !== except);
  const contentKeyTaken = (row: Pick<AppContentRecord, 'appId' | 'langCode' | 'name'>, except?: string): boolean =>
    [...contents.values()].some(
      (c) => c.appId === row.appId && c.langCode === row.langCode && c.name === row.name && c.id !== except,
    );
  const contentsOf = (appId: string): AppContentRecord[] => [...contents.values()].filter((c) => c.appId === appId);
  const versionsOf = (appId: string): AppSchemaVersionRecord[] => versions.filter((v) => v.appId === appId);
  /** Contents of the app with a content version for this schema version (none until content versions exist). */
  const contentsWithVersion = (_schemaId: string): number => 0;

  return {
    listApps: () => Promise.resolve(copy([...apps.values()]).sort(byAppName)),
    contentCounts: () => {
      const counts = new Map<string, number>();
      for (const c of contents.values()) counts.set(c.appId, (counts.get(c.appId) ?? 0) + 1);
      return Promise.resolve(counts);
    },
    findApp: (id) => Promise.resolve(copy(apps.get(id))),
    insertApp: (row: AppRecord) => {
      if (apps.has(row.id) || appNameTaken(row.name)) return Promise.resolve('taken');
      apps.set(row.id, copy(row));
      return Promise.resolve(copy(row));
    },
    updateApp: (id, patch) => {
      const row = apps.get(id);
      if (!row) return Promise.resolve('not-found');
      if (patch.name !== undefined && appNameTaken(patch.name, id)) return Promise.resolve('taken');
      Object.assign(row, copy(patch));
      return Promise.resolve(copy(row));
    },
    deleteApp: (id) => {
      const row = apps.get(id);
      if (!row) return Promise.resolve('not-found');
      if (contentsOf(id).length > 0) return Promise.resolve('in-use');
      apps.delete(id);
      versions = versions.filter((v) => v.appId !== id);
      activations = activations.filter((a) => a.appId !== id);
      return Promise.resolve(copy(row));
    },

    listSchemaVersions: (appId) => {
      const app = apps.get(appId);
      const own = versionsOf(appId);
      const latest = Math.max(0, ...own.map((v) => v.revision));
      const total = contentsOf(appId).length;
      return Promise.resolve(
        own
          .map((v) => {
            const contentCount = contentsWithVersion(v.id);
            return {
              ...copy(versionSummaryOf(v)),
              active: app?.activeSchemaId === v.id,
              latest: v.revision === latest,
              contentCount,
              missingContentCount: total - contentCount,
            };
          })
          .sort(byRevisionDesc),
      );
    },
    findSchemaVersion: (appId, revision) => Promise.resolve(copy(versions.find((v) => v.appId === appId && v.revision === revision))),
    findSchemaVersionById: (id) => Promise.resolve(copy(versions.find((v) => v.id === id))),
    insertSchemaVersion: (row, baseRevision, { activationId, schemaFetchedAt = null }) => {
      const app = apps.get(row.appId);
      const write = ((): SchemaVersionWrite => {
        if (!app) return { outcome: 'not-found' };
        const own = versionsOf(row.appId);
        const latest = own.reduce<AppSchemaVersionRecord | undefined>((a, v) => (a === undefined || v.revision > a.revision ? v : a), undefined);
        if ((latest?.revision ?? null) !== baseRevision) return { outcome: 'conflict', latestRevision: latest?.revision ?? null };
        const taken = own.find((v) => v.schemaVersion === row.schemaVersion);
        if (taken) return { outcome: 'version-taken', revision: taken.revision };
        if (latest && compareVersions(row.schemaVersion, latest.schemaVersion) <= 0) {
          return { outcome: 'version-not-greater', latestSchemaVersion: latest.schemaVersion };
        }
        const version: AppSchemaVersionRecord = { ...copy(row), revision: (latest?.revision ?? 0) + 1 };
        versions.push(version);
        const first = latest === undefined;
        if (first) {
          Object.assign(app, {
            activeSchemaId: version.id,
            schema: copy(version.compiled),
            schemaVersion: version.schemaVersion,
            schemaFetchedAt,
            updatedAt: version.createdAt,
          });
          activations.push({
            id: activationId,
            appId: version.appId,
            schemaId: version.id,
            revision: version.revision,
            previousSchemaId: null,
            activatedAt: version.createdAt,
            activatedBy: version.createdBy,
          });
        }
        return { outcome: 'inserted', version: copy(version), activated: first };
      })();
      return Promise.resolve(write);
    },
    listSchemaHeads: () => {
      const heads = new Map<string, { activeRevision: number | null; latestRevision: number }>();
      for (const v of versions) {
        const head = heads.get(v.appId) ?? { activeRevision: null, latestRevision: 0 };
        if (apps.get(v.appId)?.activeSchemaId === v.id) head.activeRevision = v.revision;
        head.latestRevision = Math.max(head.latestRevision, v.revision);
        heads.set(v.appId, head);
      }
      return Promise.resolve(heads);
    },
    listActivations: (appId) =>
      Promise.resolve(
        activations
          .map((a, seq) => ({ a, seq }))
          .filter(({ a }) => a.appId === appId)
          .sort((x, y) => y.a.activatedAt.getTime() - x.a.activatedAt.getTime() || y.seq - x.seq)
          .map(({ a }) => copy(a)),
      ),

    listContents: (appId, langCode) =>
      Promise.resolve(
        contentsOf(appId)
          .filter((c) => langCode === undefined || c.langCode === langCode)
          .map((c) => copy(summaryOf(c)))
          .sort(byContentName),
      ),
    findContent: (id) => Promise.resolve(copy(contents.get(id))),
    insertContent: (row) =>
      lockLanguage(row.langCode, async () => {
        const hasLanguage = await languageExists(row.langCode);
        // Same order as Postgres: the app first, then the language.
        if (!apps.has(row.appId)) return 'no-app';
        if (!hasLanguage) return 'no-language';
        if (contents.has(row.id) || contentKeyTaken(row)) return 'taken';
        contents.set(row.id, copy(row));
        return copy(row);
      }),
    updateContent: (id, patch) => {
      const current = contents.get(id);
      const write = async (): Promise<AppContentRecord | 'not-found' | 'no-language' | 'taken'> => {
        const row = contents.get(id);
        if (!row) return 'not-found';
        if (patch.langCode !== undefined && patch.langCode !== row.langCode && !(await languageExists(patch.langCode))) {
          return 'no-language';
        }
        const next = { ...row, ...patch };
        if (contentKeyTaken(next, id)) return 'taken';
        Object.assign(row, copy(patch));
        return copy(row);
      };
      const language = patch.langCode ?? current?.langCode;
      return language === undefined ? write() : lockLanguage(language, write);
    },
    deleteContent: (id) => {
      const row = contents.get(id);
      if (!row) return Promise.resolve('not-found');
      contents.delete(id);
      return Promise.resolve(copy(row));
    },

    countByLanguage: (langCode) =>
      Promise.resolve([...contents.values()].filter((c) => c.langCode === langCode).length),
  };
}
