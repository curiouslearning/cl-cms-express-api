import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { LanguageApp } from '@/features/language-apps';
import { createV2Validator, type V2App, type V2Index, type V2LanguageFile, type V2LanguageAsset } from '@/features/v2-format';
import { featurePath } from '@test/support/test-app';
import { V2GenerateError } from '../v2-publish.errors';
import { generateV2Files, isPublishableLanguage } from '../v2-publish.generate';
import type { V2Files, V2Snapshot, V2SnapshotLanguage } from '../v2-publish.types';
import {
  DEFAULT_PUBLISHED_AT,
  DEFAULT_REVISION,
  app,
  appList,
  builtAppList,
  language,
  snapshot,
  type Row,
} from './v2-publish.fixtures';

const ROOT = join(__dirname, '..', '..', '..', '..');
const FEATURE_FOLDER = 'src/features/v2-publish';
const INDEX = 'static/v2/index.json';

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

/**
 * Every module a source loads: `from '…'` / `from "…"`, a side-effect `import '…'`, `import(…)` and `require(…)`.
 * A dynamic `import(…)` or `require(…)` without a string literal is reported as `<dynamic>`.
 */
const importsOf = (text: string): string[] =>
  [
    ...text.matchAll(
      /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\b(?:import|require)\s*\(\s*(?:['"]([^'"]+)['"]\s*\)|[^)'"]*\))/g,
    ),
  ].map((match) => match[1] ?? match[2] ?? match[3] ?? '<dynamic>');

const sources = (): string[] =>
  readdirSync(join(ROOT, FEATURE_FOLDER), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split('\\').join('/'))
    .filter((file) => !file.includes('/__tests__/'));

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let languageRows: Row[] = [];
  let appRows: Row[] = [];
  let revision = DEFAULT_REVISION;
  let publishedAt = DEFAULT_PUBLISHED_AT;
  /** Changes made to the built snapshot before generating (missing data, real-builder lists). */
  let edits: ((value: V2Snapshot) => V2Snapshot)[] = [];
  let files: V2Files | undefined;
  let failure: unknown;
  let entry: V2SnapshotLanguage;

  const generate = (): V2Files => {
    if (files === undefined) throw new Error(`No files were generated: ${String(failure)}`);
    return files;
  };
  const parsed = (path: string): unknown => {
    const text = generate().get(path);
    if (text === undefined) throw new Error(`No file ${path} in ${[...generate().keys()].join(', ')}`);
    return JSON.parse(text);
  };
  const index = (): V2Index => parsed(INDEX) as V2Index;
  const languageFile = (code: string): V2LanguageFile => parsed(`static/v2/languages/${code}.json`) as V2LanguageFile;
  const languageFiles = (): V2LanguageFile[] =>
    [...generate().keys()].filter((path) => path !== INDEX).map((path) => parsed(path) as V2LanguageFile);
  const findApp = (id: string, code: string): V2App => {
    const found = languageFile(code).apps.find((item) => item.id === id);
    if (!found) throw new Error(`No app ${id} in ${code}`);
    return found;
  };
  /** Edits one app of the snapshot (by app id), wherever it is. */
  const editApp = (id: string, change: (value: LanguageApp) => LanguageApp): void => {
    edits.push((value) => ({
      ...value,
      languages: value.languages.map((item) => ({
        ...item,
        apps: { ...item.apps, apps: item.apps.apps.map((candidate) => (candidate.appId === id ? change(candidate) : candidate)) },
      })),
    }));
  };

  given('the languages:', (rows: Row[]) => {
    languageRows = rows;
    appRows = [];
    revision = DEFAULT_REVISION;
    publishedAt = DEFAULT_PUBLISHED_AT;
    edits = [];
    files = undefined;
    failure = undefined;
  });

  and('the apps:', (rows: Row[]) => {
    appRows = rows;
  });

  and(/^the revision is (\d+) published at "(.*)"$/, (value: string, time: string) => {
    revision = Number(value);
    publishedAt = time;
  });

  and(
    /^the app list of "(.*)" is built by the spec 029 builder with a title override "(.*)" on "(.*)" and the saved order "(.*)" first$/,
    (code: string, title: string, key: string, first: string) => {
      expect(first).toBe(key);
      edits.push((value) => ({
        ...value,
        languages: value.languages.map((item) =>
          item.language.code === code ? { ...item, apps: builtAppList(code, key, title) } : item,
        ),
      }));
    },
  );

  and(/^the app "(.*)" has an empty title$/, (id: string) => {
    editApp(id, (value) => ({ ...value, title: '' }));
  });

  and(/^the app "(.*)" has no (engine settings|URL|user type|icon|pack size)$/, (id: string, missing: string) => {
    editApp(id, (value): LanguageApp => {
      switch (missing) {
        case 'engine settings':
          return { ...value, engine: null };
        case 'URL':
          return { ...value, engine: value.engine && { ...value.engine, url: null } };
        case 'user type':
          return { ...value, engine: value.engine && { ...value.engine, userType: null } };
        case 'icon':
          return { ...value, icon: null };
        default:
          return { ...value, packs: value.packs.map((item) => (item.kind === 'lang' ? { ...item, size: null } : item)) };
      }
    });
  });

  /** "key:type:size, …" (`unknown` = a null size) as asset entries. */
  const assetsOf = (spec: string): V2LanguageAsset[] =>
    list(spec).map((entry) => {
      const [key = '', type = '', size = ''] = entry.split(':');
      return { key, type: type as V2LanguageAsset['type'], size: size === 'unknown' ? null : Number(size) };
    });

  and(/^the language "(.*)" has the assets "(.*)"$/, (code: string, spec: string) => {
    edits.push((value) => ({
      ...value,
      languages: value.languages.map((item) => (item.language.code === code ? { ...item, assets: assetsOf(spec) } : item)),
    }));
  });

  then(/^the file of "(.*)" should have the assets "(.*)"$/, (code: string, spec: string) => {
    expect(languageFile(code).assets).toEqual(assetsOf(spec));
  });

  then(/^the keys of the file of "(.*)" should be "(.*)"$/, (code: string, keys: string) => {
    expect(Object.keys(languageFile(code))).toEqual(list(keys));
  });

  when('the v2 files are generated', () => {
    const input = edits.reduce((value, edit) => edit(value), snapshot(languageRows, appRows, revision, publishedAt));
    try {
      files = generateV2Files(input);
    } catch (error) {
      failure = error;
    }
  });

  then(/^the files should be "(.*)"$/, (paths: string) => {
    expect([...generate().keys()]).toEqual(list(paths));
  });

  and(/^the index should list "(.*)"$/, (expected: string) => {
    expect(index().languages.map((item) => `${item.code}:${String(item.appCount)}`)).toEqual(list(expected));
  });

  and(/^the file of "(.*)" should have the apps "(.*)"$/, (code: string, ids: string) => {
    expect(languageFile(code).apps.map((item) => item.id)).toEqual(list(ids));
  });

  then(/^the index entry of "(.*)" should be:$/, (code: string, json: string) => {
    expect(index().languages.find((item) => item.code === code)).toEqual(JSON.parse(json) as unknown);
  });

  then(/^the app "(.*)" of "(.*)" should be:$/, (id: string, code: string, json: string) => {
    expect(findApp(id, code)).toEqual(JSON.parse(json) as unknown);
  });

  and(/^the app "(.*)" of "(.*)" should have the title "(.*)"$/, (id: string, code: string, title: string) => {
    expect(findApp(id, code).title).toBe(title);
  });

  then(/^the app "(.*)" of "(.*)" should have the URL "(.*)"$/, (id: string, code: string, url: string) => {
    expect(findApp(id, code).url).toBe(url);
  });

  and('no app URL should contain a placeholder', () => {
    for (const file of languageFiles()) for (const item of file.apps) expect(item.url).not.toMatch(/[{}]/);
  });

  then('every icon path should be a content-store icon path', () => {
    const paths = languageFiles().flatMap((file) => file.apps.map((item) => item.icon.path));
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) expect(path).toMatch(/^static\/icons\/[^/]+\.png$/);
  });

  and(/^every pack should have exactly the keys "(.*)"$/, (keys: string) => {
    const packs = languageFiles().flatMap((file) => file.apps.flatMap((item) => item.packs));
    expect(packs.length).toBeGreaterThan(0);
    for (const item of packs) expect(Object.keys(item)).toEqual(list(keys));
  });

  and(/^no file should contain "(.*)" or "(.*)"$/, (a: string, b: string) => {
    for (const text of generate().values()) {
      expect(text).not.toContain(a);
      expect(text).not.toContain(b);
    }
  });

  then(/^the index should have the revision (\d+) and the publish time "(.*)"$/, (value: string, time: string) => {
    expect(index().revision).toBe(Number(value));
    expect(index().publishedAt).toBe(time);
  });

  and(/^every language file should have the revision (\d+)$/, (value: string) => {
    expect(languageFiles().length).toBeGreaterThan(0);
    for (const file of languageFiles()) expect(file.revision).toBe(Number(value));
  });

  and(/^every file should have the schema version (\d+)$/, (value: string) => {
    for (const text of generate().values()) expect((JSON.parse(text) as { schemaVersion: number }).schemaVersion).toBe(Number(value));
  });

  and('every file should pass the v2 validator', () => {
    const validator = createV2Validator();
    expect(validator.index(index()).valid).toBe(true);
    for (const file of languageFiles()) expect(validator.languageFile(file)).toEqual({ valid: true, value: file });
  });

  given(/^a language entry with the status "(.*)" and (\d+) visible apps$/, (status: string, count: string) => {
    const apps = [app({ lang: 'en', engine: 'ftm', state: Number(count) > 0 ? 'on' : 'off' })];
    entry = { language: language({ code: 'en', status }), apps: appList('en', apps) };
  });

  // #122: the list's manifest state, as the builder sets it from the language manifest.
  and(/^its language manifest is in "(development|qa|production)"$/, (state: 'development' | 'qa' | 'production') => {
    entry = { ...entry, apps: { ...entry.apps, manifest: { id: 'm-en', version: 1, state } } };
  });

  and(/^the language manifest of "(.*)" is in "(development|qa|production)"$/, (code: string, state: 'development' | 'qa' | 'production') => {
    edits.push((value) => ({
      ...value,
      languages: value.languages.map((item) =>
        item.language.code === code ? { ...item, apps: { ...item.apps, manifest: { id: `m-${code}`, version: 1, state } } } : item,
      ),
    }));
  });

  then(/^it should be publishable: (yes|no)$/, (answer: string) => {
    expect(isPublishableLanguage(entry)).toBe(answer === 'yes');
  });

  then(/^it should fail for the file "(.*)" at "(.*?)"(?: naming "(.*)")?$/, (file: string, path: string, named?: string) => {
    expect(files).toBeUndefined();
    expect(failure).toBeInstanceOf(V2GenerateError);
    const error = failure as V2GenerateError;
    expect(error.file).toBe(file);
    expect(error.issues.map((issue) => issue.path)).toContain(path);
    if (named !== undefined) expect(error.message).toContain(named);
  });

  then(/^the import check should find "(.*?)" in the line "(.*)"$/, (source: string, line: string) => {
    expect(importsOf(line)).toEqual([source]);
  });

  and(/^the text of "(.*)" should contain "(.*)"$/, (path: string, text: string) => {
    expect(generate().get(path)).toContain(text);
  });

  then(/^the v2-publish sources should import only "(.*)"$/, (allowed: string) => {
    const permitted = list(allowed);
    const files = sources();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const imports = importsOf(readFileSync(join(ROOT, file), 'utf8'));
      for (const source of imports) {
        expect({ file, source, ok: source.startsWith('./') || permitted.includes(source) }).toEqual({ file, source, ok: true });
      }
    }
  });

  then(/^the source "(.*)" should mention "(.*)"$/, (file: string, text: string) => {
    expect(sources()).toContain(file);
    expect(readFileSync(join(ROOT, file), 'utf8')).toContain(text);
  });

  and(/^no v2-publish source should mention "(.*)"$/, (words: string) => {
    for (const file of sources()) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const word of list(words)) expect({ file, word, found: text.includes(word) }).toEqual({ file, word, found: false });
    }
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'v2-publish.generate.service.feature'))], [steps]);
