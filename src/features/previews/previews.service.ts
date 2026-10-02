import { randomBytes } from 'node:crypto';
import { activeItems, logicalKey, type Channel, type ContentItemsRepository } from '@/features/content-items';
import type { EnginesRepository, Orientation } from '@/features/engines';
import type { LanguagesRepository } from '@/features/languages';
import { BadRequestError, ConflictError, NotFoundError } from '@/shared/http/errors';
import type { ObjectStore } from '@/shared/storage/object-store';
import { createPackageCache, extractPackage, type ExtractedPackage, type ExtractLimits } from './previews.extract';
import type { PreviewRecord, PreviewsRepository, PreviewZip } from './previews.repository';
import type { Preview } from './previews.types';

/** How long a preview URL works. */
export const PREVIEW_TTL_MS = 30 * 60 * 1000;

const ORIENTATIONS: readonly Orientation[] = ['portrait', 'landscape', 'auto'];

/**
 * The query string a game is started with, derived from the engine's URL template the same way the
 * device manifest does (POC `resolvePreviewForLangItem`): `{lang}`/`{book}` filled, then `.search`.
 */
export function entryQueryFor(urlTemplate: string, langCode: string, bookSlug: string): string {
  const filled = urlTemplate.replace('{lang}', langCode).replace('{book}', bookSlug);
  try {
    return new URL(filled).search;
  } catch {
    const at = filled.indexOf('?');
    return at >= 0 ? filled.slice(at) : '';
  }
}

export interface PreviewsService {
  create: (itemId: string, channel: Channel) => Promise<Preview>;
  /** The live preview behind a token, or undefined when unknown or expired. */
  find: (token: string) => Promise<PreviewRecord | undefined>;
  /** The extracted package of a live preview (404 when unknown or expired, 409 when it cannot be previewed). */
  open: (token: string) => Promise<ExtractedPackage>;
}

export interface PreviewsServiceDeps {
  repository: PreviewsRepository;
  contentItems: Pick<ContentItemsRepository, 'findById' | 'findAll'>;
  engines: Pick<EnginesRepository, 'findBySlug' | 'findCores'>;
  languages: Pick<LanguagesRepository, 'findByCode'>;
  objects: Pick<ObjectStore, 'get'>;
  extractLimits?: ExtractLimits;
  now?: () => Date;
  /** At least 128 bits of randomness; base64url. */
  generateToken?: () => string;
}

export function createPreviewsService({
  repository,
  contentItems,
  engines,
  languages,
  objects,
  extractLimits,
  now = () => new Date(),
  generateToken = () => randomBytes(32).toString('base64url'),
}: PreviewsServiceDeps): PreviewsService {
  const cache = createPackageCache();

  return {
    open: async (token) => {
      const preview = await repository.findByToken(token, now());
      if (!preview) throw new NotFoundError('This preview does not exist or has expired');
      const cached = cache.get(preview.cacheKey);
      if (cached) return cached;
      const zips = await Promise.all(
        preview.zips.map(async (zip) => {
          const object = await objects.get(zip.storageKey);
          if (!object) throw new ConflictError(`The ${zip.name} ZIP of this preview is missing from storage`);
          return object.bytes;
        }),
      );
      const extracted = extractPackage(zips, extractLimits);
      if (extracted.indexPath === null) throw new ConflictError('This package has no index.html, so it cannot be previewed');
      cache.set(preview.cacheKey, extracted);
      return extracted;
    },

    create: async (itemId, channel) => {
      const item = await contentItems.findById(itemId);
      if (!item) throw new NotFoundError(`Content item ${itemId} not found`);
      if (item.kind !== 'lang') throw new BadRequestError('Preview is only available for language packs');
      const engine = await engines.findBySlug(item.engineSlug);
      if (!engine) throw new ConflictError(`Engine "${item.engineSlug}" is not initialized`);

      // Engine and book come from the channel's active versions; the language is the item clicked.
      const active = activeItems(await contentItems.findAll({ engineSlug: item.engineSlug }), channel);
      const runtime = active.get(logicalKey({ kind: 'engine', engineSlug: item.engineSlug, bookSlug: '', langCode: '' }));
      if (!runtime) {
        throw new ConflictError(`No engine runtime for "${engine.title}" on the ${channel} channel. Upload an engine ZIP first`);
      }
      const zips: PreviewZip[] = [
        { name: 'core', itemId: runtime.id, version: runtime.version, size: runtime.size, storageKey: runtime.storageKey },
      ];
      let bookTitle: string | null = null;
      if (engine.hasCoreLevel) {
        const book = active.get(logicalKey({ kind: 'core', engineSlug: item.engineSlug, bookSlug: item.bookSlug, langCode: '' }));
        if (!book) {
          throw new ConflictError(`No core pack "${item.bookSlug || '(none)'}" on the ${channel} channel. Upload a core ZIP first`);
        }
        zips.push({ name: `book-${item.bookSlug}`, itemId: book.id, version: book.version, size: book.size, storageKey: book.storageKey });
        bookTitle = (await engines.findCores(item.engineSlug)).find((c) => c.slug === item.bookSlug)?.title ?? item.bookSlug;
      }
      zips.push({ name: `lang-${item.langCode}`, itemId: item.id, version: item.version, size: item.size, storageKey: item.storageKey });

      const language = (await languages.findByCode(item.langCode))?.displayName ?? item.langCode;
      const createdAt = now();
      const row = await repository.insert({
        token: generateToken(),
        itemId: item.id,
        channel,
        zips,
        cacheKey: zips.map((z) => `${z.itemId}.${String(z.version)}`).join('__'),
        createdAt,
        expiresAt: new Date(createdAt.getTime() + PREVIEW_TTL_MS),
      });
      const entryQuery = entryQueryFor(engine.urlTemplate, item.langCode, item.bookSlug);
      return {
        token: row.token,
        title: [engine.title, bookTitle, language].filter((part) => part !== null).join(' — '),
        engineTitle: engine.title,
        bookSlug: item.bookSlug || null,
        langCode: item.langCode,
        channel,
        orientation: ORIENTATIONS.includes(engine.orientation) ? engine.orientation : 'portrait',
        entryQuery,
        entryUrl: `/api/previews/${row.token}/${entryQuery}`,
        expiresAt: row.expiresAt.toISOString(),
        zips: zips.map(({ name, size }) => ({ name, size })),
      };
    },

    find: (token) => repository.findByToken(token, now()),
  };
}
