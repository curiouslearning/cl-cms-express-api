import { compareCodeUnits, indexPath, PACK_KINDS, type V2App, type V2Index, type V2IndexLanguage, type V2LanguageFile } from '@/features/v2-format';
import type { AppChange, LanguageChange, PackChange, RevisionFile } from './revisions.types';

/** The index fields of a language that reach app users (`appCount` follows from the apps; spec 036 I5). */
const LANGUAGE_FIELDS = ['name', 'nativeName', 'englishName', 'script', 'direction'] as const;
/** The app fields compared besides the id, the title and the packs (spec 036 I5). */
const APP_FIELDS = ['engine', 'book', 'url', 'orientation', 'userType', 'cacheable', 'icon'] as const;
const LANGUAGE_FILE = /^static\/v2\/languages\/(.+)\.json$/;

interface PublishedLanguage {
  entry: V2IndexLanguage;
  apps: V2App[];
  assets: unknown;
}

/** Parsed JSON is compared as text: both sides come from the same generator, so key order is the same. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The languages a file set publishes, by code: the index's entries with their language files. */
const publishedLanguages = (files: readonly RevisionFile[]): Map<string, PublishedLanguage> => {
  const index = files.find((file) => file.path === indexPath())?.json as V2Index | undefined;
  const byCode = new Map<string, V2LanguageFile>();
  for (const file of files) {
    const code = LANGUAGE_FILE.exec(file.path)?.[1];
    if (code !== undefined) byCode.set(code, file.json as V2LanguageFile);
  }
  const languages = new Map<string, PublishedLanguage>();
  for (const entry of index?.languages ?? []) {
    const file = byCode.get(entry.code);
    languages.set(entry.code, { entry, apps: file?.apps ?? [], assets: file?.assets });
  }
  return languages;
};

const whole = (app: V2App, change: 'added' | 'dropped'): AppChange => ({
  appId: app.id,
  title: app.title,
  change,
  titleChange: null,
  packs: [],
  fields: [],
});

const packChanges = (before: V2App, after: V2App): PackChange[] =>
  PACK_KINDS.flatMap((kind) => {
    const from = before.packs.find((pack) => pack.kind === kind)?.id;
    const to = after.packs.find((pack) => pack.kind === kind)?.id;
    if (from === to) return [];
    return [{ kind, from: from === undefined ? null : { id: from, version: null }, to: to === undefined ? null : { id: to, version: null } }];
  });

/** The change of an app present on both sides, or undefined when nothing that reaches app users changed. */
const appChange = (before: V2App, after: V2App): AppChange | undefined => {
  const titleChange = before.title === after.title ? null : { from: before.title, to: after.title };
  const packs = packChanges(before, after);
  const fields = APP_FIELDS.filter((field) => !same(before[field], after[field]));
  if (titleChange === null && packs.length === 0 && fields.length === 0) return undefined;
  return { appId: after.id, title: after.title, change: 'changed', titleChange, packs, fields: [...fields] };
};

const changedLanguage = (langCode: string, before: PublishedLanguage, after: PublishedLanguage): LanguageChange | undefined => {
  const fields: string[] = LANGUAGE_FIELDS.filter((field) => !same(before.entry[field], after.entry[field]));
  if (!same(before.assets, after.assets)) fields.push('assets');
  const oldApps = new Map(before.apps.map((app) => [app.id, app]));
  const newIds = new Set(after.apps.map((app) => app.id));
  const apps: AppChange[] = [];
  for (const app of after.apps) {
    const old = oldApps.get(app.id);
    const change = old === undefined ? whole(app, 'added') : appChange(old, app);
    if (change !== undefined) apps.push(change);
  }
  for (const app of before.apps) if (!newIds.has(app.id)) apps.push(whole(app, 'dropped'));
  // Order: the apps on both sides, in each side's order (an added or dropped app alone is not an order change).
  const kept = (list: V2App[], other: Set<string>): string[] => list.map((app) => app.id).filter((id) => other.has(id));
  const order = same(kept(before.apps, newIds), kept(after.apps, new Set(oldApps.keys())))
    ? null
    : { from: before.apps.map((app) => app.id), to: after.apps.map((app) => app.id) };
  if (fields.length === 0 && apps.length === 0 && order === null) return undefined;
  return { langCode, change: 'changed', reason: null, fields, apps, order };
};

/**
 * What changes for app users between two file sets (spec 036, CLT-220): languages by code (sorted), apps by id (new
 * order, then the dropped ones in old order). Pure, on the parsed JSON; `revision` and `publishedAt` are never a change.
 * Drop reasons and pack versions are left null for the caller to fill.
 */
export function diffRevisionFiles(before: readonly RevisionFile[] | null, after: readonly RevisionFile[]): LanguageChange[] {
  const old = publishedLanguages(before ?? []);
  const now = publishedLanguages(after);
  const codes = [...new Set([...old.keys(), ...now.keys()])].sort(compareCodeUnits);
  const changes: LanguageChange[] = [];
  for (const langCode of codes) {
    const was = old.get(langCode);
    const is = now.get(langCode);
    if (was === undefined && is !== undefined) {
      changes.push({ langCode, change: 'added', reason: null, fields: [], apps: is.apps.map((app) => whole(app, 'added')), order: null });
    } else if (was !== undefined && is === undefined) {
      changes.push({ langCode, change: 'dropped', reason: null, fields: [], apps: was.apps.map((app) => whole(app, 'dropped')), order: null });
    } else if (was !== undefined && is !== undefined) {
      const change = changedLanguage(langCode, was, is);
      if (change !== undefined) changes.push(change);
    }
  }
  return changes;
}
