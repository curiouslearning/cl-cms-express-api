import { NotFoundError, ValidationError, type ValidationIssue } from '@/shared/http/errors';
import type { LanguageAppsBuilder } from './language-apps.builder';
import type { AppState, LanguageAppList, ManifestEntryPins } from './language-apps.types';

/** What one change sets: a state, or a title (null, empty or blank = the default title). */
interface AppChange {
  state?: AppState;
  title?: string | null;
}

/** A title as stored: trimmed; empty or whitespace only is no title (spec 035 FR-003). */
export const normaliseTitle = (title: string | null): string | null => {
  const trimmed = title?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/**
 * The language manifest the Apps tab writes (#121 T022, port wired in src/app.ts): the game-manifests feature's locked
 * change of a language's games. Since #124 it is the only thing a change writes.
 */
export interface LanguageManifestPort {
  /**
   * Changes the language manifest's games (version + 1 and who, when anything changed); `edit` gets the games in
   * position order and a maker of a new game's entry (undefined when the game has no language pack). Answers the games
   * after the change, in position order.
   */
  change: (
    langCode: string,
    by: string,
    edit: (entries: readonly ManifestEntryPins[], newEntry: (appKey: string) => ManifestEntryPins | undefined) => ManifestEntryPins[],
  ) => Promise<readonly ManifestEntryPins[]>;
}

export interface LanguageAppOverridesDeps {
  builder: Pick<LanguageAppsBuilder, 'build'>;
  languageExists: (code: string) => Promise<boolean>;
  /**
   * #121 T022: each change is a change of the language manifest. #124: and of nothing else; the old override rows are
   * no longer kept in step (the previous image builds its lists from the manifests too).
   */
  manifest: LanguageManifestPort;
}

export interface LanguageAppOverridesService {
  /** The language's app list (spec 029). */
  list: (langCode: string) => Promise<LanguageAppList>;
  setState: (langCode: string, appKey: string, state: AppState, by: string) => Promise<LanguageAppList>;
  /** Null, empty or whitespace only clears the title. */
  setTitle: (langCode: string, appKey: string, title: string | null, by: string) => Promise<LanguageAppList>;
  /** Exactly the language's non-removed apps, each once, in the new order. */
  setOrder: (langCode: string, appKeys: readonly string[], by: string) => Promise<LanguageAppList>;
  /** In the manifest: on, the default title, its place kept (a game not in it is added at the end). */
  reset: (langCode: string, appKey: string, by: string) => Promise<void>;
}

type ManifestEdit = Parameters<LanguageManifestPort['change']>[2];

/** The changes of one language's apps (spec 035, CLT-213), as changes of its language manifest (#121 T022, #124). */
export function createLanguageAppOverridesService({ builder, languageExists, manifest }: LanguageAppOverridesDeps): LanguageAppOverridesService {
  const requireLanguage = async (langCode: string): Promise<void> => {
    if (!(await languageExists(langCode))) throw new NotFoundError(`Language ${langCode} not found`);
  };

  /** 404 unless the key is one of the language's apps (AC6). */
  const requireKnownApp = async (langCode: string, appKey: string): Promise<void> => {
    await requireLanguage(langCode);
    const list = await builder.build(langCode);
    if (!list.apps.some((app) => app.appKey === appKey)) throw new NotFoundError(`Language ${langCode} has no app ${appKey}`);
  };

  /** A game the manifest does not list, as added at the end (on, no title); none when it has no language pack. */
  const added = (appKey: string, newEntry: (appKey: string) => ManifestEntryPins | undefined): ManifestEntryPins[] => {
    const entry = newEntry(appKey);
    return entry ? [entry] : [];
  };

  /** The manifest's side of an app's change (T022): on/off sets `enabled`, removed takes it out, a title retitles. */
  const manifestEdit =
    (appKey: string, update: AppChange): ManifestEdit =>
    (entries, newEntry) => {
      const entry = entries.find((candidate) => candidate.appKey === appKey);
      if (update.state === 'removed') return entries.filter((candidate) => candidate !== entry);
      if (update.state !== undefined) {
        const enabled = update.state === 'on';
        if (entry) return entries.map((candidate) => (candidate === entry ? { ...candidate, enabled } : candidate));
        // An app shown as removed comes back at the end with its default title (#124), as "Add game" adds it.
        return [...entries, ...added(appKey, newEntry).map((game) => ({ ...game, enabled }))];
      }
      if (!entry) throw new NotFoundError(`The language manifest has no game ${appKey}; switch it on first`);
      return entries.map((candidate) => (candidate === entry ? { ...candidate, title: normaliseTitle(update.title ?? null) } : candidate));
    };

  const change = async (langCode: string, appKey: string, update: AppChange, by: string): Promise<LanguageAppList> => {
    await requireKnownApp(langCode, appKey);
    await manifest.change(langCode, by, manifestEdit(appKey, update));
    return builder.build(langCode);
  };

  return {
    list: async (langCode) => {
      await requireLanguage(langCode);
      return builder.build(langCode);
    },

    setState: (langCode, appKey, state, by) => change(langCode, appKey, { state }, by),

    setTitle: (langCode, appKey, title, by) => change(langCode, appKey, { title }, by),

    setOrder: async (langCode, appKeys, by) => {
      await requireLanguage(langCode);
      const list = await builder.build(langCode);
      const listed = list.apps.filter((app) => app.state !== 'removed');
      const allowed = new Set(listed.map((app) => app.appKey));
      const issues: ValidationIssue[] = [];
      const seen = new Set<string>();
      appKeys.forEach((key, i) => {
        if (!allowed.has(key)) issues.push({ path: ['appKeys', i], message: `"${key}" is not one of the language's apps` });
        else if (seen.has(key)) issues.push({ path: ['appKeys', i], message: `"${key}" is named more than once` });
        seen.add(key);
      });
      for (const app of listed) if (!seen.has(app.appKey)) issues.push({ path: ['appKeys'], message: `"${app.appKey}" is missing` });
      if (issues.length > 0) {
        throw new ValidationError("The order must name each of the language's apps that are not removed exactly once", issues);
      }
      // The manifest's games in the new order; a game the order does not name keeps its place after them.
      await manifest.change(langCode, by, (games) => {
        const byKey = new Map(games.map((entry) => [entry.appKey, entry]));
        const named = appKeys.flatMap((key) => byKey.get(key) ?? []);
        return [...named, ...games.filter((entry) => !named.includes(entry))];
      });
      return builder.build(langCode);
    },

    reset: async (langCode, appKey, by) => {
      await requireKnownApp(langCode, appKey);
      // In the manifest: on and the default title in its place; an app that is not a game comes back at the end.
      await manifest.change(langCode, by, (games, newEntry) =>
        games.some((entry) => entry.appKey === appKey)
          ? games.map((entry) => (entry.appKey === appKey ? { ...entry, enabled: true, title: null } : entry))
          : [...games, ...added(appKey, newEntry)],
      );
    },
  };
}
