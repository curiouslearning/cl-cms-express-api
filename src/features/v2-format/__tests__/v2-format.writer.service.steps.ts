import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { V2Index, V2IndexLanguage, V2LanguageFile } from '..';
import { createV2Validator, type V2Check } from '..';

const feature = loadFeature(featurePath(__dirname, 'v2-format.writer.service.feature'));

const EXAMPLES = path.join(__dirname, '..', 'examples');

const language = (code: string, englishName: string): V2IndexLanguage => ({
  code,
  name: englishName,
  nativeName: englishName,
  englishName,
  script: 'Latin',
  direction: 'ltr',
  appCount: 1,
});

/** "spanish:Spanish, arabic:Arabic" → an index listing those languages in that order. */
const indexWith = (list: string): V2Index => ({
  schemaVersion: 2,
  revision: 1,
  publishedAt: '2026-11-16T09:00:00Z',
  languages: list.split(',').map((pair) => {
    const [code = '', englishName = ''] = pair.trim().split(':');
    return language(code, englishName);
  }),
});

const issuesOf = (check: V2Check<unknown>): { path: string; message: string }[] => {
  if (check.valid) throw new Error('Expected the document to be invalid');
  return check.issues;
};

defineFeature(feature, (test) => {
  let index: V2Index;
  let file: V2LanguageFile;

  const givenIndex = (given: (m: RegExp, fn: (list: string) => void) => void): void => {
    given(/^an index with the languages "(.*)"$/, (list: string) => {
      index = indexWith(list);
    });
  };
  const thenIndexFails = (then: (m: RegExp, fn: (at: string, text: string) => void) => void): void => {
    then(/^validating the index should fail at "(.*)" with "(.*)"$/, (at, text) => {
      expect(issuesOf(createV2Validator().index(index))).toEqual([
        { path: at, message: expect.stringContaining(text.replaceAll('\\"', '"')) as unknown },
      ]);
    });
  };

  test('Languages out of order are refused', ({ given, then }) => {
    givenIndex(given);
    thenIndexFails(then);
  });

  test('Languages with the same English name are sorted by code', ({ given, then }) => {
    givenIndex(given);
    thenIndexFails(then);
    givenIndex(given);
    then('the index should be valid', () => {
      expect(createV2Validator().index(index)).toEqual({ valid: true, value: index });
    });
  });

  const givenLanguageFile = (given: (m: RegExp, fn: (code: string) => void) => void): void => {
    given(/^the example language file "(.*)"$/, (code: string) => {
      file = JSON.parse(readFileSync(path.join(EXAMPLES, 'languages', `${code}.json`), 'utf8')) as V2LanguageFile;
    });
  };
  const thenLanguageFileFails = (then: (m: RegExp, fn: (at: string, text: string) => void) => void): void => {
    then(/^validating the language file should fail at "(.*)" with "(.*)"$/, (at, text) => {
      expect(issuesOf(createV2Validator().languageFile(file))).toEqual([
        { path: at, message: expect.stringContaining(text.replaceAll('\\"', '"')) as unknown },
      ]);
    });
  };

  test('An app id must be built from its own fields', ({ given, when, then }) => {
    givenLanguageFile(given);
    when(/^app (\d+) has the id "(.*)"$/, (at: string, id: string) => {
      const app = file.apps[Number(at)];
      if (app === undefined) throw new Error(`No app ${at}`);
      app.id = id;
    });
    thenLanguageFileFails(then);
  });

  test("Schema problems are reported before the writer's checks", ({ given, when, then }) => {
    givenIndex(given);
    when(/^its revision is (\d+)$/, (revision: string) => {
      index.revision = Number(revision);
    });
    then(/^validating the index should fail at "(.*)" only$/, (at: string) => {
      expect(issuesOf(createV2Validator().index(index)).map((i) => i.path)).toEqual([at]);
    });
  });

  const thenIndexIsValid = (then: (m: string, fn: () => void) => void): void => {
    then('the index should be valid', () => {
      expect(createV2Validator().index(index)).toEqual({ valid: true, value: index });
    });
  };

  test('English names sort alphabetically, whatever their case (spec 033 US2.1, CLT-264)', ({ given, then }) => {
    givenIndex(given);
    thenIndexIsValid(then);
    givenIndex(given);
    thenIndexFails(then);
  });

  test('An accented first letter sorts with its plain letter (spec 033 US2.2, US2.3, CLT-264)', ({ given, then }) => {
    givenIndex(given);
    thenIndexIsValid(then);
    givenIndex(given);
    thenIndexIsValid(then);
    givenIndex(given);
    thenIndexFails(then);
  });

  test('English names that differ only by case or accents are sorted by code (spec 033 US2.5, CLT-264)', ({ given, then }) => {
    givenIndex(given);
    thenIndexFails(then);
    givenIndex(given);
    thenIndexIsValid(then);
    givenIndex(given);
    thenIndexFails(then);
  });

  test('A language code listed twice is refused, even when the copies are apart', ({ given, then }) => {
    givenIndex(given);
    thenIndexFails(then);
  });

  test('An app listed twice in a language file is refused, even when the copies are apart', ({ given, when, then }) => {
    givenLanguageFile(given);
    when(/^app (\d+) is listed again at the end$/, (at: string) => {
      const app = file.apps[Number(at)];
      if (app === undefined) throw new Error(`No app ${at}`);
      file.apps.push(structuredClone(app));
    });
    thenLanguageFileFails(then);
  });

  /** The example's asset list (CLT-130): the spanish example has one. */
  const assetsOf = (): NonNullable<V2LanguageFile['assets']> => {
    if (file.assets === undefined) throw new Error('The example has no assets');
    return file.assets;
  };

  test('Assets out of order are refused (CLT-130)', ({ given, when, then }) => {
    givenLanguageFile(given);
    when(/^asset (\d+) is moved to the end$/, (at: string) => {
      const [moved] = assetsOf().splice(Number(at), 1);
      if (moved === undefined) throw new Error(`No asset ${at}`);
      assetsOf().push(moved);
    });
    thenLanguageFileFails(then);
  });

  test('An asset listed twice is refused, even when the copies are apart (CLT-130)', ({ given, when, then }) => {
    givenLanguageFile(given);
    when(/^asset (\d+) is listed again at the end$/, (at: string) => {
      const asset = assetsOf()[Number(at)];
      if (asset === undefined) throw new Error(`No asset ${at}`);
      assetsOf().push(structuredClone(asset));
    });
    thenLanguageFileFails(then);
  });
});
