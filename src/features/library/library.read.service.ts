import { NotFoundError } from '@/shared/http/errors';
import { ASSET_TYPES, type AssetType } from '@/shared/data/asset-registry';
import type { LibraryAssetRecord, LibraryRepository } from './library.repository';
import type { AssetSource, SourceItem } from './library.source';
import type { LibraryAssetDetail, LibraryAssetSummary, LibraryCounts, LibraryPage, LibrarySummary } from './library.types';
import type { ListQuery } from './library.validation';

export interface LibraryReadDeps {
  /** The registry, read side. */
  registry: LibraryRepository;
  /** Who owns each asset type (phonics, the library's own syllables and sentences). */
  sources: readonly AssetSource[];
  /** The newest snapshot id of a language (spec 019 T015); none before snapshots exist. */
  latestSnapshotId?: (languageCode: string) => Promise<string | null>;
}

export interface LibraryReadService {
  summary: (languageCode: string) => Promise<LibrarySummary>;
  list: (query: ListQuery) => Promise<LibraryPage>;
  /** One live asset with its type-specific part (404 for an unknown or retired id). */
  detail: (id: string) => Promise<LibraryAssetDetail>;
}

/** Locale-aware text order, then id (the order every phonics list uses). */
const byText = (a: LibraryAssetSummary, b: LibraryAssetSummary): number => a.text.localeCompare(b.text) || a.id.localeCompare(b.id);
const byUpdated = (a: LibraryAssetSummary, b: LibraryAssetSummary): number =>
  b.updatedAt.localeCompare(a.updatedAt) || byText(a, b);

export function createLibraryReadService({ registry, sources, latestSnapshotId = () => Promise.resolve(null) }: LibraryReadDeps): LibraryReadService {
  /** Every asset of one type, as the sources report it, in no particular order. */
  const itemsOf = async (languageCode: string, type: AssetType): Promise<SourceItem[]> => {
    const lists = await Promise.all(sources.filter((source) => source.types.includes(type)).map((source) => source.list(languageCode)));
    return lists.flat().filter((item) => item.asset.type === type);
  };

  /** The live registry rows of a language by id. A read never writes. */
  const liveRows = async (languageCode: string): Promise<Map<string, LibraryAssetRecord>> =>
    new Map((await registry.listAssets(languageCode)).filter((row) => row.retiredAt === null).map((row) => [row.id, row]));

  const summaryOf = ({ asset }: SourceItem, rows: Map<string, LibraryAssetRecord>): LibraryAssetSummary => {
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
      usedByApps: [],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  };

  return {
    summary: async (languageCode) => {
      const counts = {} as Record<AssetType, LibraryCounts>;
      for (const type of ASSET_TYPES) {
        const items = await itemsOf(languageCode, type);
        counts[type] = { total: items.length, missingAudio: items.filter((item) => item.asset.audioState === 'missing').length };
      }
      return { languageCode, counts, latestSnapshotId: await latestSnapshotId(languageCode) };
    },

    list: async ({ language, type, q, tag, audio, sort, limit, offset }) => {
      const rows = await liveRows(language);
      const needle = q?.toLowerCase();
      const matches = (await itemsOf(language, type))
        .filter(({ asset }) => needle === undefined || needle === '' || asset.text.toLowerCase().includes(needle))
        .filter(({ asset }) => type !== 'word' || tag === undefined || tag === '' || asset.tags.includes(tag))
        .filter(({ asset }) => audio === undefined || asset.audioState === audio)
        .map((item) => summaryOf(item, rows))
        .sort(sort === 'updatedAt' ? byUpdated : byText);
      return { items: matches.slice(offset, offset + limit), total: matches.length, limit, offset };
    },

    detail: async (id) => {
      const row = await registry.findAsset(id);
      if (!row || row.retiredAt !== null) throw new NotFoundError(`Library asset "${id}" not found`);
      let item: SourceItem | undefined;
      for (const source of sources) {
        item = await source.find(id);
        if (item) break;
      }
      if (!item) throw new Error(`Library asset ${id} has a live registry row but no asset; reset and re-seed the database`);
      return { ...summaryOf(item, new Map([[id, row]])), detail: item.detail, usedBy: [] };
    },
  };
}
