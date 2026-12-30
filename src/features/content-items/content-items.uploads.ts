import { randomUUID } from 'node:crypto';
import type { EnginesRepository } from '@/features/engines';
import { createV2Validator, iconPath as contentIconPath, packManifestPath } from '@/features/v2-format';
import type { CurrentUser } from '@/shared/auth/auth';
import { BadRequestError, ConflictError, ForbiddenError, ServiceUnavailableError } from '@/shared/http/errors';
import type { Logger } from '@/shared/http/logging';
import type { UploadedFile } from '@/shared/http/multipart';
import type { ObjectStore } from '@/shared/storage/object-store';
import { DEFAULT_PACK_LIMITS, PackEntryError, type PackLimits } from './content-items.pack-entries';
import {
  deleteKeys,
  extractPack,
  PackAbortedError,
  PackConflictError,
  PackStoreError,
  sha256OfFile,
  storePackIcon,
  type ExtractedPack,
  type Semaphore,
} from './content-items.packs';
import type { ClaimResult, UploadClaimsRepository } from './content-items.claims.repository';
import type { ContentItemRecord, ContentItemsRepository } from './content-items.repository';
import type { ContentItem, RequirementsNotice, SchemaNotice, UploadResult } from './content-items.types';
import type { UploadFields } from './content-items.validation';

const ZIP_MAGIC = [0x50, 0x4b];
const ZIP_SIGNATURES = [
  [0x03, 0x04],
  [0x05, 0x06],
];
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (head: Uint8Array, magic: number[]): boolean => magic.every((byte, i) => head[i] === byte);
const isZip = (head: Uint8Array): boolean =>
  startsWith(head, ZIP_MAGIC) && ZIP_SIGNATURES.some(([a, b]) => head[2] === a && head[3] === b);

export interface UploadFiles {
  file?: UploadedFile | undefined;
  icon?: UploadedFile | undefined;
}

export interface Tile {
  engineSlug: string;
  bookSlug: string;
  langCode: string;
}

export interface UploadServiceDeps {
  repository: Pick<ContentItemsRepository, 'insert' | 'nextVersion' | 'findById'>;
  claims: UploadClaimsRepository;
  objects: Pick<ObjectStore, 'putFile' | 'delete'>;
  engines: Pick<
    EnginesRepository,
    'findBySlug' | 'findEngineSlugReservations' | 'findCoreSlugReservations' | 'findCores' | 'upsertEngine' | 'upsertCore'
  >;
  /** Supplied by the languages feature. */
  languageExists: (code: string) => Promise<boolean>;
  /** The public content store: extracted packs and icons (spec 028). */
  contentObjects: Pick<ObjectStore, 'putStream' | 'putBytes' | 'delete'>;
  logger: Pick<Logger, 'info' | 'warn' | 'debug'>;
  /** At most 2 extractions at once in this process; later uploads wait their turn (FR-018). */
  extractionTurns: Semaphore;
  /** `PACK_MAX_FILES` / `PACK_MAX_BYTES` (default 2000 files, 300 MiB). */
  packLimits?: PackLimits;
  /** Fires when the server starts shutting down: a running extraction stops and cleans up (FR-017). */
  shutdownSignal?: AbortSignal | undefined;
  present: (row: ContentItemRecord) => Promise<ContentItem>;
  /**
   * POC (CLT-129): reads an engine or book ZIP's asset-requirements.json while the upload is still in its temporary
   * file, before the store may move it (finding 7), and returns what to do once the upload is recorded: save it. The
   * upload's answer carries what became of it (finding 9). Neither step throws (wired in app.ts).
   */
  readPackage?: (pkg: PackageUpload) => Promise<() => Promise<RequirementsNotice>>;
  /**
   * Git Issue #119: reads an engine ZIP's content-schema.json at the same moment, and returns what to do once the upload
   * is recorded: keep it as the linked app's proposal. Neither step throws (wired in app.ts).
   */
  readSchema?: (pkg: PackageUpload) => Promise<() => Promise<SchemaNotice>>;
  now?: () => Date;
  generateId?: () => string;
}

