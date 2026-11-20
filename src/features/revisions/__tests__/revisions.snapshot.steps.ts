import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { LanguageAppList } from '@/features/language-apps';
import type { LanguageRecord } from '@/features/languages';
import type { V2Snapshot } from '@/features/v2-publish';
import { featurePath } from '@test/support/test-app';
import { createV2SnapshotLoader } from '../revisions.snapshot';

const language = (code: string, status: LanguageRecord['status']): LanguageRecord =>
  ({ code, status, displayName: code.toUpperCase(), displayNameNative: code, languageInEnglishName: code, script: 'Latin', direction: 'ltr' }) as LanguageRecord;

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let rows: LanguageRecord[] = [];
  let appsOf = new Map<string, string[]>();
  let calls: string[][] = [];
  let snapshot: V2Snapshot;

  given(/^the languages "(.*)" \(active\) and "(.*)" \(draft\), where "(.*)" has the app "(.*)"$/, (a: string, b: string, owner: string, app: string) => {
    rows = [language(a, 'active'), language(b, 'draft')];
    appsOf = new Map([[owner, [app]]]);
    calls = [];
  });

  when(/^the snapshot for revision (\d+) at "(.*)" is loaded$/, async (revision: string, publishedAt: string) => {
    const load = createV2SnapshotLoader({
      languages: { findAll: () => Promise.resolve(rows) },
      apps: {
        buildAll: (codes) => {
          calls.push([...codes]);
          return Promise.resolve(
            codes.map((code): LanguageAppList => ({
              langCode: code,
              apps: (appsOf.get(code) ?? []).map((appKey) => ({ appKey }) as LanguageAppList['apps'][number]),
              visibleCount: 0,
            })),
          );
        },
      },
    });
    snapshot = await load({ revision: Number(revision), publishedAt });
  });

  then(/^the snapshot should have revision (\d+) and the publish time "(.*)"$/, (revision: string, publishedAt: string) => {
    expect(snapshot.revision).toBe(Number(revision));
    expect(snapshot.publishedAt).toBe(publishedAt);
  });

  and(/^the snapshot languages should be "(.*)" with their language fields$/, (codes: string) => {
    expect(snapshot.languages.map((entry) => entry.language.code)).toEqual(codes.split(', '));
    expect(snapshot.languages.map((entry) => entry.language)).toEqual(rows);
    for (const entry of snapshot.languages) expect(entry.apps.langCode).toBe(entry.language.code);
  });

  and(/^the app list of "(.*)" should be "(.*)" and the app list of "(.*)" should be empty$/, (a: string, app: string, b: string) => {
    const keys = (code: string): string[] => snapshot.languages.find((entry) => entry.language.code === code)?.apps.apps.map((x) => x.appKey) ?? [];
    expect(keys(a)).toEqual([app]);
    expect(keys(b)).toEqual([]);
  });

  and(/^the app lists should have been built once, for "(.*)"$/, (codes: string) => {
    expect(calls).toEqual([codes.split(', ')]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'revisions.snapshot.feature'))], [steps]);
