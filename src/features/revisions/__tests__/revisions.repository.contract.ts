import type { StepDefinitions } from 'jest-cucumber';
import type { UnitHandle, UnitOfWork } from '@/shared/data/unit-of-work';
import type { RevisionHead, RevisionPage, RevisionRecord, RevisionsRepository, StartResult } from '../revisions.repository';
import type { RevisionFile, RevisionProvenance, RevisionState } from '../revisions.types';

/** Builds a fresh repository holding exactly these rows. */
export type RevisionsRepositoryFactory = (rows: RevisionRecord[]) => Promise<{ repo: RevisionsRepository; unitOfWork: UnitOfWork }>;

/** `09:30` → 2026-11-20T09:30:00.000Z. */
export const at = (time: string): Date => new Date(`2026-11-20T${time}:00.000Z`);

/** Two files whose JSON key order is not alphabetical, so a store that sorts keys is caught. */
const TWO_FILES: RevisionFile[] = [
  { path: 'static/v2/languages/es.json', json: { schemaVersion: 2, revision: 1, langCode: 'es', apps: [{ zeta: 1, alpha: 2 }] } },
  { path: 'static/v2/index.json', json: { schemaVersion: 2, revision: 1, publishedAt: '2026-11-20T09:25:00.000Z', languages: [] } },
];
const PROVENANCE: RevisionProvenance[] = [
  {
    langCode: 'es',
    snapshotId: 'snap-1',
    apps: [{ appId: 'ftm::es', keys: ['es.word.sol'] }],
    assets: [{ key: 'es.word.sol', review: { state: 'aiChecked', changedSince: false }, recordings: [{ soundId: null, version: 2, state: 'notReviewed', changedSince: false }] }],
  },
];
/** The files of a revision whose one language file lists these packs. */
const filesListing = (packs: string): RevisionFile[] => [
  { path: 'static/v2/languages/es.json', json: { langCode: 'es', apps: [{ id: 'ftm::es', packs: packs.split(' ').map((id) => ({ id })) }] } },
  { path: 'static/v2/index.json', json: { languages: [] } },
];
const MISSING_DETAILS = { revision: 1, missing: [{ path: 'static/icons/x.png', kind: 'icon' }] };

/** A seed row from a table row: only number, state and start time vary; the rest has defaults. */
const seedRow = (row: Record<string, string>): RevisionRecord => {
  const state = (row['state'] ?? 'running') as RevisionState;
  const startedAt = at(row['startedAt'] ?? '09:00');
  return {
    number: Number(row['number']),
    state,
    startedBy: row['startedBy'] ?? 'editor@curiouslearning.org',
    bucket: 'memory',
    startedAt,
    finishedAt: state === 'running' ? null : new Date(startedAt.getTime() + 60_000),
    files: row['files'] === 'two files' ? structuredClone(TWO_FILES) : row['packs'] ? filesListing(row['packs']) : null,
    summary: null,
    warnings: [],
    error: state === 'failed' ? { code: 'NOTHING_TO_PUBLISH', message: 'seeded' } : null,
    rollbackOf: row['rollbackOf'] === undefined ? null : Number(row['rollbackOf']),
    manifests: null,
    provenance: null,
  };
};

