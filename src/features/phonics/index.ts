// Phonics: graphemes, phonemes, sounds (grapheme–phoneme correspondences) and words (spec 009).
export type {
  GraphemeRecord,
  PhonemeRecord,
  PhonicsRepository,
  PhonicsSeed,
  SoundRecord,
  WordRecord,
  WordSegmentRecord,
} from './phonics.repository';
export { createMockPhonicsRepository } from './phonics.repository.mock';
export { createPostgresPhonicsRepository, seedPhonics } from './phonics.repository.postgres';
export { graphemeSoundsTable, graphemesTable, phonemesTable, wordSegmentsTable, wordsTable } from './phonics.schema';
