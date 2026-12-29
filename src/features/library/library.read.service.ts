import { NotFoundError, ValidationError } from '@/shared/http/errors';
import { ASSET_TYPES, type AssetType } from '@/shared/data/asset-registry';
import type { FileBytes } from '@/shared/data/file-bytes';
import { compareText } from '@/shared/data/collation';
import type { LibraryAssetRecord, LibraryRepository } from './library.repository';
import type { StateReview } from './library.reviews.repository';
import { contentMarkerOf } from './library.reviews.marker';
import { currentReview as stateOf, type CurrentReview } from './library.reviews.service';
import type { AssetSource, SourceItem, SourceSound, SourceTarget } from './library.source';
import type { LibraryAssetDetail, LibraryCounts, LibraryItem, LibraryItemsPage, LibraryPage, LibrarySummary, PendingMediaDraft, UsedByApp } from './library.types';
import type { ListQuery } from './library.validation';

/** One live content version that references an asset (the fields the library groups; apps' `Usage` has more). */
export interface UsageLike {
  appId: string;
  appName: string;
  contentId: string;
  contentName: string;
  langCode: string;
  active: boolean;
  references: { path: string; type: string; id: string }[];
}

/** What the library asks the apps feature (wired in app.ts). */
export interface LibraryReferences {
  /** One usage per live content version referencing any of the targets. */
  usages: (targets: readonly SourceTarget[]) => Promise<UsageLike[]>;
  /** Distinct (kind, target, app) of every live reference, in one query. */
  targetApps: () => Promise<{ refType: string; targetId: string; appId: string; appName: string }[]>;
  appExists: (id: string) => Promise<boolean>;
}

export interface LibraryReadDeps {
  references: LibraryReferences;
  /** The registry, read side. */
  registry: LibraryRepository;
  /** Who owns each asset type (phonics, the library's own syllables and sentences). */
  sources: readonly AssetSource[];
  /** The newest snapshot id of a language (spec 019 T015); none before snapshots exist. */
  latestSnapshotId?: (languageCode: string) => Promise<string | null>;
  /** The pending media drafts of an asset (Git Issue #83); none without it. */
  pendingMediaDrafts?: (assetIds: readonly string[]) => Promise<PendingMediaDraft[]>;
  /** How many pending media drafts each asset of a language has, in one read (Git Issue #83); none without it. */
  pendingMediaDraftCounts?: (languageCode: string) => Promise<Map<string, number>>;
  /** The entry that set each asset's review state in a language, by asset id, in one read (Git Issue #40); none without it. */
  currentReviews?: (languageCode: string) => Promise<Map<string, StateReview>>;
  /** The entry that set one asset's own review state; none without it. */
  currentReview?: (assetId: string) => Promise<StateReview | undefined>;
}

/** A list's query without the review filter. */
export type ItemsQuery = Omit<ListQuery, 'review'>;

export interface LibraryReadService {
  summary: (languageCode: string) => Promise<LibrarySummary>;
  list: (query: ListQuery) => Promise<LibraryPage>;
  /** The same list without the review states, which are not read (requirement checks; Git Issue #40). */
  items: (query: ItemsQuery) => Promise<LibraryItemsPage>;
  /** Usages of a live asset (404 otherwise), exactly as the asset's own route lists them. */
  usages: (id: string) => Promise<UsageLike[]>;
  /** The marker of an asset's content now, for its reviews (Git Issue #40); null for one that takes none: unknown, retired or a UI text. */
  contentMarker: (id: string) => Promise<string | null>;
  /** One live asset with its type-specific part (404 for an unknown or retired id). */
  detail: (id: string) => Promise<LibraryAssetDetail>;
  /**
   * One language's library read once (CLT-130): every source, the live registry rows and the app index, so several
   * lists, the sizes and the word segments are answered from memory. A list of another language is read as usual.
   */
  open: (languageCode: string) => Promise<OpenedLibrary>;
}

