import { createV2Validator, indexPath, packManifestPath, type V2Index, type V2LanguageFile, type V2Validator } from '@/features/v2-format';
import { generateV2Files, V2GenerateError, type V2Snapshot } from '@/features/v2-publish';
import type { CdnPurger } from '@/shared/cdn/cdn-purger';
import { AppError, CodedConflictError, UnprocessableEntityError } from '@/shared/http/errors';
import { errorFields, type Logger } from '@/shared/http/logging';
import type { ObjectStore } from '@/shared/storage/object-store';
import { StorageUnavailableError } from './revisions.errors';
import type { RevisionHead, RevisionsRepository } from './revisions.repository';
import type { V2SnapshotLoader } from './revisions.snapshot';
import type {
  InvalidFileIssue,
  LiveRevision,
  MissingFile,
  Revision,
  RevisionError,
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
  logger: Pick<Logger, 'error'>;
  /** Compiled once per service when not given. */
  validator?: V2Validator;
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
  /** Every referenced pack manifest and icon of these language files that is not in the bucket (CLT-220 reuses it). */
  checkReferences: (languageFiles: readonly RevisionFile[]) => Promise<MissingFile[]>;
  /** Writes the language files, then the index (last), fenced; answers the language paths written (CLT-220 reuses it). */
  writeFiles: (number: number, files: readonly GeneratedFile[]) => Promise<string[]>;
}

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
});

const releasesAt = (head: RevisionHead): string => iso(new Date(head.startedAt.getTime() + STALE_AFTER_MS));

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The order of a missing-file list: language, app id, path. */
const byLanguageAppPath = (a: MissingFile, b: MissingFile): number =>
  a.langCode.localeCompare(b.langCode) || a.appId.localeCompare(b.appId) || a.path.localeCompare(b.path);

export function createRevisionsService(deps: RevisionsServiceDeps): RevisionsService {
  const { repository, contentObjects, bucket, purger, loadSnapshot, now, logger } = deps;
  const validator = deps.validator ?? createV2Validator();
  const encoder = new TextEncoder();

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
      const answers = await Promise.all(batch.map((path) => contentObjects.exists(path)));
      batch.forEach((path, i) => {
        if (answers[i] === true) present.add(path);
      });
    }
    return candidates.filter((candidate) => !present.has(candidate.path)).sort(byLanguageAppPath);
  };

  const put = async (file: GeneratedFile): Promise<void> => {
    await contentObjects.putBytes(file.path, file.bytes, JSON_CONTENT_TYPE, { cacheControl: JSON_CACHE_CONTROL });
  };

  const writeFiles = async (_number: number, files: readonly GeneratedFile[]): Promise<string[]> => {
    const index = files.find((file) => file.path === indexPath());
    if (index === undefined) throw new Error('The files to write have no index.json');
    const written: string[] = [];
    for (const file of files) {
      if (file === index) continue;
      await put(file);
      written.push(file.path);
    }
    await put(index);
    return written;
  };

  /** The generated files in write order: language files in index order, then the index. */
  const generate = (number: number, snapshot: V2Snapshot): GeneratedFile[] => {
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
        revision: number,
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

  /** Everything between taking the slot and recording the outcome; a refusal fails the revision on its way out. */
  const attempt = async (
    number: number,
    startedAt: Date,
    record: { files: RevisionFile[] | null; summary: RevisionSummary | null },
  ): Promise<{ files: GeneratedFile[]; summary: RevisionSummary; warnings: RevisionWarning[] }> => {
    const snapshot = await loadSnapshot({ revision: number, publishedAt: iso(startedAt) });
    const files = generate(number, snapshot);
    record.files = files.map(({ path, json }) => ({ path, json }));
    const index = files[files.length - 1]?.json as V2Index;
    const summary = { languageCount: index.languages.length, appCount: index.languages.reduce((sum, entry) => sum + entry.appCount, 0) };
    record.summary = summary;
    if (index.languages.length === 0) {
      throw new UnprocessableEntityError(
        'NOTHING_TO_PUBLISH',
        'Nothing to publish: make at least one language Active and give it an app whose packs are ready.',
        { revision: number },
      );
    }
    let missing: MissingFile[];
    try {
      missing = await checkReferences(files.slice(0, -1));
    } catch {
      throw new StorageUnavailableError(number);
    }
    if (missing.length > 0) {
      throw new UnprocessableEntityError(
        'MISSING_FILES',
        `${String(missing.length)} file(s) the published apps need are missing from the content bucket. Re-upload the pack in the Library.`,
        { revision: number, missing },
      );
    }
    const written = await writeFiles(number, files);
    const warnings: RevisionWarning[] = [];
    try {
      await purger.purge([indexPath(), ...written]);
    } catch (error: unknown) {
      warnings.push({ code: 'CDN_PURGE_FAILED', message: `The CDN cache could not be cleared: ${messageOf(error)}` });
    }
    return { files, summary, warnings };
  };

  const failRevision = async (number: number, error: RevisionError, record: { files: RevisionFile[] | null; summary: RevisionSummary | null }): Promise<void> => {
    try {
      await repository.fail(number, { finishedAt: now(), error, files: record.files, summary: record.summary });
    } catch (failure: unknown) {
      logger.error('a failed publish could not be recorded', { revision: number, ...errorFields(failure, false) });
    }
  };

  return {
    publish: async (startedBy) => {
      const startedAt = now();
      const started = await repository.start({ startedBy, bucket, startedAt, staleBefore: new Date(startedAt.getTime() - STALE_AFTER_MS) });
      if (!started.started) {
        const { running } = started;
        throw new CodedConflictError(
          'PUBLISH_RUNNING',
          `A publish started by ${running.startedBy} at ${iso(running.startedAt)} is still running; try again after ${releasesAt(running)}.`,
          { number: running.number, startedBy: running.startedBy, startedAt: iso(running.startedAt), releasesAt: releasesAt(running) },
        );
      }
      const { number } = started.revision;
      const record: { files: RevisionFile[] | null; summary: RevisionSummary | null } = { files: null, summary: null };
      let outcome: Awaited<ReturnType<typeof attempt>>;
      try {
        outcome = await attempt(number, startedAt, record);
      } catch (error: unknown) {
        // Recorded with the code the caller gets.
        await failRevision(
          number,
          error instanceof AppError
            ? { code: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }) }
            : { code: 'INTERNAL_ERROR', message: 'The publish failed unexpectedly' },
          record,
        );
        throw error;
      }
      const files = outcome.files.map(({ path, json }) => ({ path, json }));
      const head = await repository.finish(number, { finishedAt: now(), files, summary: outcome.summary, warnings: outcome.warnings });
      if (head === undefined) throw new Error(`Revision ${String(number)} is no longer running`);
      return toRevision(head);
    },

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

    checkReferences,
    writeFiles,
  };
}
