import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { indexPath, languagePath, type V2App, type V2Index, type V2LanguageFile } from '@/features/v2-format';
import { featurePath } from '@test/support/test-app';
import { diffRevisionFiles } from '../revisions.diff';
import type { LanguageChange, RevisionFile } from '../revisions.types';

type Row = Record<string, string>;

/** The v2 files of a table: one row per app, grouped by language in first-seen order. */
const filesOf = (rows: Row[], revision: number): RevisionFile[] => {
  const languages = new Map<string, { name: string; apps: V2App[] }>();
  for (const row of rows) {
    const lang = row['lang'] ?? '';
    const engine = row['app'] ?? '';
    const name = row['langName'] ?? '';
    const language = languages.get(lang) ?? { name: lang, apps: [] };
    if (name !== '') language.name = name;
    const langPack = row['langPack'] ?? '';
    const url = row['url'] ?? '';
    language.apps.push({
      id: `${engine}::${lang}`,
      engine,
      book: null,
      title: row['title'] ?? '',
      url: url === '' ? `https://games.example/${engine}` : url,
      orientation: 'portrait',
      userType: 'child',
      cacheable: true,
      icon: { path: `static/icons/${langPack}.png`, size: 2, sha256: 'a'.repeat(64) },
      packs: [
        { kind: 'engine', id: row['enginePack'] ?? '', size: 3 },
        { kind: 'lang', id: langPack, size: 1 },
      ],
    });
    languages.set(lang, language);
  }
  const files: RevisionFile[] = [];
  const index: V2Index = { schemaVersion: 2, revision, publishedAt: `2026-11-2${String(revision)}T09:30:00.000Z`, languages: [] };
  for (const [code, { name, apps }] of languages) {
    const file: V2LanguageFile = { schemaVersion: 2, revision, langCode: code, apps, assets: [] };
    files.push({ path: languagePath(code), json: file });
    index.languages.push({ code, name, nativeName: code, englishName: code, script: 'Latin', direction: 'ltr', appCount: apps.length });
  }
  files.push({ path: indexPath(), json: index });
  return files;
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let liveRows: Row[] = [];
  let live: RevisionFile[] | null = null;
  let changes: LanguageChange[] = [];

  given('the live files publish:', (rows: Row[]) => {
    liveRows = rows;
    live = filesOf(rows, 1);
  });

  given('nothing was published', () => {
    live = null;
  });

  when('the files to publish are:', (rows: Row[]) => {
    changes = diffRevisionFiles(live, filesOf(rows, 2));
  });

  when('the files to publish are the live ones', () => {
    changes = diffRevisionFiles(live, filesOf(liveRows, 2));
  });

  when(/^the files to publish are the live ones with an asset added to "(.*)"$/, (lang: string) => {
    const files = filesOf(liveRows, 2);
    const file = files.find((candidate) => candidate.path === languagePath(lang))?.json as V2LanguageFile;
    file.assets = [{ key: `${lang}.grapheme.a`, type: 'grapheme', size: 10 }];
    changes = diffRevisionFiles(live, files);
  });

  then('the changes should be:', (json: string) => {
    expect(changes).toEqual(JSON.parse(json) as unknown);
  });

  then('there should be no change', () => {
    expect(changes).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'revisions.diff.service.feature'))], [steps]);