/** An engine or book ZIP being uploaded, still in its temporary file. */
export interface PackageUpload {
  kind: 'engine' | 'core';
  engineSlug: string;
  bookSlug: string;
  /** The id the upload's version will have (Git Issue #119: a schema proposal names it). */
  itemId: string;
  zipPath: string;
  uploadedBy: string;
}

/** An Idempotency-Key claimed for one request. */
export interface UploadClaim {
  key: string;
  owner: string;
  result: ClaimResult;
}

export interface UploadService {
  /**
   * Claims an Idempotency-Key for one uploader before the body is read. Keys are scoped per uploader, so one
   * user's key can never replay another user's item. A `pending` result means another request holds it.
   */
  begin: (key: string, uploaderEmail: string) => Promise<UploadClaim>;
  /** Frees a claim when the request fails before `upload` runs (e.g. a malformed body). */
  abandon: (claim: UploadClaim) => Promise<void>;
  /**
   * Validates, stores and records an upload, or replays the one recorded for `claim`. Deletes anything
   * it stored and releases the claim when it fails.
   */
  upload: (fields: UploadFields, files: UploadFiles, uploader: CurrentUser, claim?: UploadClaim) => Promise<UploadResult>;
}

/** What an Idempotency-Key is bound to: the kind and target of the upload. */
const fingerprintOf = (fields: UploadFields): string =>
  [
    fields.kind,
    fields.engineSlug,
    fields.kind === 'engine' ? '' : (fields.bookSlug ?? ''),
    fields.kind === 'lang' ? fields.langCode : '',
  ].join('|');

/** A validated upload: its tile, and the settings change to apply once the first fence has passed. */
interface Prepared {
  tile: Tile;
  apply: () => Promise<void>;
}

const noSideEffects = (): Promise<void> => Promise.resolve();

/** Physical ZIP token used in file names and storage keys (POC naming). */
const token = (kind: ContentItemRecord['kind'], bookSlug: string, langCode: string): string =>
  kind === 'engine' ? 'core' : kind === 'core' ? `book-${bookSlug}` : `lang-${langCode}`;

/** Pack domain errors become HTTP errors with the editor's message (research R15); anything else passes through. */
const toHttpError = (error: unknown): unknown => {
  if (error instanceof PackEntryError) return new BadRequestError(error.message);
  if (error instanceof PackConflictError) return new ConflictError(error.message);
  if (error instanceof PackStoreError || error instanceof PackAbortedError) return new ServiceUnavailableError(error.message);
  return error;
};

