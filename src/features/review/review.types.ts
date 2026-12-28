/** The kinds of asset a reviewer can look at or listen to: those with a public projection. */
export const REVIEW_ASSET_TYPES = ['grapheme', 'word', 'syllable', 'sentence'] as const;
export type ReviewAssetType = (typeof REVIEW_ASSET_TYPES)[number];

export interface ReviewLanguage {
  code: string;
  displayName: string;
}

/** A recording of an asset: of the whole of it (`label` null), or of one of a letter's sounds. */
export interface ReviewRecording {
  label: string | null;
  /** Null when there is no recording yet. */
  audioUrl: string | null;
}

/** An asset as a reviewer sees it: never which games use it, who edited it, or its drafts. */
export interface ReviewAsset {
  type: ReviewAssetType;
  id: string;
  text: string;
  imageUrl: string | null;
  recordings: ReviewRecording[];
}

export interface ReviewAssetPage {
  items: ReviewAsset[];
  total: number;
  limit: number;
  offset: number;
}

/** A game of the language that is live, as it was published. */
export interface ReviewGame {
  appKey: string;
  title: string;
  packs: { kind: string; version: number }[];
}
