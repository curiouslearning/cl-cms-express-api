import { createV2Validator, indexPath, packManifestPath, type V2Index, type V2LanguageFile, type V2Validator } from '@/features/v2-format';
import { generateV2Files, V2GenerateError, type V2Snapshot, type V2SnapshotLanguage } from '@/features/v2-publish';
import type { CdnPurger } from '@/shared/cdn/cdn-purger';
import { AppError, CodedConflictError, NotFoundError, UnprocessableEntityError } from '@/shared/http/errors';
import { errorFields, type Logger } from '@/shared/http/logging';
import type { ObjectStore } from '@/shared/storage/object-store';
import {
  ContentCheckError,
  hasStorageCause,
  PublishInterruptedError,
  PublishTakenOverError,
  PublishWriteFailedError,
  StorageUnavailableError,
} from './revisions.errors';
import type { RevisionHead, RevisionsRepository } from './revisions.repository';
import { diffRevisionFiles } from './revisions.diff';
import type { V2SnapshotLoader } from './revisions.snapshot';
import type {
  InvalidFileIssue,
  LiveRevision,
  MissingFile,
  Revision,
  RevisionDetail,
  RevisionError,
  RevisionList,
  RevisionListItem,
  RevisionPreview,
  LanguageChange,
  PackSide,
  PreviewProblem,
  RevisionFile,
  RevisionSummary,
  RevisionWarning,
} from './revisions.types';

/** A running revision older than this is failed by the next publish and no longer reported as running (AC9). */
export const STALE_AFTER_MS = 600_000;
/** Every v2 file is written with these (AC4). */
export const JSON_CONTENT_TYPE = 'application/json';
export const JSON_CACHE_CONTROL = 'public, max-age=60';
/** How many existence checks run at once. */
const CHECKS_AT_ONCE = 8;

export interface RevisionsServiceDeps {
  repository: RevisionsRepository;
  /** The server-configured content bucket (spec 027, AC12). */
  contentObjects: Pick<ObjectStore, 'exists' | 'putBytes'>;
  /** Recorded on each revision: the GCS bucket name, `local` or `memory` (research R12). */
  bucket: string;
  purger: CdnPurger;
  loadSnapshot: V2SnapshotLoader;
  now: () => Date;
  shutdownSignal?: AbortSignal | undefined;
  logger: Pick<Logger, 'error' | 'warn'>;
  /** Compiled once per service when not given. */
  validator?: V2Validator;
  /** The version of a pack (content item) id, or null when the CMS no longer has it (spec 036 I7). */
  packVersion: (id: string) => Promise<number | null>;
}

/** A generated file: its parsed JSON for the revision, its bytes (encoded once) for the write. */
export interface GeneratedFile extends RevisionFile {
  bytes: Uint8Array;
}

export interface RevisionsService {
  /** Publishes the current CMS data (spec 032); answers the published revision or throws an `AppError`. */
  publish: (startedBy: string) => Promise<Revision>;
  /** The live revision and the running publish, if any. */
  status: () => Promise<LiveRevision>;
  /** One page of the history, highest number first (spec 036). */
  list: (page: { limit: number; offset: number }) => Promise<RevisionList>;
  /** What a publish now would change (spec 036); writes and records nothing. */
  preview: () => Promise<RevisionPreview>;
  /** One revision with its file paths, and their stored JSON when `includeJson`; 404 when there is none. */
  get: (number: number, includeJson: boolean) => Promise<RevisionDetail>;
}

/** What a revision's attempt records when it fails: whatever was produced before the failure. */
interface Recorded {
  files: RevisionFile[] | null;
  summary: RevisionSummary | null;
}

/** The files one revision writes, in write order (language files, then the index), with its summary and warnings. */
interface Produced {
  files: GeneratedFile[];
  summary: RevisionSummary;
  warnings: RevisionWarning[];
}

/**
 * Makes the files of revision `number` (spec 036 R1): publish generates them from the CMS, rollback restamps a stored
 * revision's. It fills `record` with what it has before refusing, so the failed revision keeps it.
 */
type Producer = (number: number, startedAt: Date, record: Recorded) => Promise<Produced>;

const iso = (date: Date): string => date.toISOString();
const LANGUAGE_FILE = /^static\/v2\/languages\/(.+)\.json$/;
const PACK_KINDS = { engine: 'engine-pack', core: 'core-pack', lang: 'lang-pack' } as const;

const toRevision = (head: RevisionHead): Revision => ({
  number: head.number,
  state: head.state,
  startedBy: head.startedBy,
  startedAt: iso(head.startedAt),
  finishedAt: head.finishedAt ? iso(head.finishedAt) : null,
  summary: head.summary,
  warnings: head.warnings,
  rollbackOf: head.rollbackOf,
});

