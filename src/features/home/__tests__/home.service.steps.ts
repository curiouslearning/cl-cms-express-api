import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AppProblem } from '@/features/language-apps';
import type { AppAssetCheck } from '@/features/language-assets';
import type { LiveRevision, Revision } from '@/features/revisions';
import { AppError } from '@/shared/http/errors';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createHomeService, type HomeDeps } from '../home.service';
import type { HomeLanguageStatus, HomeSummary } from '../home.types';

type Preview = Awaited<ReturnType<HomeDeps['preview']>>;
type Audit = Awaited<ReturnType<HomeDeps['uiTextAudit']>>;
type LibraryCounts = Awaited<ReturnType<HomeDeps['librarySummary']>>['counts'];

/** An app id as the CMS builds it: `<engine>[:<book>]::<lang>`. */
const appIdOf = (appKey: string, langCode: string): string => `${appKey}::${langCode}`;

const problemOf = (code: string): AppProblem => {
  if (code !== 'missing-icon') throw new Error(`no fake for the problem ${code}`);
  return { code: 'missing-icon', pack: { id: 'pack', kind: 'lang', version: 1 } };
};

const emptyPreview = (): Preview => ({ comparedTo: null, summary: { languageCount: 0, appCount: 0 }, anythingToPublish: false, changes: [], problems: [] });

class UnexpectedError extends Error {}

