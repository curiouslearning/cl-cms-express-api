import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { assertContentKey, indexPath } from '@/features/v2-format';
import { generateV2Files } from '@/features/v2-publish';
import type { AuditEntryInput } from '@/features/audit-log';
import { AppError } from '@/shared/http/errors';
import { createMemoryObjectStore, type ObjectStore, type PutOptions } from '@/shared/storage/object-store';
import { asMockUnit, createMockUnitOfWork, type UnitHandle } from '@/shared/data/unit-of-work';
import { featurePath } from '@test/support/test-app';
import { TIMED_OUT_ERROR, type RevisionRecord, type RevisionsRepository } from '../revisions.repository';
import { createMockRevisionsRepository } from '../revisions.repository.mock';
import { createRevisionsService, type RevisionsService } from '../revisions.service';
import type { LoadedLanguage, LoadedSnapshot } from '../revisions.snapshot';
import type { Revision, RevisionPreview, RevisionState } from '../revisions.types';
import { referencedPaths, snapshotLanguage, snapshotOf, visibleApp } from './revisions.test-data';

const at = (time: string): Date => new Date(`2026-11-20T${time}:00.000Z`);
const NOW = at('09:30');
/** The signed-in person of a publish or rollback (Git Issue #63: the audit entry names the user id). */
const by = (email: string) => ({ id: `id-of-${email}`, email });

interface Put {
  key: string;
  contentType: string;
  cacheControl: string | undefined;
}