const toListItem = (head: RevisionHead): RevisionListItem => ({
  ...toRevision(head),
  // The stored details may hold a storage error's text (constitution IV): only the code and the message are answered.
  error: head.error ? { code: head.error.code, message: head.error.message } : null,
});

const releasesAt = (head: RevisionHead): string => iso(new Date(head.startedAt.getTime() + STALE_AFTER_MS));

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The details a failed revision records: what the caller got, plus the storage error's message when there is one. */
const recordedDetails = (error: AppError): { details?: unknown } => {
  if (!hasStorageCause(error)) return error.details === undefined ? {} : { details: error.details };
  return { details: { ...(error.details as Record<string, unknown>), cause: error.storageError } };
};

/** The order of a missing-file list: language, app id, path. */
const byLanguageAppPath = (a: MissingFile, b: MissingFile): number =>
  a.langCode.localeCompare(b.langCode) || a.appId.localeCompare(b.appId) || a.path.localeCompare(b.path);

export function createRevisionsService(deps: RevisionsServiceDeps): RevisionsService {
  const { repository, contentObjects, bucket, purger, loadSnapshot, now, shutdownSignal, logger, packVersion } = deps;
  const validator = deps.validator ?? createV2Validator();
  const encoder = new TextEncoder();

  // CLT-130 PIN P1: a language file's `assets` stay out of this check. They hold no bucket paths, and the asset check
  // informs only (CLT-129 D18), so a missing library file never stops a publish.
  const checkReferences = async (languageFiles: readonly RevisionFile[]): Promise<MissingFile[]> => {
    const candidates: MissingFile[] = [];
    for (const file of languageFiles) {
      const { langCode, apps } = file.json as V2LanguageFile;
      for (const app of apps) {
        const langPack = app.packs.find((pack) => pack.kind === 'lang');
        for (const pack of app.packs) {
          candidates.push({ path: packManifestPath(pack.id), kind: PACK_KINDS[pack.kind], langCode, appId: app.id, engine: app.engine, packId: pack.id });
        }
        candidates.push({ path: app.icon.path, kind: 'icon', langCode, appId: app.id, engine: app.engine, packId: langPack?.id ?? '' });
      }
    }
    const paths = [...new Set(candidates.map((candidate) => candidate.path))];
    const present = new Set<string>();
    for (let start = 0; start < paths.length; start += CHECKS_AT_ONCE) {
      const batch = paths.slice(start, start + CHECKS_AT_ONCE);
      const answers = await Promise.all(
        batch.map((path) =>
          contentObjects.exists(path).catch((error: unknown) => {
            throw new ContentCheckError(path, messageOf(error));
          }),
        ),
      );
      batch.forEach((path, i) => {
        if (answers[i] === true) present.add(path);
      });
    }
    return candidates.filter((candidate) => !present.has(candidate.path)).sort(byLanguageAppPath);
  };

  /** The write fence (FR-017): still holding the revision, and the server not shutting down. */
  const fence = async (number: number, written: readonly string[]): Promise<void> => {
    if (shutdownSignal?.aborted) throw new PublishInterruptedError(number, written);
    if (!(await repository.holds(number))) throw new PublishTakenOverError(number, written, false);
  };

  const put = async (number: number, file: GeneratedFile, written: readonly string[]): Promise<void> => {
    try {
      await contentObjects.putBytes(file.path, file.bytes, JSON_CONTENT_TYPE, { cacheControl: JSON_CACHE_CONTROL });
    } catch (error: unknown) {
      logger.warn('could not write a v2 file to the content bucket', { key: file.path, error: messageOf(error) });
      throw new PublishWriteFailedError(number, file.path, written, messageOf(error));
    }
  };

  const writeFiles = async (number: number, files: readonly GeneratedFile[]): Promise<string[]> => {
    const index = files.find((file) => file.path === indexPath());
    if (index === undefined) throw new Error('The files to write have no index.json');
    const written: string[] = [];
    await fence(number, written);
    for (const file of files) {
      if (file === index) continue;
      await put(number, file, written);
      written.push(file.path);
    }
    await fence(number, written);
    await put(number, index, written);
    return written;
  };

  /**
   * The generated files in write order: language files in index order, then the index. A refusal names the revision
   * being recorded; a preview records none (`recorded` false).
   */
  const generate = (number: number, snapshot: V2Snapshot, recorded = true): GeneratedFile[] => {
    let generated: ReadonlyMap<string, string>;
    try {
      generated = generateV2Files(snapshot, validator);
    } catch (error: unknown) {
      if (!(error instanceof V2GenerateError)) throw error;
      const langCode = LANGUAGE_FILE.exec(error.file)?.[1];
      const issues: InvalidFileIssue[] = error.issues.map((issue) => ({
        field: issue.path,
        message: issue.message,
        ...(langCode === undefined ? {} : { langCode }),
      }));
      throw new UnprocessableEntityError('V2_INVALID_FILE', `The generated file ${error.file} is invalid: ${error.message}`, {
        ...(recorded ? { revision: number } : {}),
        file: error.file,
        issues,
      });
    }
    const toFile = (path: string): GeneratedFile => {
      const text = generated.get(path);
      if (text === undefined) throw new Error(`The generator gave no ${path}`);
      return { path, json: JSON.parse(text) as unknown, bytes: encoder.encode(text) };
    };
    const languagePaths = [...generated.keys()].filter((path) => path !== indexPath());
    return [...languagePaths.map(toFile), toFile(indexPath())];
  };

  /** A summary from an index: its languages and the sum of their app counts. */
  const summaryOf = (index: V2Index): RevisionSummary => ({
    languageCount: index.languages.length,
    appCount: index.languages.reduce((sum, entry) => sum + entry.appCount, 0),
  });

  /** Publish's producer: the current CMS data through the generator; an empty index is refused (AC10). */
  const fromCms: Producer = async (number, startedAt, record) => {
    const snapshot = await loadSnapshot({ revision: number, publishedAt: iso(startedAt) });
    const files = generate(number, snapshot);
    record.files = files.map(({ path, json }) => ({ path, json }));
    const index = files[files.length - 1]?.json as V2Index;
    const summary = summaryOf(index);
    record.summary = summary;
    if (index.languages.length === 0) {
      throw new UnprocessableEntityError(
        'NOTHING_TO_PUBLISH',
        'Nothing to publish: make at least one language Active and give it an app whose packs are ready.',
        { revision: number },
      );
    }
    return { files, summary, warnings: [] };
  };

  /**
   * Everything between taking the slot and recording the outcome, shared by publish and rollback (spec 036 FR-008):
   * produce the files, check every referenced file exists, write them under the fence, ask the CDN to clear them.
   * A refusal fails the revision on its way out.
   */
  const attempt = async (number: number, startedAt: Date, record: Recorded, produce: Producer): Promise<Produced> => {
    const produced = await produce(number, startedAt, record);
    const { files } = produced;
    record.files = files.map(({ path, json }) => ({ path, json }));
    record.summary = produced.summary;
    let missing: MissingFile[];
    try {
      missing = await checkReferences(files.slice(0, -1));
    } catch (error: unknown) {
      const key = error instanceof ContentCheckError ? error.key : undefined;
      const cause = error instanceof ContentCheckError ? error.storageError : messageOf(error);
      logger.warn('could not check the content bucket before a publish', { ...(key === undefined ? {} : { key }), error: cause });
      throw new StorageUnavailableError(number, cause);
    }
    if (missing.length > 0) {
      throw new UnprocessableEntityError(
        'MISSING_FILES',
        `${String(missing.length)} file(s) the published apps need are missing from the content bucket. Re-upload the pack in the Library.`,
        { revision: number, missing },
      );
    }
    const written = await writeFiles(number, files);
    const warnings: RevisionWarning[] = [...produced.warnings];
    try {
      await purger.purge([indexPath(), ...written]);
    } catch (error: unknown) {
      warnings.push({ code: 'CDN_PURGE_FAILED', message: `The CDN cache could not be cleared: ${messageOf(error)}` });
    }
    return { files, summary: produced.summary, warnings };
  };

  /** Why a language would leave the index, from the current data (spec 036 I6). */
  const dropReason = (entry: V2SnapshotLanguage | undefined): LanguageChange['reason'] => {
    if (entry === undefined) return 'deleted';
    const { status } = entry.language;
    return status === 'active' ? 'no-visible-apps' : 'not-active';
  };

  /** Fills the drop reasons and the pack versions the pure diff leaves null. */
  const explain = async (changes: LanguageChange[], snapshot: V2Snapshot): Promise<LanguageChange[]> => {
    const byCode = new Map(snapshot.languages.map((entry) => [entry.language.code, entry]));
    const versions = new Map<string, Promise<number | null>>();
    const side = async (pack: PackSide | null): Promise<PackSide | null> => {
      if (pack === null) return null;
      let version = versions.get(pack.id);
      if (version === undefined) {
        version = packVersion(pack.id);
        versions.set(pack.id, version);
      }
      return { id: pack.id, version: await version };
    };
    return Promise.all(
      changes.map(async (change) => ({
        ...change,
        reason: change.change === 'dropped' ? dropReason(byCode.get(change.langCode)) : null,
        apps: await Promise.all(
          change.apps.map(async (app) => ({
            ...app,
            packs: await Promise.all(app.packs.map(async (pack) => ({ ...pack, from: await side(pack.from), to: await side(pack.to) }))),
          })),
        ),
      })),
    );
  };

  /** The apps switched on in active languages that cannot be published (spec 036 I4). */
  const problemsOf = (snapshot: V2Snapshot): PreviewProblem[] =>
    snapshot.languages
      .filter((entry) => entry.language.status === 'active')
      .flatMap((entry) =>
        entry.apps.apps
          .filter((app) => app.state === 'on')
          .flatMap((app) => app.problems.map((problem) => ({ langCode: entry.language.code, appId: app.appId, problem }))),
      );

  const failRevision = async (number: number, error: RevisionError, record: Recorded): Promise<void> => {
    try {
      await repository.fail(number, { finishedAt: now(), error, files: record.files, summary: record.summary });
    } catch (failure: unknown) {
      logger.error('a failed publish could not be recorded', { revision: number, ...errorFields(failure, false) });
    }
  };

  /** Takes the one running slot, runs the attempt and records its outcome (publish and rollback, spec 036 R1). */
  const run = async (startedBy: string, rollbackOf: number | null, produce: Producer): Promise<Revision> => {
    const startedAt = now();
    const started = await repository.start({
      startedBy,
      bucket,
      startedAt,
      staleBefore: new Date(startedAt.getTime() - STALE_AFTER_MS),
      rollbackOf,
    });
    if (!started.started) {
      const { running } = started;
      throw new CodedConflictError(
        'PUBLISH_RUNNING',
        `A publish started by ${running.startedBy} at ${iso(running.startedAt)} is still running; try again after ${releasesAt(running)}.`,
        { number: running.number, startedBy: running.startedBy, startedAt: iso(running.startedAt), releasesAt: releasesAt(running) },
      );
    }
    const { number } = started.revision;
    const record: Recorded = { files: null, summary: null };
    let outcome: Produced;
    try {
      outcome = await attempt(number, startedAt, record, produce);
    } catch (error: unknown) {
      // A takeover already failed the revision; anything else is recorded with the code the caller gets.
      if (error instanceof PublishTakenOverError) throw error;
      await failRevision(
        number,
        error instanceof AppError
          ? { code: error.code, message: error.message, ...recordedDetails(error) }
          : { code: 'INTERNAL_ERROR', message: 'The publish failed unexpectedly' },
        record,
      );
      throw error;
    }
    const files = outcome.files.map(({ path, json }) => ({ path, json }));
    let head: RevisionHead | undefined;
    try {
      head = await repository.finish(number, { finishedAt: now(), files, summary: outcome.summary, warnings: outcome.warnings });
    } catch (error: unknown) {
      logger.error('a publish wrote its files but its revision could not be recorded', { revision: number, ...errorFields(error, false) });
      throw error;
    }
    if (head === undefined) {
      throw new PublishTakenOverError(number, outcome.files.slice(0, -1).map((file) => file.path), true);
    }
    return toRevision(head);
  };

  return {
    publish: (startedBy) => run(startedBy, null, fromCms),

    status: async () => {
      const [live, running] = await Promise.all([
        repository.findLive(),
        repository.findRunning(new Date(now().getTime() - STALE_AFTER_MS)),
      ]);
      return {
        live: live ? toRevision(live) : null,
        running: running
          ? { number: running.number, startedBy: running.startedBy, startedAt: iso(running.startedAt), releasesAt: releasesAt(running) }
          : null,
      };
    },

    preview: async () => {
      const live = await repository.findLive();
      const liveRow = live === undefined ? undefined : await repository.findByNumber(live.number);
      // Any revision number and time will do: neither is ever a change (spec 036 I5).
      const snapshot = await loadSnapshot({ revision: (live?.number ?? 0) + 1, publishedAt: iso(now()) });
      const files = generate((live?.number ?? 0) + 1, snapshot, false);
      const summary = summaryOf(files[files.length - 1]?.json as V2Index);
      const changes = await explain(diffRevisionFiles(liveRow?.files ?? null, files), snapshot);
      return {
        comparedTo: live === undefined ? null : { number: live.number, rollbackOf: live.rollbackOf },
        summary,
        anythingToPublish: summary.languageCount > 0 && changes.length > 0,
        changes,
        problems: problemsOf(snapshot),
      };
    },

    list: async ({ limit, offset }) => {
      const page = await repository.findPage({ limit, offset });
      return { items: page.rows.map(toListItem), total: page.total, limit, offset };
    },

    get: async (number, includeJson) => {
      const row = await repository.findByNumber(number);
      if (row === undefined) throw new NotFoundError(`There is no revision ${String(number)}`);
      const { files, ...head } = row;
      return {
        ...toListItem(head),
        files: (files ?? []).map(({ path, json }) => (includeJson ? { path, json } : { path })),
      };
    },
  };
}
