import { randomBytes } from 'node:crypto';
import { activeItems, logicalKey, type Channel, type ContentItemsRepository } from '@/features/content-items';
import type { EnginesRepository, Orientation } from '@/features/engines';
import type { ChosenPack, LanguageApp } from '@/features/language-apps';
import type { LanguagesRepository } from '@/features/languages';
import { BadRequestError, ConflictError, NotFoundError } from '@/shared/http/errors';
import type { ObjectStore } from '@/shared/storage/object-store';
import { createPackageCache, extractPackage, type ExtractedPackage, type ExtractLimits } from './previews.extract';
import type { PreviewRecord, PreviewsRepository, PreviewZip } from './previews.repository';
import type { DraftContent, DraftPreview, Preview } from './previews.types';

/** Where a draft preview answers its gameplay document (Git Issue #57); it hides a file of that name in the packs. */
export const DRAFT_CONTENT_FILE = 'cms-draft/content.json';

/** How a refusal names the part of a game that has no pack. */
const PART_NAMES: Record<ChosenPack['kind'], string> = { engine: 'engine pack', core: "book's pack", lang: 'language pack' };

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

/** A gameplay document as the game gets it, with the schema version it follows. */
export interface DraftDocument {
  document: Record<string, unknown>;
  schemaVersion: string | null;
}

/** What a draft preview reads of other features (Git Issue #57, wired in src/app.ts). */
export interface DraftPorts {
  /** The language's apps with the packs Publish ships (the language manifest's pins). */
  apps: (langCode: string) => Promise<LanguageApp[]>;
  /** The gameplay documents a game can play in a language, by name. */
  contents: (engineSlug: string, langCode: string) => Promise<DraftContent[]>;
  /** One of them with the library as it is now; throws the API error when it cannot be resolved. */
  document: (contentId: string) => Promise<DraftDocument>;
}

export interface CreateDraftInput {
  langCode: string;
  appKey: string;
  /** The gameplay document to play; without it, the first by name whose references resolve. */
  contentId?: string | undefined;
}

export interface PreviewsService {
  create: (itemId: string, channel: Channel) => Promise<Preview>;
  /**
   * A game of a language with the library as it is now (Git Issue #57). 404 unknown language, app or document; 409 a
   * part without a pack, or no gameplay document; `ports.document`'s error when its references do not resolve.
   */
  createDraft: (input: CreateDraftInput) => Promise<DraftPreview>;
  /**
   * The gameplay document of a live draft preview, worked out now; undefined for the preview of an uploaded pack; 404
   * when the token is unknown or expired.
   */
  draftDocument: (token: string) => Promise<DraftDocument | undefined>;
  /** The live preview behind a token, or undefined when unknown or expired. */
  find: (token: string) => Promise<PreviewRecord | undefined>;
  /**
   * The extracted package of a live preview (404 when unknown or expired, 409 when it cannot be previewed), and whether
   * it is a draft preview.
   */
  open: (token: string) => Promise<ExtractedPackage & { draft: boolean }>;
}

