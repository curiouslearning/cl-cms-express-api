// Public API types of the language library (specs/019-language-library/contracts/language-library-contract.md).
import type { AssetType } from '@/shared/data/asset-registry';
import type { AssetReviewState } from './library.reviews.service';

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
  /** How many pictures or recordings a token sent wait for a person's review (Git Issue #83). */
  pendingMediaDrafts: number;
  /** The asset's own review state (Git Issue #40); null for a UI text, which has its own approval. */
  review: AssetReviewState | null;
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

/** A library item without its review state: what the checks and Publish read, which reviews do not change (R-61). */
export type LibraryItem = Omit<LibraryAssetSummary, 'review'>;

export interface LibraryPage {
  items: LibraryAssetSummary[];
  total: number;
  limit: number;
  offset: number;
}

export type LibraryItemsPage = Omit<LibraryPage, 'items'> & { items: LibraryItem[] };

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
  | { type: 'sentence' }
  | { type: 'ui_text' };

export interface LibraryAssetDetail extends LibraryAssetSummary {
  /** Opaque: names the content as it is now, for a review sent back about it (Git Issue #40); null for a UI text. */
  contentMarker: string | null;
  detail: LibraryAssetDetailPart;
  usedBy: UsedByApp[];
  /** Pictures and recordings a token wrote, waiting for a signed-in editor (Git Issue #83), newest first. */
  mediaDrafts: PendingMediaDraft[];
}

/** A pending media draft as the asset detail lists it (the library's `MediaDraft`). */
export interface PendingMediaDraft {
  id: string;
  assetId: string;
  assetType: 'grapheme' | 'word' | 'syllable' | 'sentence';
  field: 'image' | 'audio';
  soundId: string | null;
  contentType: string;
  bytes: number;
  status: 'pending' | 'superseded' | 'discarded' | 'accepted';
  createdAt: string;
  createdBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  fileUrl: string;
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

/** A UI text of the parent app (Git Issue #43): one app key in one language. */
export interface UiText {
  id: string;
  /** The library key, e.g. `fr.ui_text.common-tryagain`; never changes. */
  key: string;
  /** The app's key, e.g. `common.tryAgain`. */
  uiKey: string;
  languageCode: string;
  /** Exactly as written, spaces included. */
  text: string;
  /** A translation: the English it was made from; null for English. */
  sourceText: string | null;
  /** A translation: draft, out of date (the English changed since) or approved; null for English (piece 2). */
  state: UiTextState | null;
  /** When and by whom (an email, PIN P17) the translation was approved; null for a draft and for English. */
  approvedAt: string | null;
  approvedBy: string | null;
  hasAudio: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A translation's review state; a missing translation has no row (Git Issue #43, piece 2). */
export type UiTextState = 'draft' | 'outOfDate' | 'approved';

/** One language in the UI text audit: its counts, and the keys that need work, in English order. */
export interface UiTextAuditLanguage {
  languageCode: string;
  displayName: string;
  counts: { missing: number; draft: number; outOfDate: number; approved: number };
  keys: { missing: string[]; draft: string[]; outOfDate: string[] };
}

/** The UI text audit: every language but English and retired ones (PIN P8), in code order. */
export interface UiTextAudit {
  sourceLanguage: string;
  /** English strings. */
  total: number;
  languages: UiTextAuditLanguage[];
}

/** The states the drafting read lists: every one but approved (piece 3). */
export type UiTextWorkState = 'missing' | 'draft' | 'outOfDate';

/** A string a language still needs, as the drafting read lists it for Claude (piece 3). */
export interface UiTextToTranslate {
  uiKey: string;
  state: UiTextWorkState;
  /** The English as it is now. */
  english: string;
  /** The translation as it is; null when missing. */
  text: string | null;
  /** The English the translation was written for; null when missing. */
  writtenFor: string | null;
  /** How the app reads the string, when it splits it (`parent.dayInitials`, PIN P25). */
  note?: string;
}

/** What a language still needs of the UI text: its counts, and the strings asked for in English order (piece 3). */
export interface UiTextsToTranslate {
  language: string;
  sourceLanguage: string;
  /** English strings. */
  total: number;
  counts: { missing: number; draft: number; outOfDate: number; approved: number };
  items: UiTextToTranslate[];
}

/** A language's file for the app (PIN P5: `<code>.json`), formatted like the app's own files. */
export interface UiTextExport {
  fileName: string;
  text: string;
}

/** What an import of the English file adds, changes and leaves; `applied` is false for the preview. */
export interface UiTextImport {
  languageCode: string;
  /** Strings in the file. */
  total: number;
  added: { uiKey: string; text: string }[];
  changed: { uiKey: string; from: string; to: string }[];
  unchanged: number;
  /** In the CMS, not in the file: kept (PIN P3). */
  notInFile: { uiKey: string; text: string }[];
  applied: boolean;
}

/** A snapshot of a language's library (contract §3): immutable, with per-type counts. */
export interface LibrarySnapshot {
  /** `<languageCode>-<YYYY-MM-DD>.<n>`, UTC day, n from 1. */
  id: string;
  languageCode: string;
  day: string;
  n: number;
  /** SHA-256 hex of the items' fingerprints; an equal digest means an identical library. */
  digest: string;
  assetCount: number;
  counts: Record<AssetType, number>;
  createdAt: string;
  /** The creator's email for editors; null for contributors. */
  createdBy: string | null;
}

export interface SnapshotItem {
  assetId: string;
  type: AssetType;
  key: string;
  text: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
}

export interface LibrarySnapshotDetail extends LibrarySnapshot {
  /** By type, then key. */
  items: SnapshotItem[];
}

export interface LibrarySnapshotPage {
  items: LibrarySnapshot[];
  total: number;
  limit: number;
  offset: number;
}