/**
 * The types a recording is uploaded onto (Git Issue #41). A phoneme's recordings are its letters' sounds, and a UI
 * text's is optional (Git Issue #43), so neither is ever waiting for one.
 */
export const RECORDED_TYPES = ['grapheme', 'syllable', 'word', 'sentence'] as const satisfies readonly AssetType[];
export type RecordedType = (typeof RECORDED_TYPES)[number];
const isRecordedType = (type: AssetType): type is RecordedType => (RECORDED_TYPES as readonly AssetType[]).includes(type);

/** A live asset that is not fully recorded (Git Issue #41). */
export interface AssetToRecord extends Pick<LibraryItem, 'id' | 'key' | 'text' | 'gloss' | 'pronunciation'> {
  type: RecordedType;
  /** A recording a token sent waits for a person's review; null for a letter, whose sounds each say so. */
  pendingDraft: boolean | null;
  /** A letter's unrecorded sounds, in order, each with its phoneme's key; null for every other type. */
  sounds: (Pick<SourceSound, 'id' | 'phoneme'> & { phonemeKey: string | null; pendingDraft: boolean })[] | null;
}

/** A language's library loaded once (CLT-130): answers like the read service, without reading again. */
export interface OpenedLibrary {
  /** Without the review states: only checks and Publish read an opened library. */
  list: (query: ItemsQuery) => Promise<LibraryItemsPage>;
  /** Every live asset's stored files and their size, by key. */
  files: () => Map<string, FileBytes>;
  /** Words: how many segments (FTM's stones) each word has, by word id. */
  wordSegments: () => Map<string, number>;
  /** Every live asset that is missing audio and takes a recording, in no particular order (Git Issue #41). */
  toRecord: () => Promise<AssetToRecord[]>;
}

/** The shared collation order of the text (not the host's locale), then id. */
const byText = (a: LibraryItem, b: LibraryItem): number => compareText(a.text, b.text) || compareText(a.id, b.id);
const byUpdated = (a: LibraryItem, b: LibraryItem): number =>
  b.updatedAt.localeCompare(a.updatedAt) || byText(a, b);

const byName = (a: { name: string; id: string }, b: { name: string; id: string }): number => compareText(a.name, b.name) || compareText(a.id, b.id);
const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Usages grouped by app, then content, then reference (by app name, content name, path). */
function groupUsages(usages: readonly UsageLike[]): UsedByApp[] {
  const apps = new Map<string, { appId: string; appName: string; contents: Map<string, UsedByApp['contents'][number]> }>();
  for (const usage of usages) {
    const app = apps.get(usage.appId) ?? { appId: usage.appId, appName: usage.appName, contents: new Map<string, UsedByApp['contents'][number]>() };
    const content: UsedByApp['contents'][number] = app.contents.get(usage.contentId) ?? {
      contentId: usage.contentId,
      contentName: usage.contentName,
      langCode: usage.langCode,
      active: false,
      references: [],
    };
    content.active = content.active || usage.active;
    for (const ref of usage.references) {
      if (!content.references.some((r) => r.path === ref.path && r.type === ref.type && r.id === ref.id)) content.references.push({ ...ref });
    }
    app.contents.set(usage.contentId, content);
    apps.set(usage.appId, app);
  }
  return [...apps.values()]
    .sort((a, b) => byName({ name: a.appName, id: a.appId }, { name: b.appName, id: b.appId }))
    .map((app) => ({
      appId: app.appId,
      appName: app.appName,
      contents: [...app.contents.values()]
        .sort((a, b) => byName({ name: a.contentName, id: a.contentId }, { name: b.contentName, id: b.contentId }))
        .map((content) => ({ ...content, references: content.references.sort((a, b) => byCodeUnits(a.path, b.path)) })),
    }));
}

