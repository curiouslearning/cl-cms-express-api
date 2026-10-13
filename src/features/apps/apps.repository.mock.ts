import { appsFixtures } from './apps.fixtures';
import {
  byAppName,
  byContentName,
  summaryOf,
  type AppContentRecord,
  type AppRecord,
  type AppsRepository,
  type AppsSeed,
} from './apps.repository';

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

  const appNameTaken = (name: string, except?: string): boolean =>
    [...apps.values()].some((app) => app.name === name && app.id !== except);
  const contentKeyTaken = (row: Pick<AppContentRecord, 'appId' | 'langCode' | 'name'>, except?: string): boolean =>
    [...contents.values()].some(
      (c) => c.appId === row.appId && c.langCode === row.langCode && c.name === row.name && c.id !== except,
    );
  const contentsOf = (appId: string): AppContentRecord[] => [...contents.values()].filter((c) => c.appId === appId);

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
      return Promise.resolve(copy(row));
    },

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