export interface PreviewsServiceDeps {
  repository: PreviewsRepository;
  contentItems: Pick<ContentItemsRepository, 'findById' | 'findAll'>;
  engines: Pick<EnginesRepository, 'findBySlug' | 'findCores'>;
  languages: Pick<LanguagesRepository, 'findByCode'>;
  objects: Pick<ObjectStore, 'get'>;
  drafts: DraftPorts;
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
  drafts,
  extractLimits,
  now = () => new Date(),
  generateToken = () => randomBytes(32).toString('base64url'),
}: PreviewsServiceDeps): PreviewsService {
  const cache = createPackageCache();

  const live = async (token: string): Promise<PreviewRecord> => {
    const preview = await repository.findByToken(token, now());
    if (!preview) throw new NotFoundError('This preview does not exist or has expired');
    return preview;
  };

  /** Stores a preview of `zips` under a new token, for `PREVIEW_TTL_MS`. */
  const store = (itemId: string, channel: PreviewRecord['channel'], zips: PreviewZip[]): Promise<PreviewRecord> => {
    const createdAt = now();
    return repository.insert({
      token: generateToken(),
      itemId,
      channel,
      zips,
      cacheKey: zips.map((z) => `${z.itemId}.${String(z.version)}`).join('__'),
      createdAt,
      expiresAt: new Date(createdAt.getTime() + PREVIEW_TTL_MS),
    });
  };

  return {
    open: async (token) => {
      const preview = await live(token);
      const draft = preview.channel === 'draft';
      const cached = cache.get(preview.cacheKey);
      if (cached) return { ...cached, draft };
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
      return { ...extracted, draft };
    },

    draftDocument: async (token) => {
      const preview = await live(token);
      return preview.channel === 'draft' ? drafts.document(preview.itemId) : undefined;
    },

    createDraft: async ({ langCode, appKey, contentId }) => {
      const language = await languages.findByCode(langCode);
      if (!language) throw new NotFoundError(`Unknown language "${langCode}"`);
      const app = (await drafts.apps(langCode)).find((entry) => entry.appKey === appKey);
      if (!app) throw new NotFoundError(`Language ${langCode} has no app ${appKey}`);

      const zips: PreviewZip[] = [];
      const kinds: ChosenPack['kind'][] = app.bookSlug === null ? ['engine', 'lang'] : ['engine', 'core', 'lang'];
      for (const kind of kinds) {
        const pack = app.packs.find((entry) => entry.kind === kind);
        const item = pack && (await contentItems.findById(pack.id));
        if (!item) throw new ConflictError(`${app.title} cannot be played: its ${PART_NAMES[kind]} is missing`);
        const name = { engine: 'core', core: `book-${app.bookSlug ?? ''}`, lang: `lang-${langCode}` }[kind];
        zips.push({ name, itemId: item.id, version: item.version, size: item.size, storageKey: item.storageKey });
      }
      const engine = await engines.findBySlug(app.engineSlug);
      if (!engine) throw new ConflictError(`Engine "${app.engineSlug}" is not initialized`);

      const contents = await drafts.contents(app.engineSlug, langCode);
      if (contents.length === 0) {
        throw new ConflictError(
          `${app.title} has no gameplay data in the CMS for ${language.displayName}, so nothing from the library would show in it`,
        );
      }
      // Refused now, with the reason of the first, rather than by the game's own error screen.
      let content: DraftContent | undefined;
      let refusal: unknown = new NotFoundError(`${app.title} has no gameplay document ${contentId ?? ''} in ${language.displayName}`);
      const candidates = contents.filter(({ id }) => contentId === undefined || id === contentId);
      for (const candidate of candidates) {
        try {
          await drafts.document(candidate.id);
          content = candidate;
          break;
        } catch (error) {
          if (candidate === candidates[0]) refusal = error;
        }
      }
      if (!content) throw refusal;

      const row = await store(content.id, 'draft', zips);
      const query = new URLSearchParams(entryQueryFor(engine.urlTemplate, langCode, app.bookSlug ?? ''));
      query.set('content', `/api/previews/${row.token}/${DRAFT_CONTENT_FILE}`);
      const entryQuery = `?${query.toString()}`;
      return {
        token: row.token,
        title: `${app.title} — ${language.displayName}`,
        engineTitle: engine.title,
        bookSlug: app.bookSlug,
        langCode,
        orientation: ORIENTATIONS.includes(engine.orientation) ? engine.orientation : 'portrait',
        entryQuery,
        entryUrl: `/api/previews/${row.token}/${entryQuery}`,
        expiresAt: row.expiresAt.toISOString(),
        zips: zips.map(({ name, size }) => ({ name, size })),
        content,
        contents,
      };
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
      const row = await store(item.id, channel, zips);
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
