import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { LanguageApp } from '@/features/language-apps';
import { appId, appKey, type PackKind } from '@/features/v2-format';
import { featurePath } from '@test/support/test-app';
import { generateV2Files } from '../v2-publish.generate';
import type { V2Files, V2Snapshot, V2SnapshotLanguage } from '../v2-publish.types';
import { app, appList, language } from './v2-publish.fixtures';

/** If the spec 026 examples change, update the golden snapshot below in the same commit. */
const EXAMPLES = join(__dirname, '..', '..', 'v2-format', 'examples');

/** Bucket path -> example file. */
const EXAMPLE_FILES: Record<string, string> = {
  'static/v2/languages/arabic.json': join(EXAMPLES, 'languages', 'arabic.json'),
  'static/v2/languages/spanish.json': join(EXAMPLES, 'languages', 'spanish.json'),
  'static/v2/index.json': join(EXAMPLES, 'index.json'),
};

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

interface ExampleApp {
  lang: string;
  engine: string;
  book: string | null;
  title: string;
  url: string;
  orientation: 'portrait' | 'landscape';
  icon: { path: string; size: number; sha256: string };
  packs: [PackKind, string, number][];
}

/** A visible `LanguageApp` holding exactly an example app's data (the builder's extra fields are filled plausibly). */
const exampleApp = (spec: ExampleApp): LanguageApp => ({
  appKey: appKey(spec.engine, spec.book),
  appId: appId(spec.engine, spec.book, spec.lang),
  engineSlug: spec.engine,
  bookSlug: spec.book,
  state: 'on',
  title: spec.title,
  defaultTitle: spec.title,
  isDefaultTitle: true,
  order: null,
  packs: spec.packs.map(([kind, id, size]) => ({ kind, id, version: 3, size })),
  icon: spec.icon,
  engine: { orientation: spec.orientation, userType: 'child', cacheable: true, urlTemplate: 'unused-{lang}', url: spec.url },
  problems: [],
  visible: true,
});

const ftm = (lang: string, langPack: string, iconSize: number, sha256: string, langSize: number): LanguageApp =>
  exampleApp({
    lang,
    engine: 'ftm',
    book: null,
    title: 'Feed The Monster',
    url: `https://apps.curiouslearning.org/ftm/?cr_lang=${lang}`,
    orientation: 'landscape',
    icon: { path: `static/icons/${langPack}.png`, size: iconSize, sha256 },
    packs: [
      ['engine', '0f8fad5b-d9cb-469f-a165-70867728950e', 4200000],
      ['lang', langPack, langSize],
    ],
  });

const ARABIC: V2SnapshotLanguage = {
  language: {
    code: 'arabic',
    status: 'active',
    displayName: 'Arabic',
    displayNameNative: 'العربية',
    languageInEnglishName: 'Arabic',
    script: 'Arabic',
    direction: 'rtl',
  },
  apps: appList('arabic', [
    ftm('arabic', 'e4eaaaf2-d142-11e1-b3e4-080027620cdd', 13002, '594e519ae499312b29433b7dd8a97ff068defcba9755b6d5d00e84c524d67b06', 2100000),
  ]),
};

const SPANISH: V2SnapshotLanguage = {
  language: {
    code: 'spanish',
    status: 'active',
    displayName: 'Spanish',
    displayNameNative: 'Español',
    languageInEnglishName: 'Spanish',
    script: 'Latin',
    direction: 'ltr',
  },
  apps: appList('spanish', [
    ftm('spanish', '7c9e6679-7425-40de-944b-e07fc1f90ae7', 12345, '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881', 1800000),
    exampleApp({
      lang: 'spanish',
      engine: 'crwp',
      book: 'my-family',
      title: 'My Family',
      url: 'https://apps.curiouslearning.org/crwp/?book=my-family&lang=spanish',
      orientation: 'portrait',
      icon: {
        path: 'static/icons/16fd2706-8baf-433b-82eb-8c7fada847da.png',
        size: 9876,
        sha256: 'a1fce4363854ff888cff4b8e7875d600c2682390412a8cf79b37d0b11148b0fa',
      },
      packs: [
        ['engine', '886313e1-3b8a-5372-9b90-0c9aee199e5d', 2500000],
        ['core', 'a8098c1a-f86e-11da-bd1a-00112444be1e', 3100000],
        ['lang', '16fd2706-8baf-433b-82eb-8c7fada847da', 950000],
      ],
    }),
  ]),
  // CLT-130: the example's asset set (arabic has none, so its file has no `assets`).
  assets: [
    { key: 'spanish.grapheme.a', type: 'grapheme', size: 21480 },
    { key: 'spanish.grapheme.ch', type: 'grapheme', size: 18233 },
    { key: 'spanish.word.casa', type: 'word', size: null },
  ],
};

const DRAFT: V2SnapshotLanguage = {
  language: language({ code: 'fr', status: 'draft' }),
  apps: appList('fr', [app({ lang: 'fr', engine: 'ftm' })]),
};

const golden = (languages: V2SnapshotLanguage[]): V2Snapshot => ({
  revision: 42,
  publishedAt: '2026-11-13T10:00:00.000Z',
  languages,
});

const entries = (files: V2Files): [string, string][] => [...files.entries()];

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let input: V2Snapshot;
  let results: V2Files[] = [];

  given('the snapshot that describes the spec 026 examples, with a draft language too', () => {
    input = golden([SPANISH, DRAFT, ARABIC]);
  });

  given('the snapshot that describes the spec 026 examples', () => {
    input = golden([SPANISH, ARABIC]);
  });

  when('the v2 files are generated twice', () => {
    results = [generateV2Files(input), generateV2Files(input)];
  });

  when('the v2 files are generated from it, from it reversed and from it shuffled', () => {
    const [a, b, c] = input.languages;
    if (a === undefined || b === undefined || c === undefined) throw new Error('three languages expected');
    results = [
      generateV2Files(input),
      generateV2Files({ ...input, languages: [c, b, a] }),
      generateV2Files({ ...input, languages: [b, c, a] }),
    ];
  });

  when('the v2 files are generated', () => {
    results = [generateV2Files(input)];
  });

  then('both results should have the same paths in the same order and identical texts', () => {
    const [first, second] = results;
    if (first === undefined || second === undefined) throw new Error('two results expected');
    expect(entries(second)).toEqual(entries(first));
  });

  then('all three results should have the same paths in the same order and identical texts', () => {
    const [first, ...others] = results;
    if (first === undefined) throw new Error('results expected');
    expect(others).toHaveLength(2);
    for (const other of others) expect(entries(other)).toEqual(entries(first));
  });

  then(/^the files should be "(.*)"$/, (paths: string) => {
    expect([...(results[0]?.keys() ?? [])]).toEqual(list(paths));
  });

  and('each file should equal the compact form of its spec 026 example', () => {
    const files = results[0];
    if (files === undefined) throw new Error('no result');
    for (const [path, examplePath] of Object.entries(EXAMPLE_FILES)) {
      const example: unknown = JSON.parse(readFileSync(examplePath, 'utf8'));
      const text = files.get(path) ?? '';
      // Parsed first, so a failure shows the differing field; then byte for byte, so the key order is the example's.
      expect(JSON.parse(text)).toEqual(example);
      expect(text).toBe(JSON.stringify(example));
    }
  });

  then('every text should be compact JSON with no newline', () => {
    const files = results[0];
    if (files === undefined) throw new Error('no result');
    for (const text of files.values()) {
      expect(text).not.toContain('\n');
      expect(JSON.stringify(JSON.parse(text))).toBe(text);
    }
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'v2-publish.determinism.service.feature'))], [steps]);
