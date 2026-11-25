import { NotFoundError, ValidationError, type ValidationIssue } from '@/shared/http/errors';
import type { LanguageAppsBuilder } from './language-apps.builder';
import type { LanguageAppOverrideRecord, LanguageAppOverridesRepository } from './language-apps.repository';
import type { AppState, LanguageAppList } from './language-apps.types';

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

export interface LanguageAppOverridesDeps {
  repository: Pick<LanguageAppOverridesRepository, 'find' | 'findByLanguages' | 'put' | 'remove' | 'putMany'>;
  builder: Pick<LanguageAppsBuilder, 'build'>;
  languageExists: (code: string) => Promise<boolean>;
  now: () => Date;
}

export interface LanguageAppOverridesService {
  /** The language's app list (spec 029). */
  list: (langCode: string) => Promise<LanguageAppList>;
  setState: (langCode: string, appKey: string, state: AppState, by: string) => Promise<LanguageAppList>;
  /** Null, empty or whitespace only clears the title. */
  setTitle: (langCode: string, appKey: string, title: string | null, by: string) => Promise<LanguageAppList>;
  /** Exactly the language's non-removed apps, each once, in the new order. */
  setOrder: (langCode: string, appKeys: readonly string[], by: string) => Promise<LanguageAppList>;
  /** Back to automatic: deletes the app's row. */
  reset: (langCode: string, appKey: string) => Promise<void>;
}

/** The overrides of one language's apps (spec 035, CLT-213 AC1-AC9). */
export function createLanguageAppOverridesService({
  repository,
  builder,
  languageExists,
  now,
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

  const change = async (langCode: string, appKey: string, update: OverrideChange, by: string): Promise<LanguageAppList> => {
    const current = await requireKnownApp(langCode, appKey);
    await write(langCode, appKey, nextOverride(current, { langCode, appKey }, update, { by, at: now() }));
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
      await repository.putMany(changed);
      return builder.build(langCode);
    },

    reset: async (langCode, appKey) => {
      const current = await requireKnownApp(langCode, appKey);
      if (current !== undefined) await repository.remove(langCode, appKey);
    },
  };
}
