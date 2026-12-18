import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { appId, appKey, assertContentKey, iconPath, indexPath, languagePath, packFilePath, packManifestPath } from '..';

const feature = loadFeature(featurePath(__dirname, 'v2-format.paths.service.feature'));

/** An empty Gherkin cell means "no book". */
const bookOf = (book: string): string | null => (book === '' ? null : book);

/** `(empty)` in a Gherkin cell means the empty string. */
const textOf = (cell: string): string => (cell === '(empty)' ? '' : cell);

/** Control characters by name: C0 (NUL, TAB, LF), DEL and C1 (NEL). */
const CONTROL: Record<string, string> = { NUL: '\u0000', TAB: '\t', LF: '\n', DEL: '\u007f', NEL: '\u0085' };

const builders: Record<string, (value: string) => string> = {
  language: languagePath,
  'pack manifest': packManifestPath,
  icon: iconPath,
  'pack file': (value) => packFilePath(value, 'index.html'),
};

defineFeature(feature, (test) => {
  test('Every path is built in one place', ({ then, and }) => {
    then(/^the index path should be "(.*)"$/, (expected: string) => {
      expect(indexPath()).toBe(expected);
    });
    and(/^the language path of "(.*)" should be "(.*)"$/, (code: string, expected: string) => {
      expect(languagePath(code)).toBe(expected);
    });
    and(/^the pack manifest path of "(.*)" should be "(.*)"$/, (id: string, expected: string) => {
      expect(packManifestPath(id)).toBe(expected);
    });
    and(/^the icon path of "(.*)" should be "(.*)"$/, (id: string, expected: string) => {
      expect(iconPath(id)).toBe(expected);
    });
  });

  test('A pack file path keeps sub-folders and drops a leading slash', ({ then }) => {
    then(/^the pack file path of "(.*)" and "(.*)" should be "(.*)"$/, (id: string, rel: string, expected: string) => {
      expect(packFilePath(id, rel)).toBe(expected);
    });
  });

  test('An id or code that would leave its folder is refused', ({ then }) => {
    then(/^building a (.*) path for "(.*)" should fail$/, (kind: string, value: string) => {
      const build = builders[kind];
      if (build === undefined) throw new Error(`Unknown path kind "${kind}"`);
      expect(() => build(value)).toThrow(/Invalid/);
    });
  });

  test('A pack file path that would leave the pack is refused', ({ then }) => {
    then(/^building the pack file path of "(.*)" and "(.*)" should fail$/, (id: string, rel: string) => {
      // Gherkin keeps `\\` as two characters; the scenario means one backslash.
      expect(() => packFilePath(id, rel.replaceAll('\\\\', '\\'))).toThrow(/Invalid pack file path/);
    });
  });

  test('A pack file path with a control character is refused', ({ then }) => {
    then(
      /^building the pack file path of "(.*)" and "(.*)" with (.*) inside should fail$/,
      (id: string, rel: string, name: string) => {
        const char = CONTROL[name];
        if (char === undefined) throw new Error(`Unknown control character "${name}"`);
        expect(() => packFilePath(id, rel.replace('/', `/x${char}`))).toThrow(/Invalid pack file path/);
      },
    );
  });

  test('Other dots and characters stay allowed in a pack file path', ({ then }) => {
    then(/^the pack file path of "(.*)" and "(.*)" should be "(.*)"$/, (id: string, rel: string, expected: string) => {
      expect(packFilePath(id, rel)).toBe(expected);
    });
  });

  test('App key and app id', ({ then, and }) => {
    then(/^the app key of "(.*)" and "(.*)" should be "(.*)"$/, (engine: string, book: string, expected: string) => {
      expect(appKey(engine, bookOf(book))).toBe(expected);
    });
    and(
      /^the app id of "(.*)", "(.*)" and "(.*)" should be "(.*)"$/,
      (engine: string, book: string, langCode: string, expected: string) => {
        expect(appId(engine, bookOf(book), langCode)).toBe(expected);
      },
    );
  });

  test('App key and app id refuse parts that are not slugs', ({ then }) => {
    then(
      /^building the app id of "(.*)", "(.*)" and "(.*)" should fail naming the (.*)$/,
      (engine: string, book: string, langCode: string, part: string) => {
        const bookValue = book === '' ? null : textOf(book);
        expect(() => appId(textOf(engine), bookValue, textOf(langCode))).toThrow(`Invalid ${part}`);
      },
    );
  });

  test('An empty app key is refused', ({ then }) => {
    then(/^building the app key of "(.*)" and no book should fail naming the (.*)$/, (engine: string, part: string) => {
      expect(() => appKey(engine, null)).toThrow(`Invalid ${part}`);
    });
  });

  test('The content store accepts every key the v2 path helpers build (spec 028)', ({ then }) => {
    then(/^the content key "(.*)" should be accepted$/, (key: string) => {
      expect(() => {
        assertContentKey(key);
      }).not.toThrow();
    });
  });

  test('The content store refuses keys outside static/ or that break the path rule (spec 028)', ({ then }) => {
    then(/^the content key "(.*)" should be refused$/, (key: string) => {
      // Gherkin keeps `\\` as two characters; the scenario means one backslash.
      expect(() => {
        assertContentKey(key.replaceAll('\\\\', '\\'));
      }).toThrow(/Invalid object key/);
    });
  });

  test('The content store refuses a control character in a key (spec 028)', ({ then }) => {
    then(/^the content key "(.*)" with (.*) inside should be refused$/, (key: string, name: string) => {
      const char = CONTROL[name];
      if (char === undefined) throw new Error(`Unknown control character "${name}"`);
      expect(() => {
        assertContentKey(`${key}${char}b`);
      }).toThrow(/Invalid object key/);
    });
  });

  test('The content store accepts keys up to 1024 bytes in UTF-8 (spec 028)', ({ then, and }) => {
    // `static/` (7 bytes) + `ñ` (2 bytes each) + `a` to pad: the limit counts UTF-8 bytes, not characters.
    const keyOf = (bytes: number): string => {
      const rest = bytes - 'static/'.length;
      return `static/${'ñ'.repeat(Math.floor(rest / 2))}${'a'.repeat(rest % 2)}`;
    };
    then(/^a content key of (\d+) bytes in UTF-8 should be accepted$/, (bytes: string) => {
      expect(Buffer.byteLength(keyOf(Number(bytes)))).toBe(Number(bytes));
      expect(() => {
        assertContentKey(keyOf(Number(bytes)));
      }).not.toThrow();
    });
    and(/^a content key of (\d+) bytes in UTF-8 should be refused$/, (bytes: string) => {
      expect(Buffer.byteLength(keyOf(Number(bytes)))).toBe(Number(bytes));
      expect(() => {
        assertContentKey(keyOf(Number(bytes)));
      }).toThrow(/Invalid object key/);
    });
  });
});
