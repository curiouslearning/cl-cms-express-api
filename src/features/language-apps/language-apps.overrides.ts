import { NotFoundError, ValidationError, type ValidationIssue } from '@/shared/http/errors';
import type { LanguageAppsBuilder } from './language-apps.builder';
import type { LanguageAppOverrideRecord, LanguageAppOverridesRepository } from './language-apps.repository';
import type { AppState, LanguageAppList, ManifestEntryPins } from './language-apps.types';

/** What one change sets; the fields it leaves out keep their stored value. */
export type OverrideChange = Partial<Pick<LanguageAppOverrideRecord, 'state' | 'title' | 'sortOrder'>>;

/** The default an app has without a row: on, the default title, no saved order. */
export const isDefaultOverride = (row: Pick<LanguageAppOverrideRecord, 'state' | 'title' | 'sortOrder'>): boolean =>
  row.state === 'on' && row.title === null && row.sortOrder === null;

/** A title as stored: trimmed; empty or whitespace only is no title (spec 035 FR-003). */
export const normaliseTitle = (title: string | null): string | null => {
  const trimmed = title?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/**
 * The row after a change (spec 035 research R7): null when it equals the default, so the row is deleted (AC8);
 * otherwise stamped with who and when (AC9).
 */
export function nextOverride(
  current: LanguageAppOverrideRecord | undefined,
  key: { langCode: string; appKey: string },
  change: OverrideChange,
  stamp: { by: string; at: Date },
): LanguageAppOverrideRecord | null {
  const next = {
    langCode: key.langCode,
    appKey: key.appKey,
    state: change.state ?? current?.state ?? 'on',
    title: 'title' in change ? normaliseTitle(change.title ?? null) : (current?.title ?? null),
    sortOrder: 'sortOrder' in change ? (change.sortOrder ?? null) : (current?.sortOrder ?? null),
    updatedBy: stamp.by,
    updatedAt: stamp.at,
  };
  return isDefaultOverride(next) ? null : next;
}

/**
 * The language manifest the Apps tab writes (#121 T022, ports wired in src/app.ts): the game-manifests feature's
 * locked change of a language's games, and the list the previous image would show from the old choices alone.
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
  /** The app list from the old choices alone (`assembleLanguageApps`), as the previous image builds it. */
  previousList: (langCode: string) => Promise<LanguageAppList>;
}

export interface LanguageAppOverridesDeps {
  repository: Pick<LanguageAppOverridesRepository, 'find' | 'findByLanguages' | 'put' | 'remove' | 'putMany'>;
  builder: Pick<LanguageAppsBuilder, 'build'>;
  languageExists: (code: string) => Promise<boolean>;
  now: () => Date;
  /**
   * #121 T022: each change also changes the language manifest, and the old choices are kept in step with it (research
   * R8), so the previous image publishes the same games, titles and order. Without it only the old choices change.
   */
  manifest?: LanguageManifestPort;
}

export interface LanguageAppOverridesService {
  /** The language's app list (spec 029). */
  list: (langCode: string) => Promise<LanguageAppList>;
  setState: (langCode: string, appKey: string, state: AppState, by: string) => Promise<LanguageAppList>;
  /** Null, empty or whitespace only clears the title. */
  setTitle: (langCode: string, appKey: string, title: string | null, by: string) => Promise<LanguageAppList>;
  /** Exactly the language's non-removed apps, each once, in the new order. */
  setOrder: (langCode: string, appKeys: readonly string[], by: string) => Promise<LanguageAppList>;
  /** Back to automatic: deletes the app's row (and in the manifest: on, the default title, its place kept). */
  reset: (langCode: string, appKey: string, by: string) => Promise<void>;
}

type ManifestEdit = Parameters<LanguageManifestPort['change']>[2];

const sameKeys = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((key, i) => key === b[i]);

