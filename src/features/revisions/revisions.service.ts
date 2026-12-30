import type { AuditKind, AuditRecorder } from '@/features/audit-log';
import type { LanguageRecord } from '@/features/languages';
import type { LibraryProvenanceDraft } from '@/features/library';
import {
  createV2Validator,
  indexPath,
  packManifestPath,
  type V2Check,
  type V2Index,
  type V2Issue,
  type V2LanguageFile,
  type V2Validator,
} from '@/features/v2-format';
import { generateV2Files, V2GenerateError, type V2Snapshot, type V2SnapshotLanguage } from '@/features/v2-publish';
import { SESSION_ONLY_MESSAGE, type CurrentUser } from '@/shared/auth/auth';
import type { CdnPurger } from '@/shared/cdn/cdn-purger';
import type { UnitHandle, UnitOfWork } from '@/shared/data/unit-of-work';
import { AppError, CodedConflictError, NotFoundError, UnprocessableEntityError } from '@/shared/http/errors';
import { errorFields, type Logger } from '@/shared/http/logging';
import type { ObjectStore } from '@/shared/storage/object-store';
import {
  ContentCheckError,
  hasStorageCause,
  PublishInterruptedError,
  PublishNotRecordedError,
  PublishTakenOverError,
  PublishWriteFailedError,
  RollbackTargetLiveError,
  RollbackTargetNotPublishedError,
  StorageUnavailableError,
} from './revisions.errors';
import type { RevisionHead, RevisionRecord, RevisionsRepository } from './revisions.repository';
import { diffRevisionFiles } from './revisions.diff';
import type { LoadedSnapshot, V2SnapshotLoader } from './revisions.snapshot';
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
  RollbackWarning,
  RollbackWarningPack,
  LanguageChange,
  PackSide,
  PreviewProblem,
  RevisionFile,
  RevisionManifestRef,
  RevisionProvenance,
  RevisionSummary,
  RevisionWarning,
} from './revisions.types';

/** The most apps a preview's rollback warning lists (#121 R16); `appsTotal` counts them all. */
export const ROLLBACK_WARNING_MAX_APPS = 200;

/**
 * #121 FR-026 (research R16): from the preview's own comparison, the apps present on both sides whose pinned packs
 * differ from the live files, when the live revision is a rollback. Undefined when it is not, or when none differs.
 */
const rollbackWarningOf = (live: { number: number; rollbackOf: number | null } | undefined, changes: readonly LanguageChange[]): RollbackWarning | undefined => {
  if (live?.rollbackOf === null || live?.rollbackOf === undefined) return undefined;
  const apps = [...changes]
    .sort((a, b) => (a.langCode < b.langCode ? -1 : a.langCode > b.langCode ? 1 : 0))
    .flatMap((language) =>
      language.apps
        .filter((app) => app.change === 'changed')
        .map((app) => ({
          langCode: language.langCode,
          appId: app.appId,
          title: app.title,
          packs: app.packs.flatMap((pack): RollbackWarningPack[] => (pack.to === null ? [] : [{ kind: pack.kind, live: pack.from, pinned: pack.to }])),
        }))
        .filter((app) => app.packs.length > 0),
    );
  if (apps.length === 0) return undefined;
  return {
    code: 'REPUBLISHES_CURRENT_PINS',
    liveRevision: live.number,
    rollbackOf: live.rollbackOf,
    message: `The live files come from a rollback to revision ${String(live.rollbackOf)}. Publishing now sends the manifests' current pins again.`,
    apps: apps.slice(0, ROLLBACK_WARNING_MAX_APPS),
    appsTotal: apps.length,
  };
};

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
  /** The languages now (the languages repository fits): a rollback warns for each restored one not active (I10). */
  languages: { findAll: () => Promise<readonly Pick<LanguageRecord, 'code' | 'status'>[]> };
  /** The version of a pack (content item) id, or null when the CMS no longer has it (spec 036 I7). */
  packVersion: (id: string) => Promise<number | null>;
  /**
   * #122: told, after a publish (not a rollback) is recorded, which manifests its language files were made from, so
   * they move to Production. Its failure is logged; the publish stands (the next one moves them).
   */
  onPublished?: (published: { manifests: readonly RevisionManifestRef[]; by: string; at: Date }) => Promise<void>;
  /**
   * Git Issue #58: the library snapshot of a language (kept in `by`'s name when anything changed since its latest, and
   * only with the published revision) and the review states of the assets with these keys. Whatever fails here never stops a publish. Without it, nothing is
   * recorded.
   */
  recordProvenance?: (languageCode: string, keys: readonly string[], by: string) => Promise<LibraryProvenanceDraft>;
  /** The transaction that records a published revision and keeps its snapshots (Git Issue #58). */
  unitOfWork: UnitOfWork;
  /** Git Issue #63: the audit log's port; every Publish and rollback records one entry through it. */
  audit: AuditRecorder;
}

