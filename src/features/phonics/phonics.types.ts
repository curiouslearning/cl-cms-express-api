// Public API types of contract v1 (specs/009-phonics/contracts/graphemes-words-contract.md).

/** A phoneme as a sound carries it. */
export interface PhonemeRef {
  id: string;
  /** e.g. "c" or "/k/". */
  label: string;
  ipa: string | null;
}

/** A sound of a language. */
export interface Phoneme extends PhonemeRef {
  languageCode: string;
}

/** One grapheme making one phoneme (a grapheme–phoneme correspondence); holds the audio. */
export interface Sound {
  id: string;
  graphemeId: string;
  phoneme: PhonemeRef;
  hasAudio: boolean;
  /** Absolute link to the audio on the public endpoint (spec 011); null exactly when `hasAudio` is false. */
  publicAudioUrl: string | null;
  sortOrder: number;
}

/** A written unit of a language ("c", "sh", "ane"). */
export interface Grapheme {
  id: string;
  languageCode: string;
  text: string;
  notes: string;
  hasImage: boolean;
  /** Ordered by `sortOrder` (ties: creation, then id). */
  sounds: Sound[];
  createdAt: string;
  updatedAt: string;
}

/** A sound as a word segment carries it, with its grapheme's text. */
export interface SegmentSound extends Sound {
  graphemeText: string;
}

export interface WordSegment {
  position: number;
  sound: SegmentSound;
}

export interface Word {
  id: string;
  languageCode: string;
  text: string;
  hasAudio: boolean;
  /** Absolute link to the audio on the public endpoint (spec 011); null exactly when `hasAudio` is false. */
  publicAudioUrl: string | null;
  /** By position (0…n-1). */
  segments: WordSegment[];
  createdAt: string;
  /** Changes with the text, segments or audio. */
  updatedAt: string;
}
