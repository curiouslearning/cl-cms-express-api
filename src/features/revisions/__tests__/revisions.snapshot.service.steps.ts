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
  let assetCalls: string[] = [];
  let withAssets = false;
  let breaksWith: string | undefined;
  let failedCheck: { appId: string; message: string } | undefined;
  let warnings: { msg: string; fields: unknown }[] = [];

  given(/^the languages "(.*)" \(active\) and "(.*)" \(draft\), where "(.*)" has the app "(.*)"$/, (a: string, b: string, owner: string, app: string) => {
    rows = [language(a, 'active'), language(b, 'draft')];
    appsOf = new Map([[owner, [app]]]);
    calls = [];
    assetCalls = [];
    withAssets = false;
    breaksWith = undefined;
    failedCheck = undefined;
    warnings = [];
  });

  and(/^working out the asset set of "(.*)" breaks with "(.*)"$/, (_code: string, message: string) => {
    withAssets = true;
    breaksWith = message;
  });

  and(/^the asset check of "(.*)" couldn't run because "(.*)"$/, (appId: string, message: string) => {
    withAssets = true;
    failedCheck = { appId, message };
  });

  and('the asset set of each language is its code\'s letter', () => {
    withAssets = true;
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
              apps: (appsOf.get(code) ?? []).map((appKey) => ({ appKey, visible: true }) as LanguageAppList['apps'][number]),
              visibleCount: 0,
            })),
          );
        },
      },
      ...(withAssets
        ? {
            assets: {
              forList: (list: LanguageAppList) => {
                assetCalls.push(list.langCode);
                if (breaksWith !== undefined) return Promise.reject(new Error(breaksWith));
                return Promise.resolve({
                  assets: [{ key: `${list.langCode}.grapheme.a`, type: 'grapheme' as const, size: 0 }],
                  uses: failedCheck ? [] : [{ appId: `ftm::${list.langCode}`, keys: [`${list.langCode}.grapheme.a`] }],
                  apps: failedCheck ? [{ appId: failedCheck.appId, status: 'check-failed' as const, message: failedCheck.message }] : [],
                });
              },
              logger: {
                warn: (msg: string, fields?: unknown) => {
                  warnings.push({ msg, fields });
                },
              },
            },
          }
        : {}),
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

  then(/^the asset set of "(.*)" should be "(.*)"$/, (code: string, keys: string) => {
    expect(snapshot.languages.find((entry) => entry.language.code === code)?.assets?.map((asset) => asset.key)).toEqual(keys.split(', '));
  });

  and(/^"(.*)" should have no asset set$/, (code: string) => {
    expect(snapshot.languages.find((entry) => entry.language.code === code)).not.toHaveProperty('assets');
  });

  and(/^asset sets should have been worked out for "(.*)" only$/, (codes: string) => {
    expect(assetCalls).toEqual(codes.split(', '));
  });

  and(/^a warning should name "(.*)" and "(.*)"$/, (subject: string, reason: string) => {
    expect(warnings.some(({ msg, fields }) => `${msg} ${JSON.stringify(fields)}`.includes(subject) && JSON.stringify(fields).includes(reason))).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'revisions.snapshot.service.feature'))], [steps]);
