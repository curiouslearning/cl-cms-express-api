import { randomUUID } from 'node:crypto';
import type { EnginesRepository } from '@/features/engines';
import type { CurrentUser } from '@/shared/auth/auth';
import { BadRequestError, ConflictError, ForbiddenError } from '@/shared/http/errors';
import type { UploadedFile } from '@/shared/http/multipart';
import type { ObjectStore } from '@/shared/storage/object-store';
import type { ClaimResult, UploadClaimsRepository } from './content-items.claims.repository';
import type { ContentItemRecord, ContentItemsRepository } from './content-items.repository';
import type { ContentItem, RequirementsNotice, UploadResult } from './content-items.types';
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
  /** Reconciles all-development and schedules a rebuild (wired in app.ts). */
  onContentChange: (reason: string) => Promise<void>;
  /** Adds a language tile to the uploader's auto-add manifest; returns its id, or null. Never throws. */
  autoAdd?: (uploaderEmail: string, tile: Tile) => Promise<string | null>;
  present: (row: ContentItemRecord) => Promise<ContentItem>;
  /**
   * POC (CLT-129): reads an engine or book ZIP's asset-requirements.json while the upload is still in its temporary
   * file, before the store may move it (finding 7), and returns what to do once the upload is recorded: save it. The
   * upload's answer carries what became of it (finding 9). Neither step throws (wired in app.ts).
   */
  readPackage?: (pkg: PackageUpload) => Promise<() => Promise<RequirementsNotice>>;
  now?: () => Date;
  generateId?: () => string;
}

/** An engine or book ZIP being uploaded, still in its temporary file. */
export interface PackageUpload {
  kind: 'engine' | 'core';
  engineSlug: string;
  bookSlug: string;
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

export function createUploadService({
  repository,
  objects,
  claims,
  engines,
  languageExists,
  onContentChange,
  autoAdd = () => Promise.resolve(null),
  present,
  readPackage,
  now = () => new Date(),
  generateId = randomUUID,
}: UploadServiceDeps): UploadService {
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

  const REASONS: Record<ContentItemRecord['kind'], string> = {
    engine: 'engine uploaded',
    core: 'core uploaded',
    lang: 'language pack uploaded',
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

    // POC (CLT-129): read the ZIP's requirements file now, while the upload is still in its temporary file (the store
    // may move it); it is saved once the upload is recorded.
    const saveRequirements =
      kind === 'lang' || readPackage === undefined
        ? undefined
        : await readPackage({ kind, engineSlug: tile.engineSlug, bookSlug: tile.bookSlug, zipPath: file.path, uploadedBy: uploader.email });

    const id = generateId();
    // First fence: before allocating a version, so a taken-over upload leaves no gap in the version numbers.
    await fence();
    const version = await repository.nextVersion({ kind, ...tile });
    const name = `${tile.engineSlug}-${kind === 'lang' && tile.bookSlug ? `${tile.bookSlug}-` : ''}${token(kind, tile.bookSlug, tile.langCode)}`;
    const storageKey = `zips/${name}-v${String(version)}-${id.slice(-8)}.zip`;
    const iconStorageKey = files.icon
      ? `icons/${tile.engineSlug}__${tile.bookSlug || '_'}__${tile.langCode}-v${String(version)}-${id.slice(-8)}.png`
      : null;

    // Only the writes are undone on failure: once the row exists, its files must stay.
    const stored: string[] = [];
    let row: ContentItemRecord;
    try {
      await fence();
      await objects.putFile(storageKey, file.path, 'application/zip');
      stored.push(storageKey);
      if (files.icon && iconStorageKey) {
        await objects.putFile(iconStorageKey, files.icon.path, 'image/png');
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
      });
    } catch (error: unknown) {
      await Promise.all(stored.map((key) => objects.delete(key).catch(() => undefined)));
      throw error;
    }
    await onContentChange(REASONS[kind]);
    const requirements = saveRequirements === undefined ? null : await saveRequirements();
    const autoAddedTo = kind === 'lang' ? await autoAdd(uploader.email, tile) : null;
    return { item: await present(row), autoAddedTo, deduped: false, requirements };
  };

  const replay = async (done: Extract<ClaimResult, { status: 'done' }>, fields: UploadFields): Promise<UploadResult> => {
    if (done.fingerprint !== fingerprintOf(fields)) {
      throw new ConflictError('This Idempotency-Key was already used for a different upload');
    }
    const row = await repository.findById(done.itemId);
    if (!row) throw new ConflictError('The upload recorded for this Idempotency-Key no longer exists');
    return { item: await present(row), autoAddedTo: null, deduped: true, requirements: null };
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
