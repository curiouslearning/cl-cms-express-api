import type { GraphemeRecord, PhonemeRecord, PhonicsSeed, SoundRecord } from './phonics.repository';

/** The base seed's language (the languages fixtures' English). */
export const BASE_LANGUAGE = 'en';

export const BASE_LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');

const SEEDED_AT = '2026-10-13T00:00:00.000Z';

/** Fixed, readable UUIDs: `<prefix>-0000-4000-8000-0000000000NN`, NN = the letter's position 01…26 (research R2). */
const fixedId = (prefix: string, letter: string): string => {
  const position = BASE_LETTERS.indexOf(letter) + 1;
  if (position === 0) throw new Error(`"${letter}" is not a base letter`);
  return `${prefix}-0000-4000-8000-${String(position).padStart(12, '0')}`;
};

/** Ids of the base seed's rows for a letter a–z. */
export const baseGraphemeId = (letter: string): string => fixedId('10000000', letter);
export const basePhonemeId = (letter: string): string => fixedId('20000000', letter);
export const baseSoundId = (letter: string): string => fixedId('30000000', letter);

/**
 * Base seed (mock data and `db:seed`): English letters a–z, each a grapheme with one phoneme (label = the letter,
 * no IPA) and one sound, no files, no words.
 */
export const phonicsFixtures = (): PhonicsSeed => {
  const at = (): Date => new Date(SEEDED_AT);
  const graphemes = BASE_LETTERS.map(
    (letter): GraphemeRecord => ({
      id: baseGraphemeId(letter),
      languageCode: BASE_LANGUAGE,
      text: letter,
      notes: '',
      imageKey: null,
      imageType: null,
      imageFingerprint: null,
      imageBytes: null,
      createdAt: at(),
      updatedAt: at(),
    }),
  );
  const phonemes = BASE_LETTERS.map(
    (letter): PhonemeRecord => ({
      id: basePhonemeId(letter),
      languageCode: BASE_LANGUAGE,
      label: letter,
      ipa: null,
      createdAt: at(),
      updatedAt: at(),
    }),
  );
  const sounds = BASE_LETTERS.map(
    (letter): SoundRecord => ({
      id: baseSoundId(letter),
      graphemeId: baseGraphemeId(letter),
      phonemeId: basePhonemeId(letter),
      audioKey: null,
      audioType: null,
      audioFingerprint: null,
      audioBytes: null,
      sortOrder: 0,
      createdAt: at(),
      updatedAt: at(),
    }),
  );
  return { graphemes, phonemes, sounds, words: [], segments: [] };
};
