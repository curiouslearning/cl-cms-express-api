import type { LanguageAppList } from '@/features/language-apps';
import type { LanguageRecord } from '@/features/languages';

/** The language fields the generator reads (spec 031): a stored language row fits as it is. */
export type V2SnapshotLanguageFields = Pick<
  LanguageRecord,
  'code' | 'status' | 'displayName' | 'displayNameNative' | 'languageInEnglishName' | 'script' | 'direction'
>;

export interface V2SnapshotLanguage {
  language: V2SnapshotLanguageFields;
  /** The spec 029 builder's list for this language; `apps.langCode` must equal `language.code`. */
  apps: LanguageAppList;
}

/** Everything one publish (or preview) is generated from. Plain data: no reads, no clock. */
export interface V2Snapshot {
  /** The revision being published (>= 1); the publisher (T7) allocates it. */
  revision: number;
  /** ISO 8601 UTC ending in `Z`, e.g. `2026-11-20T09:30:00.000Z`. */
  publishedAt: string;
  /** Every language, any status, any order. */
  languages: readonly V2SnapshotLanguage[];
}

/**
 * Bucket path -> compact JSON text. The keys are the full published set. Order: the language files in index order,
 * then `static/v2/index.json` (for determinism only; the publisher decides the write order).
 */
export type V2Files = ReadonlyMap<string, string>;
