import type { LanguageApp, LanguageAppList, LanguageAppsBuilder } from '@/features/language-apps';
import type { AssetCheck, CheckReader } from '@/features/requirements';
import { isPublishableLanguage, type V2SnapshotLanguageFields } from '@/features/v2-publish';
import { isGameAssetType, type AssetType, type GameAssetType } from '@/shared/data/asset-registry';
import type { FileBytes } from '@/shared/data/file-bytes';
import { AppError, NotFoundError } from '@/shared/http/errors';
import { crossCheck, detailedCheck, resolveLanguageAssets, type AssetRef, type CheckedApp } from './language-assets.resolve';
import type { AppAssetCheck, DetailedAppCheck, LanguageAssets, LanguageAssetSet } from './language-assets.types';

export type { FileBytes } from '@/shared/data/file-bytes';
/** An item as the library's list names it: its key and its type (any library type; the set keeps the game types). */
export interface LanguageAssetRef {
  key: string;
  type: AssetType;
}

/** A listed item with the gameplay apps whose live documents point at it. */
export interface ReferencedAssetRef extends LanguageAssetRef {
  usedByApps: readonly { appId: string }[];
}

/** One page of the library's list, as this feature reads it: the items any live content document points at. */
export interface LibraryListQuery {
  language: string;
  type: GameAssetType;
  usedBy: 'any';
  sort: 'text';
  limit: number;
  offset: number;
}

/**
 * A language's library read once (review #3): its list and every live asset's stored files by key (AC5), and what
 * CLT-129's check reads (its list and the words' stones), so each app's check reads the same copy.
 */
export interface OpenLibrary extends CheckReader {
  list: ((query: LibraryListQuery) => Promise<{ items: ReferencedAssetRef[]; total: number }>) & CheckReader['list'];
  files: () => ReadonlyMap<string, FileBytes>;
}

/** Read-only ports of other features (wired in src/app.ts). */
export interface LanguageAssetsDeps {
  /** The language's fields, for the publish rule (review #8); undefined for an unknown language. */
  language: (code: string) => Promise<V2SnapshotLanguageFields | undefined>;
  /** The spec 029 builder: exactly the apps Publish ships (CLT-129 D17). */
  apps: Pick<LanguageAppsBuilder, 'build'>;
  /** CLT-129's check of one game or book in one language, with every rule's matched items, read from `library`. */
  checkApp: (scope: { engineSlug: string; coreSlug: string | null }, languageCode: string, library: CheckReader) => Promise<AssetCheck>;
  /** The gameplay app linked to an engine (Git Issue #58): its documents are the engine's games'. Undefined: none is linked. */
  gameplayApp: (engineSlug: string) => Promise<string | undefined>;
  /** Opens one language's library: read once, then every list and the sizes come from memory. */
  library: { open: (languageCode: string) => Promise<OpenLibrary> };
}

export interface LanguageAssetsService {
  /**
   * One language's asset set, the check of each visible app, and whether Publish ships the language; 404 for an
   * unknown language. Stores nothing.
   */
  get: (langCode: string) => Promise<LanguageAssets>;
  /** The set for an app list that is already built (Publish passes the lists it publishes). */
  forList: (list: LanguageAppList) => Promise<LanguageAssetSet>;
  /**
   * One app's check in one language, whatever its state (CLT-132: the activity library's lang tier). Opens the
   * language's library once; a check that answers an API error is `check-failed`, any other error is thrown.
   */
  checkOne: (app: LanguageApp, langCode: string) => Promise<AppAssetCheck>;
  /**
   * Several apps' checks in one language, whatever their state, in the given order (#121: a manifest's games). Opens
   * the language's library once for all of them, and not at all for no apps; a check that answers an API error is
   * `check-failed`, any other error is thrown. A caller that has already opened that library passes it (#41).
   * Each rule says what it counts and checks, which no route answers.
   */
  checkMany: (apps: readonly LanguageApp[], langCode: string, opened?: OpenLibrary) => Promise<DetailedAppCheck[]>;
}

/**
 * The library types a content document can point at (syllables and sentences since Git Issue #114). A reference to one
 * sound of a letter counts as that letter (PIN P9): the library lists a letter as used when any of its sounds is.
 */
const REFERENCED_TYPES: readonly GameAssetType[] = ['grapheme', 'syllable', 'word', 'sentence'];

/** The library list's largest page. */
const PAGE = 200;

export function createLanguageAssetsService({ language: findLanguage, apps, checkApp, gameplayApp, library }: LanguageAssetsDeps): LanguageAssetsService {
  /** Every item of one type that a live content document of the language points at (PIN P2), page by page. */
  const referencedOf = async (opened: OpenLibrary, language: string, type: GameAssetType): Promise<(AssetRef & { usedByApps: readonly { appId: string }[] })[]> => {
    const page = (offset: number) => opened.list({ language, type, usedBy: 'any', sort: 'text', limit: PAGE, offset });
    const first = await page(0);
    const offsets: number[] = [];
    for (let offset = PAGE; offset < first.total; offset += PAGE) offsets.push(offset);
    const rest = await Promise.all(offsets.map(page));
    // UI text never reaches the published file (Git Issue #43): only the game types are kept.
    return [first, ...rest].flatMap(({ items }) => items.flatMap(({ key, type: itemType, usedByApps }) => (isGameAssetType(itemType) ? [{ key, type: itemType, usedByApps }] : [])));
  };

  /** A check that can't run (its game or book gone meanwhile) is reported, never thrown: it informs only (D18). */
  const check = async (app: LanguageApp, langCode: string, opened: OpenLibrary): Promise<CheckedApp> => {
    try {
      return { app, check: await checkApp({ engineSlug: app.engineSlug, coreSlug: app.bookSlug }, langCode, opened) };
    } catch (error: unknown) {
      if (!(error instanceof AppError)) throw error;
      return { app, error: error.message };
    }
  };

  const forList = async (list: LanguageAppList): Promise<LanguageAssetSet> => {
    // Read once for the whole language: every app's check, the content references and the sizes use it (review #3).
    const opened = await library.open(list.langCode);
    const visible = list.apps.filter((app) => app.visible);
    const checked = await Promise.all(visible.map((app) => check(app, list.langCode, opened)));
    const referenced = (await Promise.all(REFERENCED_TYPES.map((type) => referencedOf(opened, list.langCode, type)))).flat();
    const used = await Promise.all(
      checked.map(async (entry) => {
        const app = await gameplayApp(entry.app.engineSlug);
        return { ...entry, documentKeys: referenced.filter(({ usedByApps }) => usedByApps.some(({ appId }) => appId === app)).map(({ key }) => key) };
      }),
    );
    return resolveLanguageAssets(list.langCode, used, referenced, opened.files());
  };

  return {
    get: async (langCode) => {
      const language = await findLanguage(langCode);
      if (language === undefined) throw new NotFoundError(`Unknown language "${langCode}"`);
      const list = await apps.build(langCode);
      const { assets, estimate, apps: checks } = await forList(list);
      return { langCode, published: isPublishableLanguage({ language, apps: list }), assets, estimate, apps: checks };
    },
    forList,
    checkOne: async (app, langCode) => crossCheck(await check(app, langCode, await library.open(langCode))),
    checkMany: async (list, langCode, given) => {
      if (list.length === 0) return [];
      const opened = given ?? (await library.open(langCode));
      return (await Promise.all(list.map((app) => check(app, langCode, opened)))).map(detailedCheck);
    },
  };
}
