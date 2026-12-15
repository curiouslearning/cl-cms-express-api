import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { LIVE_VERSION_GUARDED_FOLDERS, pickLiveVersion } from '../language-apps.live-version';

const feature = loadFeature(featurePath(__dirname, 'language-apps.live-version.service.feature'));

const ROOT = join(__dirname, '..', '..', '..', '..');
const LIVE_VERSION_FILE = 'src/features/language-apps/language-apps.live-version.ts';

interface Item {
  version: number;
  id: string;
  status?: string;
}

const parse = (text: string): Item[] =>
  text.trim() === ''
    ? []
    : text.split(', ').map((part) => {
        const [version = '0', id = '', status] = part.split(':');
        return { version: Number(version), id, ...(status === undefined ? {} : { status }) };
      });
const show = (item: Item | undefined): string =>
  item === undefined ? 'none' : [String(item.version), item.id, ...(item.status === undefined ? [] : [item.status])].join(':');

const RULES: readonly RegExp[] = [
  /\.status\b/,
  /\.version\s*(?:[<>]=?|-)/,
  /(?<![=-])[<>]=?\s*[\w.]*\.version\b/,
  /-\s*\w+\.version\b/,
  /Math\.max\(/,
];

/** True when a source line reads a status or compares versions (comment lines are ignored). */
const violates = (line: string): boolean => {
  const code = line.trim();
  if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) return false;
  return RULES.some((rule) => rule.test(code));
};

const sources = (folder: string): string[] =>
  readdirSync(join(ROOT, folder), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split('\\').join('/'))
    .filter((file) => !file.includes('/__tests__/'));

defineFeature(feature, (test) => {
  test('The highest version is live', ({ given, when, then, and }) => {
    let items: Item[] = [];
    let live: Item | undefined;
    given(/^the versions "(.*)"$/, (text: string) => {
      items = parse(text);
    });
    when('the live version is picked', () => {
      live = pickLiveVersion(items);
    });
    then(/^the live version should be "(.*)"$/, (expected: string) => {
      expect(show(live)).toBe(expected);
    });
    and(/^the versions should still be "(.*)"$/, (text: string) => {
      expect(items).toEqual(parse(text));
    });
  });

  test('The guarded folders choose versions only through pickLiveVersion', ({ then, and }) => {
    then(/^the guarded folders should include "(.*)"$/, (folder: string) => {
      expect(LIVE_VERSION_GUARDED_FOLDERS).toContain(folder);
    });
    and(/^the guarded folders should include "(.*)"$/, (folder: string) => {
      expect(LIVE_VERSION_GUARDED_FOLDERS).toContain(folder);
    });
    and(/^the guarded folders should include "(.*)"$/, (folder: string) => {
      expect(LIVE_VERSION_GUARDED_FOLDERS).toContain(folder);
    });
    and(
      'no source in the guarded folders other than the live-version file should read a status or compare versions',
      () => {
        const offenders = LIVE_VERSION_GUARDED_FOLDERS.flatMap(sources)
          .filter((file) => file !== LIVE_VERSION_FILE)
          .flatMap((file) =>
            readFileSync(join(ROOT, file), 'utf8')
              .split('\n')
              .map((line, index) => ({ file, line: index + 1, text: line }))
              .filter((entry) => violates(entry.text)),
          );
        expect(offenders).toEqual([]);
      },
    );
  });

  test('The guard recognises a version choice made elsewhere', ({ then }) => {
    then(/^the line "(.*)" should be reported as (a violation|fine)$/, (line: string, verdict: string) => {
      expect(violates(line)).toBe(verdict === 'a violation');
    });
  });
});
