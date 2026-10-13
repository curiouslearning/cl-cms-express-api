// Phonics: graphemes, phonemes, sounds (grapheme–phoneme correspondences) and words (spec 009).
import type { Router } from 'express';
import { createGraphemesRouter, createPhonemesRouter, createWordsRouter } from './phonics.routes';
import { createPhonicsService, type PhonicsServiceDeps } from './phonics.service';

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
export type { Grapheme, Phoneme, PhonemeRef, SegmentSound, Sound, Word, WordSegment } from './phonics.types';

export interface PhonicsModule {
  graphemes: Router;
  phonemes: Router;
  words: Router;
  /** Graphemes + phonemes + words of a language, for the languages feature's delete guard. */
  countForLanguage: (languageCode: string) => Promise<number>;
}

/** Composition root for the phonics feature. */
export function phonicsModule(deps: PhonicsServiceDeps): PhonicsModule {
  const service = createPhonicsService(deps);
  return {
    graphemes: createGraphemesRouter(service),
    phonemes: createPhonemesRouter(service),
    words: createWordsRouter(service),
    countForLanguage: service.countForLanguage,
  };
}