/** Who publishes or rolls back: the signed-in person (publish is session-only). */
export type Publisher = Pick<CurrentUser, 'id' | 'email'>;

/** A generated file: its parsed JSON for the revision, its bytes (encoded once) for the write. */
export interface GeneratedFile extends RevisionFile {
  bytes: Uint8Array;
}

export interface RevisionsService {
  /** Publishes the current CMS data (spec 032); answers the published revision or throws an `AppError`. */
  publish: (by: Publisher) => Promise<Revision>;
  /** The live revision and the running publish, if any. */
  status: () => Promise<LiveRevision>;
  /** One page of the history, highest number first (spec 036). */
  list: (page: { limit: number; offset: number }) => Promise<RevisionList>;
  /**
   * Puts revision `number`'s files back as a new revision through the same steps as publish (spec 036); answers the new
   * revision or throws an `AppError` (404 unknown, 409 not published, live with nothing attempted after it (#182) or a
   * publish running).
   */
  rollback: (number: number, by: Publisher) => Promise<Revision>;
  /**
   * Git Issue #63 (decided 2026-12-19): a bearer token was refused on publish or rollback, which are session-only. One
   * audit entry, `refused`, for the token's owner (never the token); the route's guard still answers the 403.
   */
  tokenRefused: (kind: 'publish' | 'rollback', by: Publisher, rollbackOf: number | null) => Promise<void>;
  /** What a publish now would change (spec 036); writes and records nothing. */
  preview: () => Promise<RevisionPreview>;
  /** One revision with its file paths, and their stored JSON when `includeJson`; 404 when there is none. */
  get: (number: number, includeJson: boolean) => Promise<RevisionDetail>;
}

/** What a revision's attempt records when it fails: whatever was produced before the failure. */
interface Recorded {
  files: RevisionFile[] | null;
  summary: RevisionSummary | null;
  /** #63: the manifests behind the files, once produced (for the audit entry; the failed revision does not keep them). */
  manifests: RevisionManifestRef[] | null;
}

/** #63: what an attempt got to before its outcome, for its audit entry: the revision it started, and what it recorded. */
interface Trail {
  revision: number | null;
  record: Recorded;
}

/** The files one revision writes, in write order (language files, then the index), with its summary and warnings. */
interface Produced {
  files: GeneratedFile[];
  summary: RevisionSummary;
  warnings: RevisionWarning[];
  /** #121: the manifest each language file was made from, in file order (null when not known). */
  manifests: RevisionManifestRef[] | null;
  /** #58: works out what the files were made from; asked only once every file they need was found. Never throws. */
  provenance: () => Promise<ProducedProvenance>;
}

/** What one language file was made from: `snapshotId` is known already (a rollback), or once `keepSnapshot` has run. */
type ProvenanceDraft = RevisionProvenance & Partial<Pick<LibraryProvenanceDraft, 'keepSnapshot'>>;

/** What each language file was made from (null: not recorded), and a warning for each that is not known. */
interface ProducedProvenance {
  provenance: ProvenanceDraft[] | null;
  warnings: RevisionWarning[];
}

/** What an attempt answers: everything the finished revision records. */
type Attempted = Omit<Produced, 'provenance'> & Pick<ProducedProvenance, 'provenance'>;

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
  ...(head.manifests === null ? {} : { manifests: head.manifests }),
});

const toListItem = (head: RevisionHead): RevisionListItem => ({
  ...toRevision(head),
  // The stored details may hold a storage error's text (constitution IV): only the code and the message are answered.
  error: head.error ? { code: head.error.code, message: head.error.message } : null,
});

const releasesAt = (head: RevisionHead): string => iso(new Date(head.startedAt.getTime() + STALE_AFTER_MS));