/** `ftm, crwp:my-family` → visible apps of that language. */
const appsOf = (lang: string, cell: string, title: string | undefined) =>
  cell
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((key, i) => {
      const [engine = 'ftm', book] = key.split(':');
      return visibleApp({ lang, engine, book: book ?? null, ...(i === 0 && title !== undefined ? { title } : {}) });
    });

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let seed: RevisionRecord[];
  let snapshotRows: Record<string, string>[];
  let missing: Set<string>;
  let preloaded: Map<string, string>;
  let failWrite: number | undefined;
  let failExists: boolean;
  let purgeError: string | undefined;
  let loaderError: string | undefined;
  let kept: string[];
  let keepFails: string | undefined;
  let loseAt: 'first-write' | 'index' | 'finish' | undefined;
  let shutdownAt: 'first-write' | 'after-language-files' | undefined;
  /** How recording the outcome fails (Git Issue #71): before the write, after it, or after a take-over. */
  let finishFails: 'before' | 'after-recorded' | 'after-taken-over' | undefined;
  let failFails: boolean;
  let runningSince: Date | undefined;
  /** #122: what onPublished was told, and whether it fails. */
  let reported: { manifests: string; by: string; at: Date }[];
  let reportError: string | undefined;

  let repository: RevisionsRepository;
  let store: ObjectStore;
  let puts: Put[];
  let existsCalls: string[];
  let purges: string[][];
  let loads: { revision: number; publishedAt: string }[];
  let errorLines: { msg: string; fields: Record<string, unknown> | undefined }[];
  let warnLines: { msg: string; fields: Record<string, unknown> | undefined }[];
  let service: RevisionsService | undefined;
  let answer: Revision | undefined;
  let preview: RevisionPreview | undefined;
  let refusal: unknown;
  let audited: AuditEntryInput[];
  let records: boolean;
  let recordFails: { langCode: string; message: string } | undefined;
  let asked: string[];

  const reset = (): void => {
    seed = [];
    snapshotRows = [];
    missing = new Set();
    preloaded = new Map();
    failWrite = undefined;
    failExists = false;
    purgeError = undefined;
    loaderError = undefined;
    loseAt = undefined;
    kept = [];
    keepFails = undefined;
    shutdownAt = undefined;
    finishFails = undefined;
    failFails = false;
    runningSince = undefined;
    reported = [];
    reportError = undefined;
    records = false;
    recordFails = undefined;
    asked = [];
    service = undefined;
  };
  reset();

  const snapshot = (revision: number, publishedAt: string): LoadedSnapshot =>
    snapshotOf(
      snapshotRows.map((row) => {
        const code = row['code'] ?? '';
        const nativeName = row['nativeName'];
        const enginePack = row['enginePack'];
        const apps = appsOf(code, row['apps'] ?? '', row['title']).map((app) =>
          enginePack === undefined ? app : { ...app, packs: app.packs.map((pack) => (pack.kind === 'engine' ? { ...pack, id: enginePack } : pack)) },
        );
        const entry: LoadedLanguage = snapshotLanguage(code, apps, {
          status: (row['status'] ?? 'active') as 'active' | 'draft' | 'retired',
          ...(nativeName === undefined ? {} : { nativeName: nativeName === '(empty)' ? '' : nativeName }),
        });
        // #58: what every app but the "unknown" one uses; "(none)" = the asset set could not be worked out.
        const unknown = row['unknown'];
        const uses = row['uses'];
        if (uses !== undefined && uses !== '(none)') {
          const keys = uses === '' ? [] : uses.split(', ');
          entry.uses = apps.filter((app) => app.engineSlug !== unknown).map((app) => ({ appId: app.appId, keys }));
        }
        // #122: "m-en 3 qa" = the language manifest the list was built from.
        const [id, version, state] = (row['manifest'] ?? '').split(' ');
        if (id === undefined || id === '' || version === undefined) return entry;
        return { ...entry, apps: { ...entry.apps, manifest: { id, version: Number(version), state: (state ?? 'production') as 'development' | 'qa' | 'production' } } };
      }),
      revision,
      publishedAt,
    );

  const build = async (): Promise<RevisionsService> => {
    const base = createMockRevisionsRepository(seed);
    let fenceChecks = 0;
    repository = {
      ...base,
      holds: async (number) => {
        fenceChecks += 1;
        if (loseAt === 'first-write' && fenceChecks >= 1) return false;
        if (loseAt === 'index' && fenceChecks >= 2) return false;
        return base.holds(number);
      },
      finish: async (number, outcome, unit) => {
        if (finishFails === 'after-taken-over') await base.fail(number, { finishedAt: outcome.finishedAt, error: TIMED_OUT_ERROR, files: null, summary: null });
        if (finishFails !== undefined && finishFails !== 'after-recorded') throw new Error('connection to the database was lost');
        if (loseAt === 'finish') return undefined;
        return base.finish(number, outcome, unit);
      },
      fail: async (number, outcome) => {
        if (failFails) throw new Error('connection to the database was lost again');
        return base.fail(number, outcome);
      },
    };
    if (runningSince) {
      await repository.start({ startedBy: 'admin@curiouslearning.org', bucket: 'memory', startedAt: runningSince, staleBefore: at('00:00') });
    }
    const memory = createMemoryObjectStore({}, { assertKey: assertContentKey });
    for (const [key, text] of preloaded) await memory.putBytes(key, new TextEncoder().encode(text), 'application/json');
    const referenced = snapshot(1, NOW.toISOString()).languages.flatMap((entry) => entry.apps.apps.flatMap(referencedPaths));
    for (const key of referenced) if (!missing.has(key)) await memory.putBytes(key, new TextEncoder().encode('{}'), 'application/json');
    puts = [];
    existsCalls = [];
    let writes = 0;
    const controller = new AbortController();
    if (shutdownAt === 'first-write') controller.abort();
    store = {
      ...memory,
      exists: async (key) => {
        existsCalls.push(key);
        if (failExists) throw new Error('storage unavailable');
        return memory.exists(key);
      },
      putBytes: async (key, bytes, contentType, options?: PutOptions) => {
        writes += 1;
        if (writes === failWrite) throw new Error('storage unavailable');
        puts.push({ key, contentType, cacheControl: options?.cacheControl });
        const result = await memory.putBytes(key, bytes, contentType, options);
        if (shutdownAt === 'after-language-files' && key.startsWith('static/v2/languages/')) controller.abort();
        return result;
      },
    };
    purges = [];
    loads = [];
    audited = [];
    errorLines = [];
    warnLines = [];
    service = createRevisionsService({
      repository,
      contentObjects: store,
      bucket: 'memory',
      purger: {
        purge: (paths) => {
          purges.push([...paths]);
          return purgeError === undefined ? Promise.resolve() : Promise.reject(new Error(purgeError));
        },
      },
      packVersion: () => Promise.resolve(null),
      languages: {
        findAll: () =>
          Promise.resolve(
            snapshotRows.map((row) => ({ code: row['code'] ?? '', status: (row['status'] ?? 'active') as 'active' | 'draft' | 'retired' })),
          ),
      },
      // "after the record was written": the unit committed, and its answer was lost.
      unitOfWork: {
        run: async (work) => {
          const result = await createMockUnitOfWork().run(work);
          if (finishFails === 'after-recorded') throw new Error('connection to the database was lost');
          return result;
        },
      },
      loadSnapshot: (meta) => {
        loads.push(meta);
        if (loaderError !== undefined) return Promise.reject(new Error(loaderError));
        return Promise.resolve(snapshot(meta.revision, meta.publishedAt));
      },
      now: () => new Date(NOW),
      onPublished: async ({ manifests, by, at: when }) => {
        await Promise.resolve();
        if (reportError !== undefined) throw new Error(reportError);
        reported.push({ manifests: manifests.map((ref) => `${ref.langCode} ${ref.manifestId} v${String(ref.version)}`).join(', '), by, at: when });
      },
      ...(records
        ? {
            recordProvenance: (langCode: string, keys: readonly string[], by: string) => {
              asked.push(`${by} ${langCode}:${keys.map((key) => ` ${key}`).join('')}`);
              if (recordFails?.langCode === langCode) return Promise.reject(new Error(recordFails.message));
              return Promise.resolve({
                keepSnapshot:
                  keys.length === 0
                    ? null
                    : (unit: UnitHandle) => {
                        if (keepFails === langCode) return Promise.reject(new Error('database down'));
                        kept.push(`snap-${langCode}`);
                        asMockUnit(unit).undo.push(() => kept.pop());
                        return Promise.resolve(`snap-${langCode}`);
                      },
                assets: keys.map((key) => ({ key, review: { state: 'notReviewed' as const, changedSince: false }, recordings: [] })),
              });
            },
          }
        : {}),
      shutdownSignal: controller.signal,
      audit: {
        record: (entry) => {
          audited.push(entry);
          return Promise.resolve();
        },
      },
      logger: {
        error: (msg, fields) => errorLines.push({ msg, fields }),
        warn: (msg, fields) => warnLines.push({ msg, fields }),
      },
    });
    return service;
  };

  const stored = async (number: number): Promise<RevisionRecord> => {
    const row = await repository.findByNumber(number);
    if (!row) throw new Error(`No revision ${String(number)}`);
    return row;
  };
  const bucketJson = async (key: string): Promise<Record<string, unknown>> => {
    const object = await store.get(key);
    if (!object) throw new Error(`The bucket has no ${key}`);
    return JSON.parse(new TextDecoder().decode(object.bytes)) as Record<string, unknown>;
  };
  const appError = (): AppError => {
    if (!(refusal instanceof AppError)) throw new Error(`Expected an AppError, got ${String(refusal)}`);
    return refusal;
  };

  // Arrange -------------------------------------------------------------------------------------------------------

  given('no revision exists', () => {
    reset();
  });

  given('revisions exist:', (table: Record<string, string>[]) => {
    reset();
    seed = table.map((row) => {
      const state = (row['state'] ?? 'published') as RevisionState;
      const startedAt = at(row['startedAt'] ?? '09:00');
      return {
        number: Number(row['number']),
        state,
        startedBy: row['startedBy'] ?? 'editor@curiouslearning.org',
        bucket: 'memory',
        startedAt,
        finishedAt: state === 'running' ? null : startedAt,
        files: null,
        summary: state === 'published' ? { languageCount: 1, appCount: 1 } : null,
        warnings: [],
        error: state === 'failed' ? { code: 'NOTHING_TO_PUBLISH', message: 'seeded' } : null,
        rollbackOf: null,
        manifests: null,
        provenance: null,
      };
    });
  });

  given(/^a publish by "admin@curiouslearning.org" has been running since (\S+)$/, (time: string) => {
    runningSince = at(time);
  });

  /** A published revision whose stored files are what the generator makes of those active languages, each with "ftm". */
  const seedPublished = (number: string, codes: string): void => {
    const startedAt = at('09:00');
    const published = snapshotOf(
      codes.split(', ').map((code) => snapshotLanguage(code, appsOf(code, 'ftm', undefined))),
      Number(number),
      startedAt.toISOString(),
    );
    const generated = generateV2Files(published);
    const files = [...generated.entries()].map(([path, text]) => ({ path, json: JSON.parse(text) as unknown }));
    seed.push({
      number: Number(number),
      state: 'published',
      startedBy: 'editor@curiouslearning.org',
      bucket: 'memory',
      startedAt,
      finishedAt: startedAt,
      files: [...files.filter((file) => file.path !== indexPath()), ...files.filter((file) => file.path === indexPath())],
      summary: { languageCount: published.languages.length, appCount: published.languages.length },
      warnings: [],
      error: null,
      rollbackOf: null,
      manifests: null,
      provenance: null,
    });
    // Its packs and icons are in the bucket, whatever the CMS has now.
    for (const key of published.languages.flatMap((entry) => entry.apps.apps.flatMap(referencedPaths))) preloaded.set(key, '{}');
  };
  given(/^revision (\d+) published the languages "([^"]*)"$/, seedPublished);


  /** #121 T020: a rollback that stored its target's files (restamping changes only `revision`, which no diff reads). */
  given(/^revision (\d+) is a rollback of revision (\d+)$/, (number: string, target: string) => {
    const from = seed.find((row) => row.number === Number(target));
    if (!from) throw new Error(`No revision ${target}`);
    seed.push({ ...structuredClone(from), number: Number(number), rollbackOf: Number(target) });
  });

  /** #121 T020: many languages, `l001` to `lNNN`, each with "ftm". */
  given(/^revision (\d+) published (\d+) languages$/, (number: string, count: string) => {
    const codes = Array.from({ length: Number(count) }, (_, i) => `l${String(i + 1).padStart(3, '0')}`);
    const published = snapshotOf(codes.map((code) => snapshotLanguage(code, appsOf(code, 'ftm', undefined))), Number(number), at('09:00').toISOString());
    const files = [...generateV2Files(published).entries()].map(([path, text]) => ({ path, json: JSON.parse(text) as unknown }));
    seed.push({
      number: Number(number),
      state: 'published',
      startedBy: 'editor@curiouslearning.org',
      bucket: 'memory',
      startedAt: at('09:00'),
      finishedAt: at('09:00'),
      files: [...files.filter((file) => file.path !== indexPath()), ...files.filter((file) => file.path === indexPath())],
      summary: { languageCount: codes.length, appCount: codes.length },
      warnings: [],
      error: null,
      rollbackOf: null,
      manifests: null,
      provenance: null,
    });
    snapshotRows = codes.map((code) => ({ code, status: 'active', apps: 'ftm' }));
  });

  given(/^those (\d+) languages now pin the engine pack "(.*)"$/, (count: string, id: string) => {
    expect(snapshotRows).toHaveLength(Number(count));
    snapshotRows = snapshotRows.map((row) => ({ ...row, enginePack: id }));
  });

  /** Damages a seeded revision's stored files (spec 036 T010). */
  given(/^revision (\d+)'s stored files (also hold "(.*)"|hold "(.*)" for the language "(.*)"|have no index|have two indexes)$/, (number: string, damage: string) => {
    const row = seed.find((candidate) => candidate.number === Number(number));
    if (!row?.files) throw new Error(`No stored files for revision ${number}`);
    const [first] = row.files;
    if (!first) throw new Error(`Revision ${number} stored no file`);
    const index = row.files.find((file) => file.path === indexPath());
    const extra = /^also hold "(.*)"$/.exec(damage);
    const relabel = /^hold "(.*)" for the language "(.*)"$/.exec(damage);
    if (extra?.[1] !== undefined) row.files.splice(0, 0, { path: extra[1], json: structuredClone(first.json) });
    else if (relabel?.[1] !== undefined) {
      const file = row.files.find((candidate) => candidate.path === relabel[1]);
      if (!file) throw new Error(`Revision ${number} has no ${relabel[1]}`);
      file.json = { ...(file.json as Record<string, unknown>), langCode: relabel[2] };
    } else if (damage === 'have no index') row.files = row.files.filter((file) => file.path !== indexPath());
    else if (index) row.files.push(structuredClone(index));
  });

  given('the CMS has the languages:', (table: Record<string, string>[]) => {
    snapshotRows = table;
  });

  given(/^the content bucket lacks "(.*)"$/, (key: string) => {
    missing.add(key);
  });

  given(/^the content bucket already holds "(.*)" as (.*)$/, (key: string, text: string) => {
    preloaded.set(key, text);
  });

  given(/^the content bucket fails its (\d+)(?:st|nd|rd|th) write$/, (n: string) => {
    failWrite = Number(n);
  });

  given('the content bucket cannot be reached for the existence check', () => {
    failExists = true;
  });

  given(/^the CDN purger fails with "(.*)"$/, (message: string) => {
    purgeError = message;
  });

  given('the library records what is used', () => {
    records = true;
  });
  given(/^the library records what is used, but fails for "(.*)" with "(.*)"$/, (langCode: string, message: string) => {
    records = true;
    recordFails = { langCode, message };
  });
  given(/^revision (\d+) published the languages "([^"]*)", made from the snapshot "(.*)"$/, (number: string, code: string, snapshotId: string) => {
    seedPublished(number, code);
    const row = seed.find((one) => one.number === Number(number));
    if (row) row.provenance = [{ langCode: code, snapshotId, apps: [{ appId: `ftm::${code}`, keys: [] }], assets: [] }];
  });
  then(/^the library should have been asked for "(.*)" and "(.*)" by "(.*)"$/, (first: string, second: string, by: string) => {
    expect(asked).toEqual([`${by} ${first}`, `${by} ${second}`]);
  });
  given(/^the library cannot keep the snapshot of "(.*)"$/, (langCode: string) => {
    keepFails = langCode;
  });
  then(/^the library should have kept the snapshot "(.*)"$/, (id: string) => {
    expect(kept).toEqual([id]);
  });
  then('the library should have kept no snapshot', () => {
    expect(kept).toEqual([]);
  });
  then('the library should not have been asked', () => {
    expect(asked).toEqual([]);
  });
  then(/^revision (\d+) should hold the provenance:$/, async (number: string, rows: Record<string, string>[]) => {
    expect(
      (await stored(Number(number))).provenance?.map((one) => ({
        langCode: one.langCode,
        snapshotId: one.snapshotId ?? '',
        apps: one.apps.map((app) => app.appId).join(' '),
        assets: one.assets.map((asset) => asset.key).join(' '),
      })),
    ).toEqual(rows);
  });
  then(/^revision (\d+) should hold no provenance$/, async (number: string) => {
    expect((await stored(Number(number))).provenance).toBeNull();
  });
  then('the answer should have no warning and no provenance', () => {
    expect(refusal).toBeUndefined();
    expect(answer?.warnings).toEqual([]);
    expect(answer).not.toHaveProperty('provenance');
  });
  then('the answer should warn that provenance is missing for:', (rows: Record<string, string>[]) => {
    expect(answer?.warnings).toEqual(rows.map((row) => ({ code: 'PROVENANCE_NOT_RECORDED', ...row })));
  });

  given(/^the snapshot loader fails with "(.*)"$/, (message: string) => {
    loaderError = message;
  });

  given(/^the publish is taken over (before the first write|before index.json|after index.json is written)$/, (when: string) => {
    loseAt = when === 'before the first write' ? 'first-write' : when === 'before index.json' ? 'index' : 'finish';
  });

  given('the server is shutting down', () => {
    shutdownAt = 'first-write';
  });

  given('the server starts shutting down once the language files are written', () => {
    shutdownAt = 'after-language-files';
  });

  given('recording the outcome fails with a database error', () => {
    finishFails = 'before';
  });

  given('recording the outcome fails with a database error after the record was written', () => {
    finishFails = 'after-recorded';
  });

  given('recording the outcome fails with a database error after another publish took the revision over', () => {
    finishFails = 'after-taken-over';
  });

  given('recording a failure fails with a database error too', () => {
    failFails = true;
  });

  // Act -----------------------------------------------------------------------------------------------------------

  when('the preview is asked for', async () => {
    const built = await build();
    preview = undefined;
    refusal = undefined;
    try {
      preview = await built.preview();
    } catch (error: unknown) {
      refusal = error;
    }
  });

  then('the preview should have no rollback warning', () => {
    expect(refusal).toBeUndefined();
    expect(preview).toBeDefined();
    expect(preview).not.toHaveProperty('rollbackWarning');
  });

  then(/^the rollback warning should list (\d+) apps of (\d+), the first for "(.*)"$/, (listed: string, total: string, first: string) => {
    expect(refusal).toBeUndefined();
    expect(preview?.rollbackWarning?.apps).toHaveLength(Number(listed));
    expect(preview?.rollbackWarning?.appsTotal).toBe(Number(total));
    expect(preview?.rollbackWarning?.apps[0]?.langCode).toBe(first);
  });

    then('the preview should match:', (json: string) => {
    expect(refusal).toBeUndefined();
    expect(preview).toMatchObject(JSON.parse(json) as object);
  });

  then(/^the preview should be refused with (\d+) "(.*)", naming no revision and recording none$/, async (status: string, code: string) => {
    expect(appError()).toMatchObject({ status: Number(status), code });
    expect(appError().details).not.toHaveProperty('revision');
    expect((await repository.findPage({ limit: 50, offset: 0 })).total).toBe(seed.length);
    expect(puts).toEqual([]);
  });

  given(/^reporting the published manifests fails with "(.*)"$/, (message: string) => {
    reportError = message;
  });

  then(/^the published manifests should have been reported as "(.*)" by "(.*)" at (\d\d:\d\d)$/, (manifests: string, by: string, time: string) => {
    expect(reported).toEqual([{ manifests, by, at: at(time) }]);
  });

  then('nothing should have been reported as published', () => {
    expect(reported).toEqual([]);
  });

  then(/^the logger should have the error "(.*)" with "(.*)"$/, (msg: string, error: string) => {
    expect(errorLines).toContainEqual({ msg, fields: expect.objectContaining({ error }) as unknown });
  });

  when(/^"(.*)" rolls back to revision (\d+)$/, async (email: string, number: string) => {
    const built = await build();
    answer = undefined;
    refusal = undefined;
    try {
      answer = await built.rollback(Number(number), by(email));
    } catch (error: unknown) {
      refusal = error;
    }
  });

  then(
    /^the rollback should answer revision (\d+), a rollback of (\d+), with the warnings:$/,
    (number: string, target: string, table: Record<string, string>[]) => {
      expect(refusal).toBeUndefined();
      expect(answer).toMatchObject({ number: Number(number), state: 'published', rollbackOf: Number(target) });
      expect(answer?.warnings).toEqual(
        table.map((row) => ({ code: 'RESTORED_INACTIVE_LANGUAGE', langCode: row['langCode'], message: row['message'] })),
      );
    },
  );

  then(/^the rollback should answer revision (\d+), a rollback of (\d+), without warnings$/, (number: string, target: string) => {
    expect(refusal).toBeUndefined();
    expect(answer).toMatchObject({ number: Number(number), state: 'published', rollbackOf: Number(target), warnings: [] });
  });

  then(/^the bucket file "(.*)" should be revision (\d+)'s stored file with revision (\d+)$/, async (key: string, from: string, number: string) => {
    const stored = seed.find((row) => row.number === Number(from))?.files?.find((file) => file.path === key)?.json as Record<string, unknown>;
    const expected = { ...stored, revision: Number(number), ...(key === indexPath() ? { publishedAt: NOW.toISOString() } : {}) };
    const object = await store.get(key);
    // Compared as text: same keys, same values, same key order.
    expect(object && new TextDecoder().decode(object.bytes)).toBe(JSON.stringify(expected));
  });

  when(/^"(.*)" publishes$/, async (email: string) => {
    const built = await build();
    answer = undefined;
    refusal = undefined;
    try {
      answer = await built.publish(by(email));
    } catch (error: unknown) {
      refusal = error;
    }
  });

  /** The same service and repository as the publish before, with the database working again (Git Issue #71). */
  when(/^"(.*)" publishes again, the database working again$/, async (email: string) => {
    if (!service) throw new Error('No publish has run yet');
    finishFails = undefined;
    failFails = false;
    answer = undefined;
    refusal = undefined;
    try {
      answer = await service.publish(by(email));
    } catch (error: unknown) {
      refusal = error;
    }
  });

  /** The same service and repository as the rollback before, with the database working again (Git Issue #71). */
  when(/^"(.*)" rolls back to revision (\d+) again, the database working again$/, async (email: string, number: string) => {
    if (!service) throw new Error('No rollback has run yet');
    finishFails = undefined;
    failFails = false;
    answer = undefined;
    refusal = undefined;
    try {
      answer = await service.rollback(Number(number), by(email));
    } catch (error: unknown) {
      refusal = error;
    }
  });

  // Assert --------------------------------------------------------------------------------------------------------

  then(/^the one audit entry should be a "(.*)" that failed with "(.*)", without "(.*)"$/, (kind: string, code: string, text: string) => {
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({ kind, outcome: 'failed', reason: { code } });
    expect(JSON.stringify(audited)).not.toContain(text);
  });

  then(/^the one audit entry should be a "(.*)" that failed with "([A-Z_]+)"$/, (kind: string, code: string) => {
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({ kind, outcome: 'failed', reason: { code } });
  });

  then(/^the one audit entry should be a "(.*)" that succeeded with revision (\d+)$/, (kind: string, number: string) => {
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({ kind, outcome: 'succeeded', revision: Number(number), reason: null });
  });

  then(/^the publish should answer revision (\d+) "published" with (\d+) languages? and (\d+) apps?$/, (number: string, languages: string, apps: string) => {
    expect(refusal).toBeUndefined();
    expect(answer).toEqual({
      number: Number(number),
      state: 'published',
      startedBy: 'editor@curiouslearning.org',
      startedAt: NOW.toISOString(),
      finishedAt: NOW.toISOString(),
      summary: { languageCount: Number(languages), appCount: Number(apps) },
      warnings: answer?.warnings ?? [],
      rollbackOf: null,
    });
  });

  then(/^the publish should be refused with (\d+) "(.*)"$/, (status: string, code: string) => {
    expect(appError()).toMatchObject({ status: Number(status), code });
  });

  and(/^the error message should be "(.*)"$/, (message: string) => {
    expect(appError().message).toBe(message);
  });

  and(/^the error message should mention "(.*)"$/, (text: string) => {
    expect(appError().message).toContain(text);
  });

  and(/^the error message should not mention "(.*)"$/, (text: string) => {
    expect(appError().message).not.toContain(text);
  });

  and('the error details should be:', (json: string) => {
    expect(appError().details).toEqual(JSON.parse(json));
  });

  and(/^the error details should match the file "(.*)", the field "(.*)" and (?:the language "(.*)"|no language)$/, (file: string, field: string, lang: string | undefined) => {
    const details = appError().details as { revision: number; file: string; issues: { field: string; message: string; langCode?: string }[] };
    expect(details).toMatchObject({ revision: 1, file });
    const issue = details.issues.find((candidate) => candidate.field === field);
    expect(issue?.message).toEqual(expect.any(String));
    if (lang === undefined) expect(issue).not.toHaveProperty('langCode');
    else expect(issue?.langCode).toBe(lang);
  });

  and(/^the error details should name revision (\d+), the file "(.*)" and the field "(.*)"$/, (number: string, file: string, field: string) => {
    const details = appError().details as { revision: number; file: string; issues: { field: string; message: string }[] };
    expect(details).toMatchObject({ revision: Number(number), file });
    expect(details.issues.find((issue) => issue.field === field)?.message).toEqual(expect.any(String));
  });

  then(/^the publish should fail with the unexpected error "(.*)"$/, (message: string) => {
    expect(refusal).toBeInstanceOf(Error);
    expect(refusal).not.toBeInstanceOf(AppError);
    expect((refusal as Error).message).toBe(message);
  });

  and('the content bucket should have been written in order:', (table: { path: string }[]) => {
    expect(puts.map((put) => put.key)).toEqual(table.map((row) => row.path));
  });

  and('every write should be JSON with a 60-second public cache', () => {
    for (const put of puts) expect(put).toMatchObject({ contentType: 'application/json', cacheControl: 'public, max-age=60' });
  });

  and('nothing should have been written', () => {
    expect(puts).toEqual([]);
  });

  and(/^the bucket file "(.*)" should have revision (\d+)$/, async (key: string, revision: string) => {
    expect((await bucketJson(key))['revision']).toBe(Number(revision));
  });

  and(/^the bucket index should list "(.*)" and be published at the start time$/, async (codes: string) => {
    const index = await bucketJson('static/v2/index.json');
    expect((index['languages'] as { code: string }[]).map((entry) => entry.code)).toEqual(codes.split(', '));
    expect(index['publishedAt']).toBe(NOW.toISOString());
  });

  and(/^the bucket file "(.*)" should still be (.*)$/, async (key: string, text: string) => {
    const object = await store.get(key);
    expect(object && new TextDecoder().decode(object.bytes)).toBe(text);
  });

  and('the purger should have been asked once to clear:', (table: { path: string }[]) => {
    expect(purges).toEqual([table.map((row) => row.path)]);
  });

  and('the purger should not have been asked', () => {
    expect(purges).toEqual([]);
  });

  and(/^the snapshot should have been loaded for revision (\d+) at the start time$/, (revision: string) => {
    expect(loads).toEqual([{ revision: Number(revision), publishedAt: NOW.toISOString() }]);
  });

  and(/^the answer and revision (\d+) should carry the warning "(.*)"$/, async (number: string, message: string) => {
    const warning = { code: 'CDN_PURGE_FAILED', message };
    expect(answer?.warnings).toEqual([warning]);
    expect((await stored(Number(number))).warnings).toEqual([warning]);
  });

  and(/^revision (\d+) should be "(.*)"$/, async (number: string, state: string) => {
    expect((await stored(Number(number))).state).toBe(state);
  });

  and(/^revision (\d+) should have the error "(.*)"$/, async (number: string, code: string) => {
    expect((await stored(Number(number))).error?.code).toBe(code);
  });

  and(/^revision (\d+) should have recorded the same error details$/, async (number: string) => {
    expect((await stored(Number(number))).error).toEqual({ code: appError().code, message: appError().message, details: appError().details });
  });

  and(/^revision (\d+) should hold the files "(.*)" with (\d+) languages? and (\d+) apps?$/, async (number: string, paths: string, languages: string, apps: string) => {
    const row = await stored(Number(number));
    expect(row.files?.map((file) => file.path)).toEqual(paths.split(', '));
    expect(row.summary).toEqual({ languageCount: Number(languages), appCount: Number(apps) });
  });

  and(/^revision (\d+) should hold no files$/, async (number: string) => {
    expect((await stored(Number(number))).files).toBeNull();
  });

  and(/^revision (\d+) should hold the written files as their JSON, by "memory", with no warnings and no error$/, async (number: string) => {
    const row = await stored(Number(number));
    const written = await Promise.all(puts.map(async (put) => ({ path: put.key, json: await bucketJson(put.key) })));
    expect(row.files).toEqual(written);
    expect(row).toMatchObject({ bucket: 'memory', warnings: [], error: null, finishedAt: NOW });
  });

  and(/^there should be no revision (\d+)$/, async (number: string) => {
    expect(await repository.findByNumber(Number(number))).toBeUndefined();
  });

  and('each referenced path should have been checked once', () => {
    expect(existsCalls.length).toBe(new Set(existsCalls).size);
    expect(existsCalls.length).toBeGreaterThan(0);
  });

  and(/^the logger should have one warning for revision (\d+) with the error "(.*)"$/, (number: string, error: string) => {
    expect(warnLines).toEqual([{ msg: 'the CDN cache could not be cleared', fields: { revision: Number(number), error } }]);
  });

  and(/^the logger should have one warning with the key "(.*)" and the error "(.*)"$/, (key: string, message: string) => {
    expect(warnLines).toHaveLength(1);
    expect(warnLines[0]?.fields).toMatchObject({ key, error: message });
  });

  and(/^revision (\d+) should have recorded the answered details and the cause "(.*)"$/, async (number: string, cause: string) => {
    const answered = appError().details as Record<string, unknown>;
    expect(answered).not.toHaveProperty('cause');
    expect((await stored(Number(number))).error).toEqual({ code: appError().code, message: appError().message, details: { ...answered, cause } });
  });

  and(/^the logger should have (\d+) error lines? naming revision (\d+)$/, (count: string, number: string) => {
    expect(errorLines).toHaveLength(Number(count));
    for (const line of errorLines) expect(line.fields?.['revision']).toBe(Number(number));
  });

  /** After a publish, the status of the same service; else of a fresh one over the arranged revisions. */
  then('the status should be:', async (json: string) => {
    const current = service ?? (await build());
    expect(await current.status()).toEqual(JSON.parse(json));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'revisions.service.feature'))], [steps]);
