import type { LanguageApp } from '@/features/language-apps';
import {
  SCHEMA_VERSION,
  SLUG_PATTERN,
  compareCodeUnits,
  compareIndexLanguages,
  createV2Validator,
  indexPath,
  languagePath,
  type V2App,
  type V2Check,
  type V2Index,
  type V2IndexLanguage,
  type V2LanguageFile,
  type V2Validator,
} from '@/features/v2-format';
import { V2GenerateError } from './v2-publish.errors';
import type { V2Files, V2Snapshot, V2SnapshotLanguage } from './v2-publish.types';

/**
 * The publish rule (spec 031 FR-002, decision D5): an `active` language with at least one visible app. The app rules
 * (state, problems) are the spec 029 builder's: `visible` says whether an app is published. #122: never a language
 * whose language manifest is in Development (a live app must never load it); QA and Production are published.
 */
export function isPublishableLanguage(entry: V2SnapshotLanguage): boolean {
  // Destructured on purpose: the live-version guard flags any `.status` text; this is the language's status, not a pack's.
  const { status } = entry.language;
  if (entry.apps.manifest?.state === 'development') return false;
  return status === 'active' && entry.apps.apps.some((app) => app.visible);
}

const SLUG = new RegExp(SLUG_PATTERN, 'u');

/**
 * Refuses a snapshot no files can be generated from (spec 031 FR-007, research R8), before any path is built: a code
 * that is not a slug (so `languagePath` never throws a plain error), a code listed twice, an app list of another
 * language.
 */
const checkSnapshot = (snapshot: V2Snapshot): void => {
  const seen = new Set<string>();
  for (const { language } of snapshot.languages) {
    const { code } = language;
    if (!SLUG.test(code)) {
      throw new V2GenerateError(indexPath(), [{ path: '/languages', message: `language code "${code}" is not a slug (${SLUG_PATTERN})` }]);
    }
    if (seen.has(code)) {
      throw new V2GenerateError(indexPath(), [{ path: '/languages', message: `language code "${code}" is listed twice` }]);
    }
    seen.add(code);
  }
  for (const { language, apps } of snapshot.languages) {
    if (apps.langCode !== language.code) {
      throw new V2GenerateError(languagePath(language.code), [
        { path: '/langCode', message: `the app list of "${language.code}" is for "${apps.langCode}"` },
      ]);
    }
  }
};

/**
 * One visible app as a v2 app, keys in the spec 026 example order. The builder never marks an app visible without
 * engine settings, URL, user type, icon or pack sizes; if one comes anyway, it is refused rather than half written.
 */
const toV2App = (app: LanguageApp, file: string, i: number): V2App => {
  const missing = (field: string, what: string): V2GenerateError =>
    new V2GenerateError(file, [{ path: `/apps/${String(i)}/${field}`, message: `app "${app.appId}" is visible but has no ${what}` }]);
  const { engine, icon } = app;
  if (engine === null) throw missing('engine', 'engine settings');
  if (engine.url === null) throw missing('url', 'game URL');
  if (engine.userType === null) throw missing('userType', 'user type');
  if (icon === null) throw missing('icon', 'icon');
  return {
    id: app.appId,
    engine: app.engineSlug,
    book: app.bookSlug,
    title: app.title,
    url: engine.url,
    orientation: engine.orientation,
    userType: engine.userType,
    cacheable: engine.cacheable,
    icon: { path: icon.path, size: icon.size, sha256: icon.sha256 },
    packs: app.packs.map((pack, p) => {
      if (pack.size === null) throw missing(`packs/${String(p)}/size`, `size for its ${pack.kind} pack`);
      return { kind: pack.kind, id: pack.id, size: pack.size };
    }),
  };
};

/** The checked text of one file, or the error naming it. */
const checked = <T>(file: string, value: T, check: (data: unknown) => V2Check<T>): string => {
  const result = check(value);
  if (!result.valid) throw new V2GenerateError(file, result.issues);
  return JSON.stringify(value);
};

/**
 * The v2 files of one publish (spec 031, CLT-207): one `static/v2/languages/<code>.json` per publishable language, in
 * index order, then `static/v2/index.json`. Pure: no reads, no writes, no clock; the snapshot is not changed. Every file
 * passes the spec 026 validator, or this throws a `V2GenerateError` naming the first failing file (in output order).
 */
export function generateV2Files(snapshot: V2Snapshot, validator: V2Validator = createV2Validator()): V2Files {
  checkSnapshot(snapshot);
  const { revision, publishedAt } = snapshot;
  const published = snapshot.languages.filter(isPublishableLanguage).map((entry) => {
    const { code, displayName, displayNameNative, languageInEnglishName, script, direction } = entry.language;
    const apps = entry.apps.apps.filter((app) => app.visible);
    const indexEntry: V2IndexLanguage = {
      code,
      name: displayName,
      nativeName: displayNameNative,
      englishName: languageInEnglishName,
      script,
      direction,
      appCount: apps.length,
    };
    return { indexEntry, apps, assets: entry.assets };
  });
  // The format's own order rule (spec 033): the validator below checks the same one.
  published.sort((a, b) => compareIndexLanguages(a.indexEntry, b.indexEntry));

  const files = new Map<string, string>();
  for (const { indexEntry, apps, assets } of published) {
    const path = languagePath(indexEntry.code);
    const file: V2LanguageFile = {
      schemaVersion: SCHEMA_VERSION,
      revision,
      langCode: indexEntry.code,
      apps: apps.map((app, i) => toV2App(app, path, i)),
      // CLT-130: the asset set in key order (the writer check refuses any other), copied so the snapshot is not shared.
      ...(assets === undefined ? {} : { assets: [...assets].sort((a, b) => compareCodeUnits(a.key, b.key)).map(({ key, type, size }) => ({ key, type, size })) }),
    };
    files.set(path, checked(path, file, validator.languageFile));
  }
  const index: V2Index = {
    schemaVersion: SCHEMA_VERSION,
    revision,
    publishedAt,
    languages: published.map(({ indexEntry }) => indexEntry),
  };
  files.set(indexPath(), checked(indexPath(), index, validator.index));
  return files;
}
