// Public API types of the language library (specs/019-language-library/contracts/language-library-contract.md).
import type { AssetType } from '@/shared/data/asset-registry';

export interface LibraryAssetSummary {
  /** The registry id = the asset's own id. */
  id: string;
  key: string;
  type: AssetType;
  languageCode: string;
  text: string;
  gloss: string | null;
  pronunciation: string | null;
  tags: string[];
  audioState: 'linked' | 'missing';
  audioUrl: string | null;
  soundsWithAudio: number | null;
  soundsTotal: number | null;
  usedByApps: { appId: string; appName: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface LibraryCounts {
  total: number;
  missingAudio: number;
}

export interface LibrarySummary {
  languageCode: string;
  counts: Record<AssetType, LibraryCounts>;
  latestSnapshotId: string | null;
}

export interface LibraryPage {
  items: LibraryAssetSummary[];
  total: number;
  limit: number;
  offset: number;
}