export function createLibraryReadService({ registry, sources, references, latestSnapshotId = () => Promise.resolve(null), pendingMediaDrafts = () => Promise.resolve([]), pendingMediaDraftCounts = () => Promise.resolve(new Map<string, number>()), currentReviews = () => Promise.resolve(new Map<string, StateReview>()), currentReview = () => Promise.resolve(undefined) }: LibraryReadDeps): LibraryReadService {
  /** Every asset of one type, as the sources report it, in no particular order. */
  const itemsOf = async (languageCode: string, type: AssetType): Promise<SourceItem[]> => {
    const lists = await Promise.all(sources.filter((source) => source.types.includes(type)).map((source) => source.list(languageCode)));
    return lists.flat().filter((item) => item.asset.type === type);
  };

  /** The live registry rows of a language by id. A read never writes. */
  const liveRows = async (languageCode: string): Promise<Map<string, LibraryAssetRecord>> =>
    new Map((await registry.listAssets(languageCode)).filter((row) => row.retiredAt === null).map((row) => [row.id, row]));

  /** `kind:target` -> the apps whose live content references it (one query). */
  type AppIndex = Map<string, Map<string, string>>;
  const appIndex = async (): Promise<AppIndex> => {
    const index: AppIndex = new Map();
    for (const row of await references.targetApps()) {
      const key = `${row.refType}:${row.targetId}`;
      const apps = index.get(key) ?? new Map<string, string>();
      apps.set(row.appId, row.appName);
      index.set(key, apps);
    }
    return index;
  };
  const appsUsing = (index: AppIndex, targets: readonly SourceTarget[]): { appId: string; appName: string }[] => {
    const apps = new Map<string, string>();
    for (const target of targets) for (const [appId, appName] of index.get(`${target.type}:${target.id}`) ?? []) apps.set(appId, appName);
    return [...apps]
      .map(([appId, appName]) => ({ appId, appName }))
      .sort((a, b) => byName({ name: a.appName, id: a.appId }, { name: b.appName, id: b.appId }));
  };

  /** What a list of one language reads: the live registry rows, the app index and the source items. */
  interface Loaded {
    rows: Map<string, LibraryAssetRecord>;
    index: AppIndex;
    items: SourceItem[];
    /** Pending media drafts by asset id (absent: none). */
    drafts: Map<string, number>;
  }

  /** A "used by" that names an app which doesn't exist is a 400, before anything is read. */
  const checkUsedBy = async (usedBy: string | undefined): Promise<void> => {
    if (usedBy !== undefined && usedBy !== 'any' && usedBy !== 'none' && !(await references.appExists(usedBy))) {
      throw new ValidationError(`Unknown app "${usedBy}"`, [{ path: ['usedBy'], message: `Unknown app "${usedBy}"` }]);
    }
  };

  /** Every live asset's files by key, from loaded rows and items. */
  const filesOf = (rows: Map<string, LibraryAssetRecord>, items: readonly SourceItem[]): Map<string, FileBytes> =>
    new Map(
      items.flatMap(({ asset }) => {
        const row = rows.get(asset.id);
        return row ? [[row.key, asset.files] as const] : [];
      }),
    );

  const summaryOf = ({ asset }: SourceItem, rows: Map<string, LibraryAssetRecord>, usedByApps: { appId: string; appName: string }[], pendingMediaDrafts: number): LibraryItem => {
    const row = rows.get(asset.id);
    // An asset without a registry row is a defect (written outside the transactional path): fail loudly, never hide it.
    if (!row) throw new Error(`Library asset ${asset.id} (${asset.type}) has no live registry row; reset and re-seed the database`);
    return {
      id: asset.id,
      key: row.key,
      type: asset.type,
      languageCode: asset.languageCode,
      text: asset.text,
      gloss: asset.gloss,
      pronunciation: asset.pronunciation,
      tags: asset.tags,
      audioState: asset.audioState,
      audioUrl: asset.audioUrl,
      soundsWithAudio: asset.soundsWithAudio,
      soundsTotal: asset.soundsTotal,
      usedByApps,
      pendingMediaDrafts,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  };

  /** An item's own review state, from the entry that set it. */
  const reviewOf = (item: SourceItem, review: StateReview | undefined): CurrentReview | null =>
    item.asset.type === 'ui_text' ? null : stateOf(review, () => contentMarkerOf(item));

  /** What was read, filtered and sorted in memory (no reads of its own). */
  const matching = ({ rows, index, items, drafts }: Loaded, { type, q, tag, audio, mediaDrafts, usedBy, sort }: ItemsQuery): { item: SourceItem; summary: LibraryItem }[] => {
    const needle = q?.normalize('NFC').toLowerCase();
    const order = sort === 'updatedAt' ? byUpdated : byText;
    return items
      .filter(({ asset }) => asset.type === type)
      .filter(({ asset }) => needle === undefined || needle === '' || asset.text.normalize('NFC').toLowerCase().includes(needle))
      .filter(({ asset }) => type !== 'word' || tag === undefined || tag === '' || asset.tags.some((t) => t.normalize('NFC') === tag))
      .filter(({ asset }) => audio === undefined || asset.audioState === audio)
      .map((item) => ({ item, summary: summaryOf(item, rows, appsUsing(index, item.asset.targets), drafts.get(item.asset.id) ?? 0) }))
      .filter(({ summary }) => mediaDrafts === undefined || (mediaDrafts === 'pending') === summary.pendingMediaDrafts > 0)
      .filter(({ summary }) => usedBy === undefined || (usedBy === 'any' ? summary.usedByApps.length > 0 : usedBy === 'none' ? summary.usedByApps.length === 0 : summary.usedByApps.some((app) => app.appId === usedBy)))
      .sort((a, b) => order(a.summary, b.summary));
  };
  const pageOf = <T>(matches: readonly T[], { limit, offset }: ItemsQuery): { items: T[]; total: number; limit: number; offset: number } => ({
    items: matches.slice(offset, offset + limit),
    total: matches.length,
    limit,
    offset,
  });
  const itemsPage = (loaded: Loaded, query: ItemsQuery): LibraryItemsPage => pageOf(matching(loaded, query).map(({ summary }) => summary), query);

  /** What a list reads: the rows, app index and drafts of its language, and the items of its type. */
  const load = async ({ language, type }: ItemsQuery): Promise<Loaded> => ({
    rows: await liveRows(language),
    index: await appIndex(),
    drafts: await pendingMediaDraftCounts(language),
    items: await itemsOf(language, type),
  });

  /** The loaded assets that are missing audio and take a recording. */
  const toRecordFrom = async ({ rows, items, drafts }: Loaded): Promise<AssetToRecord[]> => {
    // The counts say which assets have a draft; a picture's draft is not a recording's. A letter's is its sound's.
    const pending = drafts.size === 0 ? [] : await pendingMediaDrafts([...drafts.keys()]);
    const waiting = new Set(pending.filter(({ field }) => field === 'audio').map(({ assetId, soundId }) => soundId ?? assetId));
    return items.flatMap((item) => {
      const { type, audioState } = item.asset;
      if (audioState !== 'missing' || !isRecordedType(type)) return [];
      const { id, key, text, gloss, pronunciation } = summaryOf(item, rows, [], 0);
      const sounds =
        item.detail.type === 'grapheme'
          ? item.detail.sounds
              .filter((sound) => !sound.hasAudio)
              .map((sound) => ({ id: sound.id, phoneme: sound.phoneme, phonemeKey: rows.get(sound.phoneme.id)?.key ?? null, pendingDraft: waiting.has(sound.id) }))
          : null;
      return [{ id, key, type, text, gloss, pronunciation, pendingDraft: sounds === null ? waiting.has(id) : null, sounds }];
    });
  };

  const markerOf = (item: SourceItem): string | null => (item.asset.type === 'ui_text' ? null : contentMarkerOf(item));

  const sourceItem = async (id: string): Promise<SourceItem | undefined> => {
    for (const source of sources) {
      const item = await source.find(id);
      if (item) return item;
    }
    return undefined;
  };
  const lostAsset = (id: string): never => {
    throw new Error(`Library asset ${id} has a live registry row but no asset; reset and re-seed the database`);
  };

  /** A live asset's registry row and source item (404 for an unknown or retired id). */
  const liveItem = async (id: string): Promise<{ row: LibraryAssetRecord; item: SourceItem }> => {
    const row = await registry.findAsset(id);
    if (!row || row.retiredAt !== null) throw new NotFoundError(`Library asset "${id}" not found`);
    return { row, item: (await sourceItem(id)) ?? lostAsset(id) };
  };

  return {
    summary: async (languageCode) => {
      const counts = {} as Record<AssetType, LibraryCounts>;
      // Each source is built once, then counted by type.
      const all = (await Promise.all(sources.map((source) => source.list(languageCode)))).flat();
      for (const type of ASSET_TYPES) {
        const items = all.filter((item) => item.asset.type === type);
        // A UI text's recording is optional (Git Issue #43, PIN P9): one without is never counted as missing.
        const missingAudio = type === 'ui_text' ? 0 : items.filter((item) => item.asset.audioState === 'missing').length;
        counts[type] = { total: items.length, missingAudio };
      }
      return { languageCode, counts, latestSnapshotId: await latestSnapshotId(languageCode) };
    },

    list: async (query) => {
      await checkUsedBy(query.usedBy);
      const loaded = await load(query);
      const reviews = await currentReviews(query.language);
      const matches = matching(loaded, query)
        .map(({ item, summary }) => ({ ...summary, review: reviewOf(item, reviews.get(summary.id)) }))
        .filter(({ review }) => query.review === undefined || (query.review === 'changed' ? review?.changedSince === true : review?.state === query.review));
      return pageOf(matches, query);
    },

    items: async (query) => {
      await checkUsedBy(query.usedBy);
      return itemsPage(await load(query), query);
    },

    open: async (languageCode) => {
      const rows = await liveRows(languageCode);
      const index = await appIndex();
      const items = (await Promise.all(sources.map((source) => source.list(languageCode)))).flat();
      const loaded: Loaded = { rows, index, items, drafts: await pendingMediaDraftCounts(languageCode) };
      // A requirement rule reads its list page by page, and several rules or games ask for the same one: each is worked out once.
      const matchesOf = new Map<string, LibraryItem[]>();
      return {
        list: async (query) => {
          await checkUsedBy(query.usedBy);
          if (query.language !== languageCode) return itemsPage(await load(query), query);
          const { type, q, tag, audio, mediaDrafts, usedBy, sort } = query;
          const key = JSON.stringify([type, q ?? null, tag ?? null, audio ?? null, mediaDrafts ?? null, usedBy ?? null, sort]);
          const matches = matchesOf.get(key) ?? matching(loaded, query).map(({ summary }) => summary);
          matchesOf.set(key, matches);
          return pageOf(matches, query);
        },
        files: () => filesOf(rows, items),
        wordSegments: () =>
          new Map(items.flatMap(({ asset, detail }) => (detail.type === 'word' ? [[asset.id, detail.segments.length] as const] : []))),
        toRecord: () => toRecordFrom(loaded),
      };
    },

    detail: async (id) => {
      const { row, item } = await liveItem(id);
      const usages = await references.usages(item.asset.targets);
      const mediaDrafts = await pendingMediaDrafts([id]);
      return {
        ...summaryOf(item, new Map([[id, row]]), appsUsing(await appIndex(), item.asset.targets), mediaDrafts.length),
        review: reviewOf(item, await currentReview(id)),
        contentMarker: markerOf(item),
        detail: item.detail,
        usedBy: groupUsages(usages),
        mediaDrafts,
      };
    },

    contentMarker: async (id) => {
      const isLive = async (): Promise<boolean> => (await registry.findAsset(id))?.retiredAt === null;
      if (!(await isLive())) return null;
      const item = await sourceItem(id);
      if (item) return markerOf(item);
      // Deleted between the two reads, unless the row is still live.
      return (await isLive()) ? lostAsset(id) : null;
    },

    usages: async (id) => references.usages((await liveItem(id)).item.asset.targets),
  };
}
