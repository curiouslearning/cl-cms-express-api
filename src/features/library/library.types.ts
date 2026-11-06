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

/** A sound of a grapheme or word segment, with its phoneme and where its audio is. */
export interface SoundView {
  id: string;
  graphemeId: string;
  graphemeText: string;
  phoneme: { id: string; label: string; ipa: string | null };
  hasAudio: boolean;
  audioUrl: string | null;
  sortOrder: number;
}

export interface SegmentView {
  position: number;
  sound: SoundView;
}

export interface UsedByContent {
  contentId: string;
  contentName: string;
  langCode: string;
  active: boolean;
  references: { path: string; type: string; id: string }[];
}

export interface UsedByApp {
  appId: string;
  appName: string;
  contents: UsedByContent[];
}

export type LibraryAssetDetailPart =
  | { type: 'grapheme'; notes: string; hasImage: boolean; sounds: SoundView[] }
  | { type: 'phoneme'; ipa: string | null; sounds: SoundView[] }
  | { type: 'syllable' }
  | { type: 'word'; segments: SegmentView[] }
  | { type: 'sentence' };

export interface LibraryAssetDetail extends LibraryAssetSummary {
  detail: LibraryAssetDetailPart;
  usedBy: UsedByApp[];
}

/** A syllable: text and optional audio, no composition (contract §4). */
export interface Syllable {
  id: string;
  key: string;
  languageCode: string;
  text: string;
  hasAudio: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A sentence: text, an optional gloss and optional audio (contract §5). */
export interface Sentence extends Syllable {
  gloss: string | null;
}
