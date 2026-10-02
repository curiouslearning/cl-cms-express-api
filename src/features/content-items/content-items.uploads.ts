import { randomUUID } from 'node:crypto';
import type { EnginesRepository } from '@/features/engines';
import type { CurrentUser } from '@/shared/auth/auth';
import { BadRequestError } from '@/shared/http/errors';
import type { UploadedFile } from '@/shared/http/multipart';
import type { ObjectStore } from '@/shared/storage/object-store';
import type { ContentItemRecord, ContentItemsRepository } from './content-items.repository';
import type { ContentItem, UploadResult } from './content-items.types';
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
  repository: Pick<ContentItemsRepository, 'insert' | 'nextVersion'>;
  objects: Pick<ObjectStore, 'putFile' | 'delete'>;
  engines: Pick<EnginesRepository, 'findBySlug' | 'findEngineSlugReservations' | 'findCoreSlugReservations'>;
  /** Supplied by the languages feature. */
  languageExists: (code: string) => Promise<boolean>;
  /** Reconciles all-development and schedules a rebuild (wired in app.ts). */
  onContentChange: (reason: string) => Promise<void>;
  /** Adds a language tile to the uploader's auto-add manifest; returns its id, or null. Never throws. */
  autoAdd?: (uploaderEmail: string, tile: Tile) => Promise<string | null>;
  present: (row: ContentItemRecord) => Promise<ContentItem>;
  now?: () => Date;
  generateId?: () => string;
}

export interface UploadService {
  /** Validates, stores and records an upload. Deletes anything it stored when it fails. */
  upload: (fields: UploadFields, files: UploadFiles, uploader: CurrentUser) => Promise<UploadResult>;
}

/** Physical ZIP token used in file names and storage keys (POC naming). */
const token = (kind: ContentItemRecord['kind'], bookSlug: string, langCode: string): string =>
  kind === 'engine' ? 'core' : kind === 'core' ? `book-${bookSlug}` : `lang-${langCode}`;

export function createUploadService({
  repository,
  objects,
  engines,
  languageExists,
  onContentChange,
  autoAdd = () => Promise.resolve(null),
  present,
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

  return {
    upload: async (fields, files, uploader) => {
      const file = checkFiles(fields, files);
      if (fields.kind !== 'lang') {
        throw new BadRequestError(`Uploading "${fields.kind}" ZIPs is not available yet`);
      }
      const tile = await checkLang(fields);

      const id = generateId();
      const version = await repository.nextVersion({ kind: 'lang', ...tile });
      const name = `${tile.engineSlug}-${tile.bookSlug ? `${tile.bookSlug}-` : ''}${token('lang', tile.bookSlug, tile.langCode)}`;
      const storageKey = `zips/${name}-v${String(version)}-${id.slice(-8)}.zip`;
      const iconStorageKey = files.icon
        ? `icons/${tile.engineSlug}__${tile.bookSlug || '_'}__${tile.langCode}-v${String(version)}-${id.slice(-8)}.png`
        : null;

      // Only the writes are undone on failure: once the row exists, its files must stay.
      const stored: string[] = [];
      let row: ContentItemRecord;
      try {
        await objects.putFile(storageKey, file.path, 'application/zip');
        stored.push(storageKey);
        if (files.icon && iconStorageKey) {
          await objects.putFile(iconStorageKey, files.icon.path, 'image/png');
          stored.push(iconStorageKey);
        }
        row = await repository.insert({
          id,
          kind: 'lang',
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
      await onContentChange('language pack uploaded');
      const autoAddedTo = await autoAdd(uploader.email, tile);
      return { item: await present(row), autoAddedTo, deduped: false };
    },
  };
}
