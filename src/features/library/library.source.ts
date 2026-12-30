// The library's read port over the features that own assets (spec 019 R2, R4): phonics supplies graphemes, phonemes and
// words (wired in src/app.ts, structurally compatible with phonics' `PhonicsLibrarySource`); the library supplies its
// own syllables and sentences. Read-only.
import type { AssetType } from '@/shared/data/asset-registry';
import type { FileBytes } from '@/shared/data/file-bytes';

/** A thing a content can reference that counts as a use of the asset (phonics: grapheme, word, sound). */
export interface SourceTarget {
  type: string;
  id: string;
}

export interface SourceAsset {
  id: string;
  type: AssetType;
  languageCode: string;
  text: string;
  gloss: string | null;
  tags: string[];
  pronunciation: string | null;
  /** A grapheme's picture, as a value that changes with its file; null or absent when it has none. For the review marker. */
  picture?: string | null;
  audioState: 'linked' | 'missing';
  audioUrl: string | null;
  soundsWithAudio: number | null;
  soundsTotal: number | null;
  targets: SourceTarget[];
  /** Its stored files and their size (CLT-130). */
  files: FileBytes;
}

export interface SourceSound {
  id: string;
  graphemeId: string;
  graphemeText: string;
  phoneme: { id: string; label: string; ipa: string | null };
  hasAudio: boolean;
  audioUrl: string | null;
  sortOrder: number;
}

export type SourceDetail =
  | { type: 'grapheme'; notes: string; hasImage: boolean; sounds: SourceSound[] }
  | { type: 'phoneme'; ipa: string | null; sounds: SourceSound[] }
  | { type: 'syllable' }
  | { type: 'word'; segments: { position: number; sound: SourceSound }[] }
  | { type: 'sentence' }
  | { type: 'ui_text' };

export interface SourceItem {
  asset: SourceAsset;
  detail: SourceDetail;
}

export interface AssetSource {
  /** The asset types this source supplies. */
  types: readonly AssetType[];
  /** Every asset of a language it owns. */
  list: (languageCode: string) => Promise<SourceItem[]>;
  /** One asset by id; undefined when this source does not own it. */
  find: (id: string) => Promise<SourceItem | undefined>;
}