/** The overrides of one language's apps (spec 035, CLT-213 AC1-AC9). */
export function createLanguageAppOverridesService({
  repository,
  builder,
  languageExists,
  now,
  manifest,
}: LanguageAppOverridesDeps): LanguageAppOverridesService {
  const requireLanguage = async (langCode: string): Promise<void> => {
    if (!(await languageExists(langCode))) throw new NotFoundError(`Language ${langCode} not found`);
  };

  /** The app's current row; 404 when the key is neither in the list nor has a row (AC6). */
  const requireKnownApp = async (langCode: string, appKey: string): Promise<LanguageAppOverrideRecord | undefined> => {
    await requireLanguage(langCode);
    const [row, list] = await Promise.all([repository.find(langCode, appKey), builder.build(langCode)]);
    if (row === undefined && !list.apps.some((app) => app.appKey === appKey)) {
      throw new NotFoundError(`Language ${langCode} has no app ${appKey}`);
    }
    return row;
  };

  const write = async (langCode: string, appKey: string, next: LanguageAppOverrideRecord | null): Promise<void> => {
    if (next === null) await repository.remove(langCode, appKey);
    else await repository.put(next);
  };

  /**
   * The old choices kept in the manifest's order (research R8): when the previous image's list would order the
   * manifest's games differently, every game gets its position as saved order, as an Apps tab order would.
   */
  const keepOrder = async (langCode: string, entries: readonly ManifestEntryPins[], by: string): Promise<void> => {
    if (!manifest) return;
    const previous = (await manifest.previousList(langCode)).apps.filter((app) => app.state !== 'removed').map((app) => app.appKey);
    const listed = new Set(previous);
    const games = entries.map((entry) => entry.appKey);
    const inGames = new Set(games);
    if (sameKeys(previous.filter((key) => inGames.has(key)), games.filter((key) => listed.has(key)))) return;
    const rows = new Map((await repository.findByLanguages([langCode])).map((row) => [row.appKey, row]));
    const at = now();
    const changed: LanguageAppOverrideRecord[] = [];
    for (const entry of entries) {
      const current = rows.get(entry.appKey);
      if (current?.sortOrder === entry.position) continue;
      const next = nextOverride(current, { langCode, appKey: entry.appKey }, { sortOrder: entry.position }, { by, at });
      if (next !== null) changed.push(next);
    }
    await repository.putMany(changed);
  };

  /** The language manifest's change first (what Publish reads), then the old choices; answers its games. */
  const changeManifest = async (langCode: string, by: string, edit: ManifestEdit): Promise<readonly ManifestEntryPins[] | undefined> =>
    manifest ? manifest.change(langCode, by, edit) : undefined;

  /** The manifest's side of an app's change (T022): on/off sets `enabled`, removed takes it out, a title retitles. */
  const manifestEdit =
    (appKey: string, update: OverrideChange, savedTitle: string | null): ManifestEdit =>
    (entries, newEntry) => {
      const entry = entries.find((candidate) => candidate.appKey === appKey);
      if (update.state === 'removed') return entries.filter((candidate) => candidate !== entry);
      if (update.state !== undefined) {
        if (entry) return entries.map((candidate) => (candidate === entry ? { ...candidate, enabled: update.state === 'on' } : candidate));
        // An app shown as removed comes back at the end, with the title it kept; one with no language pack stays out.
        const added = newEntry(appKey);
        return added ? [...entries, { ...added, enabled: update.state === 'on', title: savedTitle }] : [...entries];
      }
      if ('title' in update) {
        if (!entry) throw new NotFoundError(`The language manifest has no game ${appKey}; switch it on first`);
        return entries.map((candidate) => (candidate === entry ? { ...candidate, title: normaliseTitle(update.title ?? null) } : candidate));
      }
      return [...entries];
    };

  const change = async (langCode: string, appKey: string, update: OverrideChange, by: string): Promise<LanguageAppList> => {
    const current = await requireKnownApp(langCode, appKey);
    const entries = await changeManifest(langCode, by, manifestEdit(appKey, update, current?.title ?? null));
    await write(langCode, appKey, nextOverride(current, { langCode, appKey }, update, { by, at: now() }));
    if (entries) await keepOrder(langCode, entries, by);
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

      const rows = new Map((await repository.findByLanguages([langCode])).map((row) => [row.appKey, row]));
      const at = now();
      const changed: LanguageAppOverrideRecord[] = [];
      appKeys.forEach((appKey, i) => {
        const current = rows.get(appKey);
        if (current?.sortOrder === i + 1) return;
        // An order is never the default, so the row is always stored.
        const next = nextOverride(current, { langCode, appKey }, { sortOrder: i + 1 }, { by, at });
        if (next !== null) changed.push(next);
      });
      // The manifest's games in the new order; a game the order does not name keeps its place after them.
      const entries = await changeManifest(langCode, by, (games) => {
        const byKey = new Map(games.map((entry) => [entry.appKey, entry]));
        const named = appKeys.flatMap((key) => byKey.get(key) ?? []);
        return [...named, ...games.filter((entry) => !named.includes(entry))];
      });
      await repository.putMany(changed);
      if (entries) await keepOrder(langCode, entries, by);
      return builder.build(langCode);
    },

    reset: async (langCode, appKey, by) => {
      const current = await requireKnownApp(langCode, appKey);
      // In the manifest: on and the default title in its place; an app that is not a game comes back at the end.
      const entries = await changeManifest(langCode, by, (games, newEntry) => {
        if (games.some((entry) => entry.appKey === appKey)) {
          return games.map((entry) => (entry.appKey === appKey ? { ...entry, enabled: true, title: null } : entry));
        }
        const added = newEntry(appKey);
        return added ? [...games, added] : [...games];
      });
      if (current !== undefined) await repository.remove(langCode, appKey);
      if (entries) await keepOrder(langCode, entries, by);
    },
  };
}
