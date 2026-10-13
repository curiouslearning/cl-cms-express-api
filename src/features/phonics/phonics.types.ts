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
