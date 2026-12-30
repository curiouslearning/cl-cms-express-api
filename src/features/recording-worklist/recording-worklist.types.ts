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

/**
 * What games ask for that the library does not have, worked out at each read and never stored: so many new items of one
 * kind. Not an item: which ones is for the person who creates them. It leaves the list once the library has as many, not
 * counting an item whose text is too long for the rule (unless every matching item must pass).
 */
export interface WorklistToCreate {
  type: RecordedType;
  /** How many at most (never 0): one new item can count for several lines. */
  upTo: number;
  /** The tag an item needs to count (words only); null when any item of the type does. */
  tag: string | null;
  /** The longest text, in characters as a reader sees them; null without a limit. */
  maxTextLength: number | null;
  /** The games switched on in the language that ask for them. */
  neededBy: Pick<AppAssetCheck, 'appId' | 'title'>[];
}

export interface RecordingWorklist {
  languageCode: string;
  /** Items per type in the whole worklist, whatever the filter. */
  counts: Record<RecordedType, number>;
  /** The games switched on in the language, in the app list's order. */
  games: WorklistGame[];
  /** What matches the filter of what is still to be created, whatever the page; not counted in `counts` or `total`. */
  toCreate: WorklistToCreate[];
  /** The page: what a game needs first, then letters, syllables, words, sentences, each by text. */
  items: WorklistItem[];
  /** Items that match the filter. */
  total: number;
  limit: number;
  offset: number;
}