export function createUploadService({
  repository,
  objects,
  claims,
  engines,
  languageExists,
  contentObjects,
  logger,
  extractionTurns,
  packLimits = DEFAULT_PACK_LIMITS,
  shutdownSignal,
  present,
  readPackage,
  readSchema,
  now = () => new Date(),
  generateId = randomUUID,
}: UploadServiceDeps): UploadService {
  const validator = createV2Validator();
  const requireReservedEngine = async (slug: string) => {
    const reserved = (await engines.findEngineSlugReservations()).some((r) => r.slug === slug);
    if (!reserved) throw new BadRequestError(`Unknown engine slug "${slug}". Reserve it before uploading`);
    return engines.findBySlug(slug);
  };

  const requireInitializedEngine = async (slug: string) => {
    const engine = await requireReservedEngine(slug);
    if (!engine) throw new BadRequestError(`Engine "${slug}" is reserved but not initialized. Upload its engine ZIP first`);
    return engine;
  };

  const requireReservedCore = async (engineSlug: string, bookSlug: string): Promise<void> => {
    const reserved = (await engines.findCoreSlugReservations(engineSlug)).some((r) => r.slug === bookSlug);
    if (!reserved) {
      throw new BadRequestError(`Unknown core slug "${bookSlug}" for engine "${engineSlug}". Reserve it before uploading`);
    }
  };

  /** Checks a lang upload's targets; returns the tile it belongs to. */
  const checkLang = async (fields: Extract<UploadFields, { kind: 'lang' }>): Promise<Tile> => {
    if (!(await languageExists(fields.langCode))) {
      throw new BadRequestError(`Unknown language code "${fields.langCode}". Add it in the Languages tab first`);
    }
    const engine = await requireInitializedEngine(fields.engineSlug);
    const bookSlug = fields.bookSlug ?? '';
    if (engine.hasCoreLevel) {
      if (!bookSlug) {
        throw new BadRequestError(`Engine "${fields.engineSlug}" requires a reserved core slug for language uploads`);
      }
      await requireReservedCore(fields.engineSlug, bookSlug);
    } else if (bookSlug) {
      throw new BadRequestError(`Engine "${fields.engineSlug}" does not use a core slug`);
    }
    return { engineSlug: fields.engineSlug, bookSlug, langCode: fields.langCode };
  };

  const checkFiles = (fields: UploadFields, files: UploadFiles): UploadedFile => {
    const { file, icon } = files;
    if (!file) throw new BadRequestError('Missing file: attach the ZIP as the "file" field');
    if (!isZip(file.head)) throw new BadRequestError('The uploaded file is not a ZIP archive');
    if (icon) {
      if (fields.kind !== 'lang') throw new BadRequestError('Only language packs have an icon');
      if (!startsWith(icon.head, PNG_MAGIC)) throw new BadRequestError('The icon is not a PNG image');
    } else if (fields.kind === 'lang') {
      // Spec 029 Q6: an app without an icon is not published, so a new language version without one would hide it.
      throw new BadRequestError('A language pack needs its icon. Attach a PNG as the "icon" field.');
    }
    return file;
  };

  /**
   * Engine upload: the first one creates the engine; later ones may reconfigure it (editors only). Validation
   * happens now; the settings change is returned as `apply` and runs only after the first fence.
   */
  const prepareEngine = async (fields: Extract<UploadFields, { kind: 'engine' }>, uploader: CurrentUser): Promise<Prepared> => {
    const existing = await requireReservedEngine(fields.engineSlug);
    const settings = {
      title: fields.title,
      urlTemplate: fields.urlTemplate,
      userType: fields.userType,
      hasCoreLevel: fields.hasCoreLevel === undefined ? undefined : fields.hasCoreLevel === 'true',
      orientation: fields.orientation,
    };
    const sentSettings = Object.values(settings).some((value) => value !== undefined);
    if (existing && sentSettings && uploader.role === 'contributor') {
      throw new ForbiddenError('Contributors cannot modify engine configuration');
    }
    const tile = { engineSlug: fields.engineSlug, bookSlug: '', langCode: '' };
    if (!existing) {
      const { title, urlTemplate } = settings;
      if (!title || !urlTemplate) {
        throw new BadRequestError('A new engine requires title and urlTemplate (use {lang} and optional {book})');
      }
      return {
        tile,
        apply: async () => {
          await engines.upsertEngine({
            slug: fields.engineSlug,
            title,
            urlTemplate,
            userType: settings.userType ?? 'child',
            hasCoreLevel: settings.hasCoreLevel ?? false,
            orientation: settings.orientation ?? 'portrait',
            cacheable: true,
            createdAt: now(),
          });
        },
      };
    }
    if (!sentSettings) return { tile, apply: noSideEffects };
    return {
      tile,
      apply: async () => {
        await engines.upsertEngine({
          ...existing,
          title: settings.title ?? existing.title,
          urlTemplate: settings.urlTemplate ?? existing.urlTemplate,
          userType: settings.userType ?? existing.userType,
          hasCoreLevel: settings.hasCoreLevel ?? existing.hasCoreLevel,
          orientation: settings.orientation ?? existing.orientation,
        });
      },
    };
  };

  /** Book (core) upload: needs an initialized core-level engine and a reserved core slug. Side effect deferred. */
  const prepareCore = async (fields: Extract<UploadFields, { kind: 'core' }>, uploader: CurrentUser): Promise<Prepared> => {
    const engine = await requireInitializedEngine(fields.engineSlug);
    if (!engine.hasCoreLevel) throw new BadRequestError(`Engine "${fields.engineSlug}" does not use a core content level`);
    await requireReservedCore(fields.engineSlug, fields.bookSlug);
    const existing = (await engines.findCores(fields.engineSlug)).find((c) => c.slug === fields.bookSlug);
    const tile = { engineSlug: fields.engineSlug, bookSlug: fields.bookSlug, langCode: '' };
    if (existing && uploader.role === 'contributor') {
      if (fields.bookTitle && fields.bookTitle !== existing.title) {
        throw new ForbiddenError("Contributors cannot change an existing book's title");
      }
      return { tile, apply: noSideEffects };
    }
    if (existing && !fields.bookTitle) return { tile, apply: noSideEffects };
    return {
      tile,
      apply: async () => {
        await engines.upsertCore({
          engineSlug: fields.engineSlug,
          slug: fields.bookSlug,
          title: fields.bookTitle ?? existing?.title ?? fields.bookSlug,
          createdAt: existing?.createdAt ?? now(),
        });
      },
    };
  };

  /**
   * Write-boundary fence: a stale-claim takeover (after 15 minutes) hands the key to a retry. The original
   * request must then store nothing, or the tile would get a duplicate version.
   */
  const fenceFor = (claim: UploadClaim | undefined) => async (): Promise<void> => {
    if (claim && !(await claims.holds(claim.key, claim.owner))) {
      throw new ConflictError('This upload took too long and its Idempotency-Key was taken over by a retry');
    }
  };

  /**
   * A write to the private uploads store; its failure is a 503 with an editor message (QA D6), never a bare 500. The
   * caller's clean-up still removes what the upload wrote.
   */
  const storePrivate = async (key: string, path: string, contentType: string, message: string): Promise<void> => {
    try {
      await objects.putFile(key, path, contentType);
    } catch (error: unknown) {
      logger.warn('could not store an upload in the uploads store', {
        key,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new ServiceUnavailableError(message);
    }
  };

  const store = async (
    fields: UploadFields,
    files: UploadFiles,
    uploader: CurrentUser,
    fence: () => Promise<void>,
  ): Promise<UploadResult> => {
    const file = checkFiles(fields, files);
    const kind = fields.kind;
    const { tile, apply } =
      fields.kind === 'engine'
        ? await prepareEngine(fields, uploader)
        : fields.kind === 'core'
          ? await prepareCore(fields, uploader)
          : { tile: await checkLang(fields), apply: noSideEffects };

    const id = generateId();
    // POC (CLT-129): read the ZIP's requirements file now, while the upload is still in its temporary file (the store
    // may move it); it is saved once the upload is recorded. Git Issue #119: an engine ZIP's schema file likewise.
    const pkg = kind === 'lang' ? undefined : { kind, engineSlug: tile.engineSlug, bookSlug: tile.bookSlug, itemId: id, zipPath: file.path, uploadedBy: uploader.email };
    const saveRequirements = pkg === undefined || readPackage === undefined ? undefined : await readPackage(pkg);
    const saveSchema = pkg?.kind !== 'engine' || readSchema === undefined ? undefined : await readSchema(pkg);

    // First fence: before allocating a version, so a taken-over upload leaves no gap in the version numbers.
    await fence();
    const version = await repository.nextVersion({ kind, ...tile });
    const name = `${tile.engineSlug}-${kind === 'lang' && tile.bookSlug ? `${tile.bookSlug}-` : ''}${token(kind, tile.bookSlug, tile.langCode)}`;
    const storageKey = `zips/${name}-v${String(version)}-${id.slice(-8)}.zip`;
    const iconStorageKey = files.icon
      ? `icons/${tile.engineSlug}__${tile.bookSlug || '_'}__${tile.langCode}-v${String(version)}-${id.slice(-8)}.png`
      : null;

    // Only the writes are undone on failure: once the row exists, its files must stay. Content keys are recorded
    // before their write starts; a key refused as "already exists" belongs to someone else and is never deleted.
    const stored: string[] = [];
    const contentKeys: string[] = [];
    let row: ContentItemRecord;
    try {
      // The pack is read from the temporary file before the private ZIP write, which may move that file.
      const pack = await extractionTurns.run(async (): Promise<ExtractedPack> => {
        await fence();
        return extractPack(
          { zipPath: file.path, itemId: id, version, store: contentObjects, limits: packLimits, signal: shutdownSignal },
          { logger, validator },
        );
      });
      contentKeys.push(...pack.keys);
      logger.info('pack extracted', {
        itemId: id,
        durationMs: pack.durationMs,
        files: pack.manifest.files.length,
        bytes: pack.manifest.totalBytes,
        skippedEmpty: pack.skippedEmpty.length,
      });
      let icon: { size: number; sha256: string } | undefined;
      if (files.icon) {
        const key = contentIconPath(id);
        contentKeys.push(key);
        try {
          icon = await storePackIcon({ iconPath: files.icon.path, itemId: id, store: contentObjects });
        } catch (error: unknown) {
          if (error instanceof PackConflictError) contentKeys.pop();
          throw error;
        }
      }
      const zipSha256 = await sha256OfFile(file.path);
      await storePrivate(storageKey, file.path, 'application/zip', 'Could not store the uploaded ZIP. Nothing was kept; try again.');
      stored.push(storageKey);
      if (files.icon && iconStorageKey) {
        await storePrivate(iconStorageKey, files.icon.path, 'image/png', 'Could not store the uploaded icon. Nothing was kept; try again.');
        stored.push(iconStorageKey);
      }
      await fence();
      // Engine/book settings are applied only after the last fence and after every blob write, so a
      // taken-over or failed upload changes no settings. (Atomic with the insert only once B-LATER-1 lands.)
      await apply();
      row = await repository.insert({
        id,
        kind,
        ...tile,
        version,
        status: 'development',
        filename: file.originalName || `${name}.zip`,
        size: file.size,
        storageKey,
        iconStorageKey,
        versionNotes: fields.versionNotes,
        uploadedBy: uploader.email,
        promotedBy: null,
        promotedAt: null,
        demotedBy: null,
        demotedAt: null,
        lastPromotedBy: null,
        lastPromotedAt: null,
        createdAt: now(),
        packBytes: pack.manifest.totalBytes,
        packFileCount: pack.manifest.files.length,
        iconBytes: icon?.size ?? null,
        iconSha256: icon?.sha256 ?? null,
        sha256: zipSha256,
        uploadedRole: uploader.role,
      });
    } catch (error: unknown) {
      await Promise.all([
        deleteKeys(contentObjects, contentKeys, { first: packManifestPath(id), logger }),
        ...stored.map((key) => objects.delete(key).catch(() => undefined)),
      ]);
      throw toHttpError(error);
    }
    // Spec 028 (AC12): an upload no longer touches the manifests (no all-development reconcile, no rebuild, no
    // auto-add); new uploads reach devices through Publish (CLT-209). `autoAddedTo` stays in the answer, always null.
    // CLT-129: the ZIP's requirements file, read before the pack was extracted and the ZIP stored, is saved now.
    const requirements = saveRequirements === undefined ? null : await saveRequirements();
    const schema = saveSchema === undefined ? null : await saveSchema();
    return { item: await present(row), autoAddedTo: null, deduped: false, requirements, schema };
  };

  const replay = async (done: Extract<ClaimResult, { status: 'done' }>, fields: UploadFields): Promise<UploadResult> => {
    if (done.fingerprint !== fingerprintOf(fields)) {
      throw new ConflictError('This Idempotency-Key was already used for a different upload');
    }
    const row = await repository.findById(done.itemId);
    if (!row) throw new ConflictError('The upload recorded for this Idempotency-Key no longer exists');
    return { item: await present(row), autoAddedTo: null, deduped: true, requirements: null, schema: null };
  };

  return {
    begin: async (key, uploaderEmail) => {
      const owner = generateId();
      // NUL cannot appear in an email or a key (visible ASCII), so the scope cannot be forged.
      const scoped = `${uploaderEmail}\u0000${key}`;
      return { key: scoped, owner, result: await claims.claim(scoped, owner, now()) };
    },

    abandon: async (claim) => {
      if (claim.result.status === 'claimed') await claims.release(claim.key, claim.owner);
    },

    upload: async (fields, files, uploader, claim) => {
      if (claim?.result.status === 'done') return replay(claim.result, fields);
      if (claim?.result.status === 'pending') throw new ConflictError('An upload with this Idempotency-Key is in progress');
      try {
        const result = await store(fields, files, uploader, fenceFor(claim));
        if (claim && !(await claims.complete(claim.key, claim.owner, result.item.id, fingerprintOf(fields)))) {
          // Only possible if a takeover slipped in after the fenced insert; the item stays but is never replayed.
          throw new ConflictError('This upload finished after its Idempotency-Key was taken over by a retry');
        }
        return result;
      } catch (error: unknown) {
        if (claim) await claims.release(claim.key, claim.owner);
        throw error;
      }
    },
  };
}