const steps: StepDefinitions = ({ given, when, then }) => {
  let languages: { code: string; displayName: string; status: HomeLanguageStatus }[] = [];
  let library = new Map<string, LibraryCounts>();
  let audit: Audit = { sourceLanguage: 'en', total: 0, languages: [] };
  let apps: { code: string; app: string; state: 'on' | 'off' | 'removed'; problems: string; check: string }[] = [];
  let status: LiveRevision = { live: null, running: null };
  let files: { path: string; json: unknown }[] = [];
  let preview: () => Promise<Preview> = () => Promise.resolve(emptyPreview());
  let summary: HomeSummary | undefined;
  let error: unknown;
  /** The languages whose library is being read right now, and the most read at once. */
  let reading = new Map<string, number>();
  let failing = new Set<string>();
  let logged: { msg: string; fields: Record<string, unknown> }[] = [];
  let mostAtOnce = 0;

  /** A read of one language's library that takes a turn of the event loop, so overlapping reads show. */
  const timed = async <T>(code: string, answer: () => T): Promise<T> => {
    reading.set(code, (reading.get(code) ?? 0) + 1);
    mostAtOnce = Math.max(mostAtOnce, reading.size);
    await new Promise((resolve) => setImmediate(resolve));
    const count = (reading.get(code) ?? 1) - 1;
    if (count === 0) reading.delete(code);
    else reading.set(code, count);
    return answer();
  };

  const deps = (): HomeDeps => ({
    languages: () => Promise.resolve(languages),
    librarySummary: (code) =>
      timed(code, () => {
        if (failing.has(`library ${code}`)) throw new Error('the library summary failed on purpose');
        const counts = library.get(code);
        if (counts === undefined) throw new Error(`no library for ${code}`);
        return { counts };
      }),
    uiTextAudit: () => Promise.resolve(audit),
    appLists: (codes) =>
      Promise.resolve(
        codes.map((langCode) => ({
          langCode,
          apps: apps
            .filter((row) => row.code === langCode)
            .map((row) => {
              const problems = row.problems === '' ? [] : row.problems.split(',').map(problemOf);
              return { appId: appIdOf(row.app, langCode), title: row.app, state: row.state, problems, visible: row.state === 'on' && problems.length === 0 };
            }),
        })),
      ),
    checks: (list) =>
      timed(list.langCode, () => {
        if (failing.has(`checks ${list.langCode}`)) throw new Error('the checks failed on purpose');
        return {
        apps: list.apps
          .filter((app) => app.visible)
          .map((app): AppAssetCheck => {
            const row = apps.find((entry) => entry.code === list.langCode && appIdOf(entry.app, list.langCode) === app.appId);
            const checkStatus = (row?.check ?? 'complete') as AppAssetCheck['status'];
            return {
              appId: app.appId,
              engine: 'engine',
              book: null,
              title: app.title,
              status: checkStatus,
              message: checkStatus === 'check-failed' ? 'Unknown game' : null,
              rules: [],
            };
          }),
        };
      }),
    publishStatus: () => Promise.resolve(status),
    preview: () => preview(),
    logger: { error: (msg, fields) => logged.push({ msg, fields: fields ?? {} }) },
    revisionFiles: (number) => {
      if (number !== status.live?.number) throw new Error(`no files for revision ${String(number)}`);
      return Promise.resolve(files);
    },
  });

  const read = async (): Promise<HomeSummary> => {
    summary = await createHomeService(deps()).summary();
    return summary;
  };
  const result = (): HomeSummary => {
    if (summary === undefined) throw new Error('the summary was not read');
    return summary;
  };
  const row = (code: string) => {
    const found = result().languages.find((entry) => entry.code === code);
    if (found === undefined) throw new Error(`no readiness row for ${code}`);
    return found;
  };

  given('the languages:', (rows: { code: string; name: string; status: HomeLanguageStatus }[]) => {
    languages = rows.map((entry) => ({ code: entry.code, displayName: entry.name, status: entry.status }));
    library = new Map();
    apps = [];
    status = { live: null, running: null };
    files = [];
    preview = () => Promise.resolve(emptyPreview());
    summary = undefined;
    error = undefined;
    reading = new Map();
    mostAtOnce = 0;
    failing = new Set();
    logged = [];
  });

  given("each language's library:", (rows: Record<string, string>[]) => {
    for (const entry of rows) {
      const zero = { total: 0, missingAudio: 0 };
      library.set(entry['code'] ?? '', {
        grapheme: { total: Number(entry['grapheme']), missingAudio: Number(entry['missing']) },
        phoneme: zero,
        syllable: zero,
        word: { total: Number(entry['word']), missingAudio: Number(entry['missing words']) },
        sentence: zero,
        ui_text: { total: Number(entry['ui_text']), missingAudio: 0 },
      });
    }
  });

  given(/^the UI text audit, with (\d+) English strings:$/, (total: string, rows: Record<string, string>[]) => {
    audit = {
      sourceLanguage: 'en',
      total: Number(total),
      languages: rows.map((entry) => ({
        languageCode: entry['code'] ?? '',
        displayName: entry['name'] ?? '',
        counts: { missing: Number(entry['missing']), draft: Number(entry['draft']), outOfDate: Number(entry['outOfDate']), approved: Number(entry['approved']) },
        keys: { missing: [], draft: [], outOfDate: [] },
      })),
    };
  });

  given('the apps:', (rows: { code: string; app: string; state: 'on' | 'off' | 'removed'; problems: string; check: string }[]) => {
    apps = rows;
  });

  given('there are no languages', () => {
    // With no language there is no library, no app and no UI text to audit (English is a language too).
    languages = [];
    apps = [];
    audit = { sourceLanguage: 'en', total: 0, languages: [] };
  });

  given(/^a Publish now would add "(.*)" with (\d+) apps?$/, (langCode: string, count: string) => {
    const appChanges = Array.from({ length: Number(count) }, (_, index) => ({
      appId: `app${String(index)}::${langCode}`,
      title: 'App',
      change: 'added' as const,
      titleChange: null,
      packs: [],
      fields: [],
    }));
    preview = () =>
      Promise.resolve({
        ...emptyPreview(),
        summary: { languageCount: 1, appCount: Number(count) },
        anythingToPublish: true,
        changes: [{ langCode, change: 'added', reason: null, fields: [], apps: appChanges, order: null }],
      });
  });

  given(/^revision (\d+) was published by "(.*)" with the apps "(.*)"$/, (number: string, email: string, spec: string) => {
    const perLanguage = spec.split(';').map((part) => {
      const [code = '', ids = ''] = part.split(': ');
      return { langCode: code.trim(), appIds: ids.split(',').map((id) => id.trim()) };
    });
    const live: Revision = {
      number: Number(number),
      state: 'published',
      startedBy: email,
      startedAt: '2026-12-16T10:00:00.000Z',
      finishedAt: '2026-12-16T10:01:00.000Z',
      summary: { languageCount: perLanguage.length, appCount: perLanguage.reduce((sum, entry) => sum + entry.appIds.length, 0) },
      warnings: [],
      rollbackOf: null,
    };
    status = { ...status, live };
    files = [
      ...perLanguage.map((entry) => ({
        path: `static/v2/languages/${entry.langCode}.json`,
        json: { schemaVersion: 2, revision: live.number, langCode: entry.langCode, apps: entry.appIds.map((id) => ({ id })) },
      })),
      { path: 'static/v2/index.json', json: { schemaVersion: 2, revision: live.number, languages: [] } },
    ];
  });

  given(/^revision (\d+) started by "(.*)" is running$/, (number: string, email: string) => {
    status = { ...status, running: { number: Number(number), startedBy: email, startedAt: '2026-12-16T11:00:00.000Z', releasesAt: '2026-12-16T11:10:00.000Z' } };
  });

  given(/^the preview fails with the API error "(.*)" "(.*)"$/, (code: string, message: string) => {
    preview = () => Promise.reject(new AppError(422, code, message));
  });

  given(/^the preview fails with the API error (\d+) "(.*)" "(.*)"$/, (status: string, code: string, message: string) => {
    preview = () => Promise.reject(new AppError(Number(status), code, message));
  });

  then(/^the error should be the API error "(.*)"$/, (code: string) => {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
  });

  given('the preview fails with an unexpected error', () => {
    preview = () => Promise.reject(new UnexpectedError('boom'));
  });

  when('the summary is read', async () => {
    await read();
  });

  when('the summary is read and fails', async () => {
    error = await captureError(read);
  });

  given(/^the (library summary|checks) of "(.*)" fails?$/, (part: string, code: string) => {
    failing.add(`${part === 'checks' ? 'checks' : 'library'} ${code}`);
  });

  then(/^the readiness of "(.*)" should have no library and fail "(.*)"$/, (code: string, part: string) => {
    expect(row(code).library).toBeNull();
    expect(row(code).failed).toEqual([part]);
  });

  then(/^the readiness of "(.*)" should fail "(.*)"$/, (code: string, part: string) => {
    expect(row(code).failed).toEqual([part]);
  });

  then(/^the readiness of "(.*)" should fail nothing$/, (code: string) => {
    expect(row(code).failed).toEqual([]);
  });

  then(/^the readiness of "(.*)" should have (\d+) (blocking|failed) checks?$/, (code: string, count: string, kind: string) => {
    expect(row(code).checks[kind === 'blocking' ? 'blocking' : 'checkFailed']).toBe(Number(count));
  });

  then(/^an error should have been logged for "(.*)" and "(.*)"$/, (code: string, part: string) => {
    expect(logged).toEqual([expect.objectContaining({ fields: expect.objectContaining({ langCode: code, part }) as unknown })]);
  });

  then('no two languages should have been read at the same time', () => {
    expect(mostAtOnce).toBe(1);
  });

  then('the error should be the unexpected error', () => {
    expect(error).toBeInstanceOf(UnexpectedError);
  });

  then(/^the languages should be counted as (\d+) draft, (\d+) active and (\d+) retired$/, (draft: string, active: string, retired: string) => {
    expect(result().counts.languages).toEqual({ draft: Number(draft), active: Number(active), retired: Number(retired) });
  });

  then(/^(\d+) library items should be missing audio$/, (count: string) => {
    expect(result().counts.missingAudio).toBe(Number(count));
  });

  then(/^(\d+) UI text strings should not be approved$/, (count: string) => {
    expect(result().counts.uiTextNotApproved).toBe(Number(count));
  });

  then(/^(\d+) apps? should not be publishable$/, (count: string) => {
    expect(result().counts.appsThatCannotPublish).toBe(Number(count));
  });

  then(/^the apps with problems should be "(.*)"$/, (expected: string) => {
    const text = result().attention.appProblems.map((entry) => `${entry.langCode} ${entry.appId} ${entry.problems.map((problem) => problem.code).join(',')}`);
    expect(text.join(', ')).toBe(expected);
  });

  then(/^the short checks should be "(.*)"$/, (expected: string) => {
    expect(result().attention.shortChecks.map((entry) => `${entry.langCode} ${entry.appId} ${entry.status}`).join(', ')).toBe(expected);
  });

  then(/^the short check of "(.*)" should say "(.*)"$/, (appId: string, message: string) => {
    expect(result().attention.shortChecks.find((entry) => entry.appId === appId)?.message).toBe(message);
  });

  then(/^the UI text row should be "(.*)"$/, (expected: string) => {
    const text = result().attention.uiText.map((entry) => `${entry.langCode} ${entry.displayName} missing ${String(entry.missing)} out of date ${String(entry.outOfDate)}`);
    expect(text.join(', ')).toBe(expected);
  });

  then(/^the readiness table should list "(.*)"$/, (codes: string) => {
    expect(result().languages.map((entry) => entry.code).join(', ')).toBe(codes);
  });

  then(/^the readiness of "(.*)" should be:$/, (code: string, json: string) => {
    expect(row(code)).toEqual(JSON.parse(json));
  });

  then(/^the UI text of "(.*)" should be null$/, (code: string) => {
    expect(row(code).uiText).toBeNull();
  });

  then(/^the readiness of "(.*)" should have (\d+) apps? published of (\d+)$/, (code: string, published: string, total: string) => {
    expect(row(code).apps).toEqual({ published: Number(published), total: Number(total) });
  });

  then('the publish card should be:', (json: string) => {
    expect(result().publish).toEqual(JSON.parse(json));
  });

  then("the publish card's live revision should be:", (json: string) => {
    expect(result().publish.live).toEqual(JSON.parse(json));
  });

  then("the publish card's running publish should be:", (json: string) => {
    expect(result().publish.running).toEqual(JSON.parse(json));
  });

  then(/^the publish card's pending part should be null with the error "(.*)" "(.*)"$/, (code: string, message: string) => {
    expect(result().publish.pending).toBeNull();
    expect(result().publish.pendingError).toEqual({ code, message });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'home.service.feature'))], [steps]);