/** The same words for every cause: the provider's own error never reaches a client. */
const CDN_PURGE_FAILED_MESSAGE =
  'The CDN cache could not be cleared. Apps may see the previous files until the cached copies expire.';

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
  const { repository, contentObjects, bucket, purger, loadSnapshot, now, shutdownSignal, logger, packVersion, languages, onPublished, recordProvenance, unitOfWork, audit } = deps;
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

  /** 422 `V2_INVALID_FILE` naming the file and its issues (`langCode` only for a language file). */
  const invalidFile = (file: string, fileIssues: readonly V2Issue[], message: string, revision: number | undefined): UnprocessableEntityError => {
    const langCode = LANGUAGE_FILE.exec(file)?.[1];
    const issues: InvalidFileIssue[] = fileIssues.map((issue) => ({
      field: issue.path,
      message: issue.message,
      ...(langCode === undefined ? {} : { langCode }),
    }));
    return new UnprocessableEntityError('V2_INVALID_FILE', message, { ...(revision === undefined ? {} : { revision }), file, issues });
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
      throw invalidFile(error.file, error.issues, `The generated file ${error.file} is invalid: ${error.message}`, recorded ? number : undefined);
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

  /**
   * #121 FR-019: the manifest each written language file was made from, in file order; null when the lists were not
   * built from manifests (the builder without its manifests port: nothing to record).
   */
  const manifestsOf = (files: readonly GeneratedFile[], snapshot: V2Snapshot): RevisionManifestRef[] | null => {
    if (snapshot.languages.every((entry) => entry.apps.manifest === undefined)) return null;
    const byCode = new Map(snapshot.languages.map((entry) => [entry.language.code, entry.apps.manifest]));
    return files.flatMap((file): RevisionManifestRef[] => {
      const code = LANGUAGE_FILE.exec(file.path)?.[1];
      const manifest = code === undefined ? undefined : byCode.get(code);
      return code === undefined || manifest === undefined || manifest === null ? [] : [{ langCode: code, manifestId: manifest.id, version: manifest.version }];
    });
  };

  const notRecordedWarning = (langCode: string, what: string): RevisionWarning => ({
    code: 'PROVENANCE_NOT_RECORDED',
    langCode,
    message: `${what} published, but what it was made from could not be recorded.`,
  });
  const languageNotRecorded = (langCode: string, error: unknown): RevisionWarning => {
    logger.warn('the provenance of a published language could not be recorded', { langCode, error: messageOf(error) });
    return notRecordedWarning(langCode, `The language "${langCode}" was`);
  };

  /**
   * #58: what each written language file was made from, one language at a time. A language it cannot be worked out for,
   * and a game whose asset check could not run, is left out and named in a warning; the publish goes on.
   */
  const provenanceOf = async (files: readonly GeneratedFile[], snapshot: LoadedSnapshot, by: string): Promise<ProducedProvenance> => {
    if (recordProvenance === undefined) return { provenance: null, warnings: [] };
    const byCode = new Map(snapshot.languages.map((entry) => [entry.language.code, entry]));
    const provenance: RevisionProvenance[] = [];
    const warnings: RevisionWarning[] = [];
    for (const file of files) {
      const langCode = LANGUAGE_FILE.exec(file.path)?.[1];
      if (langCode === undefined) continue;
      const uses = byCode.get(langCode)?.uses;
      try {
        if (uses === undefined) throw new Error('its asset set could not be worked out');
        const keys = [...new Set(uses.flatMap((use) => use.keys))].sort();
        provenance.push({ langCode, apps: [...uses], snapshotId: null, ...(await recordProvenance(langCode, keys, by)) });
      } catch (error: unknown) {
        warnings.push(languageNotRecorded(langCode, error));
        continue;
      }
      const unknown = (file.json as V2LanguageFile).apps.filter((app) => !uses.some((use) => use.appId === app.id));
      for (const app of unknown) warnings.push(notRecordedWarning(langCode, `The game "${app.id}" was`));
    }
    return { provenance, warnings };
  };

  /**
   * #58: stores the snapshots in the unit that records the revision, so a publish that fails leaves none. A language whose
   * snapshot cannot be stored is left out and named in a warning.
   */
  const keepSnapshots = async (drafts: ProvenanceDraft[] | null, unit: UnitHandle): Promise<{ provenance: RevisionProvenance[] | null; warnings: RevisionWarning[] }> => {
    if (drafts === null) return { provenance: null, warnings: [] };
    const provenance: RevisionProvenance[] = [];
    const warnings: RevisionWarning[] = [];
    for (const { keepSnapshot, ...known } of drafts) {
      try {
        provenance.push(keepSnapshot ? { ...known, snapshotId: await keepSnapshot(unit) } : known);
      } catch (error: unknown) {
        warnings.push(languageNotRecorded(known.langCode, error));
      }
    }
    return { provenance, warnings };
  };

  /** Publish's producer: the current CMS data through the generator; an empty index is refused (AC10). */
  const fromCms = (by: string): Producer => async (number, startedAt, record) => {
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
    return { files, summary, warnings: [], manifests: manifestsOf(files, snapshot), provenance: () => provenanceOf(files, snapshot, by) };
  };

  /** One stored file with `revision` (and the index's `publishedAt`) set to the new revision's, keys kept in place (R2). */
  const restamp = (file: RevisionFile, number: number, publishedAt: string): GeneratedFile => {
    const json = { ...(file.json as Record<string, unknown>), revision: number, ...(file.path === indexPath() ? { publishedAt } : {}) };
    const check: V2Check<unknown> = file.path === indexPath() ? validator.index(json) : validator.languageFile(json);
    if (!check.valid) {
      throw invalidFile(file.path, check.issues, `The stored file ${file.path} no longer passes the v2 format check`, number);
    }
    return { path: file.path, json, bytes: encoder.encode(JSON.stringify(json)) };
  };

  /** A warning for each restored language that is not active in the CMS now (spec 036 AC10, I10). */
  const inactiveLanguages = async (index: V2Index): Promise<RevisionWarning[]> => {
    const statuses = new Map((await languages.findAll()).map((row) => [row.code, row.status]));
    return index.languages.flatMap(({ code }): RevisionWarning[] => {
      const status = statuses.get(code);
      if (status === 'active') return [];
      const now = status === undefined ? 'no longer in the CMS' : `${status} in the CMS`;
      return [{ code: 'RESTORED_INACTIVE_LANGUAGE', langCode: code, message: `The language "${code}" is ${now}, but the rollback put it back for app users.` }];
    });
  };

  /**
   * Only the server writes revision rows, but a rollback writes their paths to the bucket, so they are checked first
   * (spec 036 T010, defence in depth): exactly one `index.json`, and otherwise only language files whose `langCode` is
   * the code in their path.
   */
  const checkStoredSet = (stored: readonly RevisionFile[], number: number): void => {
    const indexes = stored.filter((file) => file.path === indexPath()).length;
    if (indexes !== 1) {
      throw invalidFile(indexPath(), [{ path: '/', message: `the stored revision has ${String(indexes)} index files, not 1` }], 'The stored revision cannot be put back: it has no single index.json', number);
    }
    for (const file of stored) {
      if (file.path === indexPath()) continue;
      const code = LANGUAGE_FILE.exec(file.path)?.[1];
      if (code === undefined) {
        throw invalidFile(file.path, [{ path: '/', message: 'not a v2 file path' }], `The stored revision cannot be put back: ${file.path} is not a v2 file`, number);
      }
      const { langCode } = file.json as { langCode?: unknown };
      if (langCode !== code) {
        throw invalidFile(
          file.path,
          [{ path: '/langCode', message: `is ${JSON.stringify(langCode)}, not "${code}" as in the path` }],
          `The stored revision cannot be put back: ${file.path} is not the file of its language`,
          number,
        );
      }
    }
  };

  /** Rollback's producer: the target's stored files, restamped with the new number and time, index last (R2). */
  const fromRevision =
    (stored: readonly RevisionFile[], { manifests, provenance }: Pick<RevisionRecord, 'manifests' | 'provenance'>): Producer =>
    async (number, startedAt, record) => {
      checkStoredSet(stored, number);
      const ordered = [...stored.filter((file) => file.path !== indexPath()), ...stored.filter((file) => file.path === indexPath())];
      const files = ordered.map((file) => restamp(file, number, iso(startedAt)));
      record.files = files.map(({ path, json }) => ({ path, json }));
      const index = files[files.length - 1]?.json as V2Index;
      const summary = summaryOf(index);
      record.summary = summary;
      return { files, summary, warnings: await inactiveLanguages(index), manifests, provenance: () => Promise.resolve({ provenance, warnings: [] }) };
    };

  /**
   * Everything between taking the slot and recording the outcome, shared by publish and rollback (spec 036 FR-008):
   * produce the files, check every referenced file exists, work out what they were made from (#58), write them under the fence, ask the CDN to clear them.
   * A refusal fails the revision on its way out.
   */
  const attempt = async (number: number, startedAt: Date, record: Recorded, produce: Producer): Promise<Attempted> => {
    const produced = await produce(number, startedAt, record);
    const { files } = produced;
    record.files = files.map(({ path, json }) => ({ path, json }));
    record.summary = produced.summary;
    record.manifests = produced.manifests;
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
    const { provenance, warnings: notRecorded } = await produced.provenance();
    const written = await writeFiles(number, files);
    const warnings: RevisionWarning[] = [...produced.warnings, ...notRecorded];
    try {
      await purger.purge([indexPath(), ...written]);
    } catch (error: unknown) {
      // The reason is for the log only: the purger's error is safe to log, and the warning is fixed (Git Issue #49).
      logger.warn('the CDN cache could not be cleared', { revision: number, error: messageOf(error) });
      warnings.push({ code: 'CDN_PURGE_FAILED', message: CDN_PURGE_FAILED_MESSAGE });
    }
    return { files, summary: produced.summary, warnings, manifests: produced.manifests, provenance };
  };

  /** Why a language would leave the index, from the current data (spec 036 I6). */
  const dropReason = (entry: V2SnapshotLanguage | undefined): LanguageChange['reason'] => {
    if (entry === undefined) return 'deleted';
    const { status } = entry.language;
    if (status !== 'active') return 'not-active';
    // #122: the language manifest was moved back to Development (by a later change of the rule's inputs).
    return entry.apps.manifest?.state === 'development' ? 'manifest-in-development' : 'no-visible-apps';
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

  /**
   * The files are live but recording the revision failed (Git Issue #71). It is recorded as failed once, best effort,
   * with its files and summary, so it frees the slot and keeps its pack versions counted; then the answer says what is
   * known. A revision no longer running was recorded after all, or taken over by the 10-minute rule.
   */
  const notRecorded = async (number: number, written: string[], record: Recorded, rollbackOf: number | null): Promise<Revision> => {
    const refusal = new PublishNotRecordedError(number, written, rollbackOf);
    let failed: RevisionHead | undefined;
    try {
      failed = await repository.fail(number, {
        finishedAt: now(),
        error: { code: refusal.code, message: refusal.message, details: refusal.details },
        files: record.files,
        summary: record.summary,
      });
    } catch (failure: unknown) {
      logger.error('a failed publish could not be recorded', { revision: number, ...errorFields(failure, false) });
      throw refusal;
    }
    if (failed !== undefined) throw refusal;
    const row = await repository.findByNumber(number).catch(() => undefined);
    if (row?.state === 'published') return toRevision(row);
    if (row?.state === 'failed') throw new PublishTakenOverError(number, written, true);
    throw refusal;
  };

  /** Takes the one running slot, runs the attempt and records its outcome (publish and rollback, spec 036 R1). */
  const run = async (startedBy: string, rollbackOf: number | null, produce: Producer, trail: Trail): Promise<Revision> => {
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
    trail.revision = number;
    const { record } = trail;
    let outcome: Attempted;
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
    const written = outcome.files.slice(0, -1).map((file) => file.path);
    let head: RevisionHead;
    try {
      head = await unitOfWork.run(async (unit) => {
        const kept = await keepSnapshots(outcome.provenance, unit);
        const finished = await repository.finish(
          number,
          {
            finishedAt: now(),
            files,
            summary: outcome.summary,
            warnings: [...outcome.warnings, ...kept.warnings],
            manifests: outcome.manifests,
            provenance: kept.provenance,
          },
          unit,
        );
        // Thrown inside, so that the snapshots go with the unit.
        if (finished === undefined) throw new PublishTakenOverError(number, written, true);
        return finished;
      });
    } catch (error: unknown) {
      if (error instanceof PublishTakenOverError) throw error;
      logger.error('a publish wrote its files but its revision could not be recorded', { revision: number, ...errorFields(error, false) });
      return notRecorded(number, written, record, rollbackOf);
    }
    // #122: the live files now hold these manifests. A rollback puts old files back and moves no manifest.
    if (onPublished !== undefined && rollbackOf === null && outcome.manifests !== null && outcome.manifests.length > 0) {
      try {
        await onPublished({ manifests: outcome.manifests, by: startedBy, at: head.finishedAt ?? now() });
      } catch (error: unknown) {
        logger.error('the published manifests could not be moved to production', { revision: number, error: messageOf(error) });
      }
    }
    return toRevision(head);
  };

  /**
   * #63: runs a Publish or rollback and records its one audit entry once the outcome is known (the revision is already
   * recorded then). The port never throws, so the entry can neither change the answer nor leave the action half done.
   */
  const audited = async (kind: AuditKind, by: Publisher, rollbackOf: number | null, go: (trail: Trail) => Promise<Revision>): Promise<Revision> => {
    const trail: Trail = { revision: null, record: { files: null, summary: null, manifests: null } };
    const entry = (reason: { code: string; message: string } | null) => ({
      kind,
      outcome: reason === null ? ('succeeded' as const) : ('failed' as const),
      at: now(),
      actor: { userId: by.id, email: by.email },
      revision: trail.revision,
      rollbackOf,
      languages: (trail.record.files ?? []).flatMap((file) => {
        const code = LANGUAGE_FILE.exec(file.path)?.[1];
        return code === undefined ? [] : [code];
      }),
      manifests: trail.record.manifests ?? [],
      reason,
    });
    let revision: Revision;
    try {
      revision = await go(trail);
    } catch (error: unknown) {
      // The code and message the caller gets; an unexpected error's own text is never recorded.
      await audit.record(entry(error instanceof AppError ? { code: error.code, message: error.message } : { code: 'INTERNAL_ERROR', message: 'The publish failed unexpectedly' }));
      throw error;
    }
    await audit.record(entry(null));
    return revision;
  };

  return {
    tokenRefused: (kind, by, rollbackOf) =>
      audit.record({
        kind,
        outcome: 'refused',
        at: now(),
        actor: { userId: by.id, email: by.email },
        revision: null,
        rollbackOf,
        languages: [],
        manifests: [],
        reason: { code: 'TOKEN_NOT_ALLOWED', message: SESSION_ONLY_MESSAGE },
      }),

    publish: (by) => audited('publish', by, null, (trail) => run(by.email, null, fromCms(by.email), trail)),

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

    rollback: (number, by) =>
      audited('rollback', by, number, async (trail) => {
        const target = await repository.findByNumber(number);
        if (target === undefined) throw new NotFoundError(`There is no revision ${String(number)}`);
        if (target.state !== 'published' || target.files === null) throw new RollbackTargetNotPublishedError(number, target.state);
        // #182: live with nothing attempted after it. A later attempt, whatever its state, may have left other files live,
        // so the live revision can then be put back. Numbers only grow: a later attempt found here cannot go away.
        const [newest] = (await repository.findPage({ limit: 1, offset: 0 })).rows;
        if (newest?.number === number) throw new RollbackTargetLiveError(number);
        return run(by.email, number, fromRevision(target.files, target), trail);
      }),

    preview: async () => {
      const live = await repository.findLive();
      const liveRow = live === undefined ? undefined : await repository.findByNumber(live.number);
      // Any revision number and time will do: neither is ever a change (spec 036 I5).
      const snapshot = await loadSnapshot({ revision: (live?.number ?? 0) + 1, publishedAt: iso(now()) });
      const files = generate((live?.number ?? 0) + 1, snapshot, false);
      const summary = summaryOf(files[files.length - 1]?.json as V2Index);
      const changes = await explain(diffRevisionFiles(liveRow?.files ?? null, files), snapshot);
      const rollbackWarning = rollbackWarningOf(live, changes);
      return {
        comparedTo: live === undefined ? null : { number: live.number, rollbackOf: live.rollbackOf },
        summary,
        anythingToPublish: summary.languageCount > 0 && changes.length > 0,
        changes,
        problems: problemsOf(snapshot),
        ...(rollbackWarning === undefined ? {} : { rollbackWarning }),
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
