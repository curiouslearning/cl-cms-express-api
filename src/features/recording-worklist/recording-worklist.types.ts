import type { AppAssetCheck } from '@/features/language-assets';
import type { AssetToRecord, RecordedType } from '@/features/library';

// Public types of the recording worklist (Git Issue #41): what `GET /api/languages/{code}/worklist` answers.

/** A game switched on in the language, and what it still needs (its check of CLT-129). */
export interface WorklistGame extends Pick<AppAssetCheck, 'appId' | 'title' | 'status' | 'message'> {
  /** How many more items its rules ask for that pass their checks, recorded ones included; 0 when every rule is met. An upper bound when rules overlap. */
  short: number;
  /** How many items of the whole worklist this game needs recorded. An upper bound: letters that share an unrecorded sound all count, and one recording can settle a phoneme for all of them. */
  toRecord: number;
  /** How many items its rules ask for beyond those in the library that match them (type and filter), summed over the rules: an upper bound, as one new item can count for several rules. */
  notInLibrary: number;
}

/** A library item that is not fully recorded. */
export interface WorklistItem extends Omit<AssetToRecord, 'sounds'> {
  /** The games switched on in the language with a rule that is short of items and fails this one for its recording. */
  neededBy: Pick<AppAssetCheck, 'appId' | 'title'>[];
  /** A letter's unrecorded sounds, each a recording to upload; null for every other type. */
  sounds: Omit<NonNullable<AssetToRecord['sounds']>[number], 'phonemeKey'>[] | null;
}

export interface RecordingWorklist {
  languageCode: string;
  /** Items per type in the whole worklist, whatever the filter. */
  counts: Record<RecordedType, number>;
  /** The games switched on in the language, in the app list's order. */
  games: WorklistGame[];
  /** The page: what a game needs first, then letters, syllables, words, sentences, each by text. */
  items: WorklistItem[];
  /** Items that match the filter. */
  total: number;
  limit: number;
  offset: number;
}