/** The contract every RevisionsRepository implementation must pass (revisions.repository.feature). */
export const revisionsRepositoryContract =
  (factory: RevisionsRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: RevisionsRepository;
    let unitOfWork: UnitOfWork;
    let started: StartResult | undefined;
    let pair: StartResult[] = [];
    let answer: RevisionHead | undefined;
    let recent: RevisionRecord[] = [];
    let page: RevisionPage | undefined;

    const stored = async (number: number): Promise<RevisionRecord> => {
      const row = await repo.findByNumber(number);
      if (!row) throw new Error(`No revision ${String(number)}`);
      return row;
    };
    const startPublish = async (startedBy: string, bucket: string, time: string, stale: string): Promise<void> => {
      started = await repo.start({ startedBy, bucket, startedAt: at(time), staleBefore: at(stale) });
    };

    when(/^the page of (\d+) revisions from (\d+) is read$/, async (limit: string, offset: string) => {
      page = await repo.findPage({ limit: Number(limit), offset: Number(offset) });
    });

    then(/^the page should hold the revisions "(.*)" of (\d+), without files$/, (numbers: string, total: string) => {
      expect(page?.rows.map((row) => row.number)).toEqual(numbers.split(', ').map(Number));
      expect(page?.total).toBe(Number(total));
      for (const row of page?.rows ?? []) expect(row).not.toHaveProperty('files');
    });

    then(/^the page should hold no revision of (\d+)$/, (total: string) => {
      expect(page).toEqual({ rows: [], total: Number(total) });
    });

    when(/^the (\d+) most recent revisions are read$/, async (limit: string) => {
      recent = await repo.findRecent(Number(limit));
    });

    then(/^they should be the revisions "(.*)", each with the two files in order$/, (numbers: string) => {
      expect(recent.map((row) => row.number)).toEqual(numbers.split(', ').map(Number));
      for (const row of recent) expect(JSON.stringify(row.files)).toBe(JSON.stringify(TWO_FILES));
    });

    then('there should be no recent revision', () => {
      expect(recent).toEqual([]);
    });

    given('a revisions repository holding no revision', async () => {
      ({ repo, unitOfWork } = await factory([]));
    });

    given('a revisions repository holding:', async (table: Record<string, string>[]) => {
      ({ repo, unitOfWork } = await factory(table.map(seedRow)));
    });

    // Bound once: auto-binding refuses a step text that two definitions match (used as Given and as When).
    when(/^a publish by "(.*)" to "(.*)" starts at (\S+) with stale before (\S+)$/, startPublish);

    when(
      /^a rollback of revision (\d+) by "(.*)" to "(.*)" starts at (\S+) with stale before (\S+)$/,
      async (target: string, startedBy: string, bucket: string, time: string, stale: string) => {
        started = await repo.start({ startedBy, bucket, startedAt: at(time), staleBefore: at(stale), rollbackOf: Number(target) });
      },
    );

    then(/^it should have started as revision (\d+), a rollback of (\d+)$/, (number: string, target: string) => {
      expect(started?.started).toBe(true);
      if (started?.started) expect(started.revision).toMatchObject({ number: Number(number), rollbackOf: Number(target) });
    });

    then(/^revision (\d+) should be a rollback of (\d+)$/, async (number: string, target: string) => {
      expect((await stored(Number(number))).rollbackOf).toBe(Number(target));
    });

    then(/^revision (\d+) should not be a rollback$/, async (number: string) => {
      expect((await stored(Number(number))).rollbackOf).toBeNull();
    });

    when(/^two publishes start at once at (\S+) with stale before (\S+)$/, async (time: string, stale: string) => {
      pair = await Promise.all(
        ['editor@curiouslearning.org', 'admin@curiouslearning.org'].map((startedBy) =>
          repo.start({ startedBy, bucket: 'memory', startedAt: at(time), staleBefore: at(stale) }),
        ),
      );
    });

    const finish = (number: string, time: string, languages: string, apps: string, code: string, unit: UnitHandle) =>
      repo.finish(
        Number(number),
        {
          finishedAt: at(time),
          files: TWO_FILES,
          summary: { languageCount: Number(languages), appCount: Number(apps) },
          warnings: [{ code: code as 'CDN_PURGE_FAILED', message: 'The CDN cache could not be cleared: boom' }],
          manifests: [{ langCode: 'sw', manifestId: 'm-sw', version: 7 }],
          provenance: PROVENANCE,
        },
        unit,
      );
    when(
      /^revision (\d+) finishes at (\S+) with two files, (\d+) languages, (\d+) apps and a "(.*)" warning$/,
      async (number: string, time: string, languages: string, apps: string, code: string) => {
        answer = await unitOfWork.run((unit) => finish(number, time, languages, apps, code, unit));
      },
    );
    when(/^revision (\d+) finishes at (\S+) in a unit that fails$/, async (number: string, time: string) => {
      const unit = unitOfWork.run(async (handle) => {
        expect(await finish(number, time, '2', '3', 'CDN_PURGE_FAILED', handle)).toMatchObject({ state: 'published' });
        throw new Error('the unit failed');
      });
      await expect(unit).rejects.toThrow('the unit failed');
    });

    then(/^revision (\d+) should record the manifest "(.*)" at version (\d+) for "(.*)"$/, async (number: string, id: string, version: string, lang: string) => {
      expect((await repo.findByNumber(Number(number)))?.manifests).toEqual([{ langCode: lang, manifestId: id, version: Number(version) }]);
    });

    then(/^revision (\d+) should record what "es" was made from$/, async (number: string) => {
      expect((await repo.findByNumber(Number(number)))?.provenance).toEqual(PROVENANCE);
      expect(answer).not.toHaveProperty('provenance');
    });
    then(/^the pack "(.*)" should have been shipped last by (.*)$/, async (id: string, expected: string) => {
      const row = await repo.findShipping(id);
      expect(row === undefined ? 'no revision' : `revision ${String(row.number)}`).toBe(expected);
    });
    then(/^revision (\d+) should (not )?ship the pack "(.*)"$/, async (number: string, not: string | null, id: string) => {
      expect((await repo.findShipping(id, Number(number)))?.number).toBe(not ? undefined : Number(number));
    });

    when(/^revision (\d+) fails at (\S+) with the error "(.*)" and two files$/, async (number: string, time: string, code: string) => {
      answer = await repo.fail(Number(number), {
        finishedAt: at(time),
        error: { code, message: 'Files are missing', details: MISSING_DETAILS },
        files: TWO_FILES,
        summary: { languageCount: 1, appCount: 1 },
      });
    });

    when(/^I change the files and warnings of revision (\d+) as read back$/, async (number: string) => {
      const row = await stored(Number(number));
      row.files?.reverse();
      row.warnings.push({ code: 'CDN_PURGE_FAILED', message: 'changed' });
    });

    then(/^it should have started as revision (\d+)$/, (number: string) => {
      expect(started?.started).toBe(true);
      if (started?.started) expect(started.revision.number).toBe(Number(number));
    });

    then(
      /^it should not have started because revision (\d+) by "(.*)" started at (\S+) is running$/,
      (number: string, by: string, time: string) => {
        expect(started?.started).toBe(false);
        if (started && !started.started) {
          expect(started.running).toMatchObject({ number: Number(number), startedBy: by, startedAt: at(time), state: 'running' });
          expect(started.running).not.toHaveProperty('files');
        }
      },
    );

    then(/^exactly one should have started, as revision (\d+), and the other should name revision (\d+) as running$/, (number: string, other: string) => {
      const winners = pair.flatMap((result) => (result.started ? [result.revision.number] : []));
      const losers = pair.flatMap((result) => (result.started ? [] : [result.running.number]));
      expect(winners).toEqual([Number(number)]);
      expect(losers).toEqual([Number(other)]);
    });

    then(/^the repository should hold the revisions "(.*)"$/, async (numbers: string) => {
      const wanted = numbers.split(', ').map(Number);
      for (const number of wanted) expect(await repo.findByNumber(number)).toBeDefined();
      expect(await repo.findByNumber(Math.max(...wanted) + 1)).toBeUndefined();
    });

    then(
      /^revision (\d+) should be "(.*)" by "(.*)" to "(.*)", started at (\S+) and not finished$/,
      async (number: string, state: string, by: string, bucket: string, time: string) => {
        expect(await stored(Number(number))).toMatchObject({ state, startedBy: by, bucket, startedAt: at(time), finishedAt: null });
      },
    );

    then(/^revision (\d+) should have no files, no summary, no warnings and no error$/, async (number: string) => {
      expect(await stored(Number(number))).toMatchObject({ files: null, summary: null, warnings: [], error: null });
    });

    then(/^revision (\d+) should have no files, no summary, no warnings and no error details$/, async (number: string) => {
      const row = await stored(Number(number));
      expect(row).toMatchObject({ files: null, summary: null, warnings: [] });
      expect(row.error?.details).toBeUndefined();
    });

    then(/^revision (\d+) should be "(.*)" with the error "(.*)", finished at (\S+)$/, async (number: string, state: string, code: string, time: string) => {
      const row = await stored(Number(number));
      expect(row).toMatchObject({ state, finishedAt: at(time) });
      expect(row.error?.code).toBe(code);
    });

    then(/^revision (\d+) should (not )?be held$/, async (number: string, not: string | undefined) => {
      expect(await repo.holds(Number(number))).toBe(not === undefined);
    });

    then(/^the answer should be revision (\d+) "(.*)" without files$/, (number: string, state: string) => {
      expect(answer).toMatchObject({ number: Number(number), state });
      expect(answer).not.toHaveProperty('files');
    });

    then('the answer should be none', () => {
      expect(answer).toBeUndefined();
    });

    then(
      /^revision (\d+) should be "(.*)", finished at (\S+), with (\d+) languages, (\d+) apps and a "(.*)" warning$/,
      async (number: string, state: string, time: string, languages: string, apps: string, code: string) => {
        const row = await stored(Number(number));
        expect(row).toMatchObject({ state, finishedAt: at(time), summary: { languageCount: Number(languages), appCount: Number(apps) }, error: null });
        expect(row.warnings).toEqual([{ code, message: 'The CDN cache could not be cleared: boom' }]);
      },
    );

    and(/^revision (\d+) should have the two files in order, with their key order kept$/, async (number: string) => {
      expect(JSON.stringify((await stored(Number(number))).files)).toBe(JSON.stringify(TWO_FILES));
    });

    and(/^revision (\d+) should have the error details and the two files in order, with their key order kept$/, async (number: string) => {
      const row = await stored(Number(number));
      expect(row.error).toEqual({ code: 'MISSING_FILES', message: 'Files are missing', details: MISSING_DETAILS });
      expect(row.summary).toEqual({ languageCount: 1, appCount: 1 });
      expect(JSON.stringify(row.files)).toBe(JSON.stringify(TWO_FILES));
    });

    then(/^the live revision should be (\d+), without files$/, async (number: string) => {
      const live = await repo.findLive();
      expect(live?.number).toBe(Number(number));
      expect(live).not.toHaveProperty('files');
    });

    then('there should be no live revision', async () => {
      expect(await repo.findLive()).toBeUndefined();
    });

    then(/^the running revision since (\S+) should be (\d+), without files$/, async (time: string, number: string) => {
      const running = await repo.findRunning(at(time));
      expect(running?.number).toBe(Number(number));
      expect(running).not.toHaveProperty('files');
    });

    and(/^there should be no running revision since (\S+)$/, async (time: string) => {
      expect(await repo.findRunning(at(time))).toBeUndefined();
    });
  };
