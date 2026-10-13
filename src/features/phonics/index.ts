// Phonics: graphemes, phonemes, sounds (grapheme–phoneme correspondences) and words (spec 009).
import type { Router } from 'express';
import type { ObjectStore } from '@/shared/storage/object-store';
import { createPhonicsMedia, DEFAULT_MEDIA_LIMIT } from './phonics.media';
import {
  createGraphemesRouter,
  createPhonemesRouter,
  createPublicGraphemeAudioRouter,
  createPublicWordAudioRouter,
  createWordsRouter,
  type MediaLimits,
} from './phonics.routes';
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
export { PHONICS_OBJECT_PREFIXES } from './phonics.media';

/** Where sound and word audio are served without credentials, to any origin (spec 011; mounted by app.ts). */
export const PUBLIC_GRAPHEME_AUDIO_PATH = '/api/public/graphemes';
export const PUBLIC_WORD_AUDIO_PATH = '/api/public/words';
export { formatFtmReport, ftmSourceDir, seedFtm, type FtmSeedReport } from './phonics.seed-ftm';
export { createMockPhonicsRepository } from './phonics.repository.mock';
export { countPhonicsRows, createPostgresPhonicsRepository, seedPhonics } from './phonics.repository.postgres';
export { graphemeSoundsTable, graphemesTable, phonemesTable, wordSegmentsTable, wordsTable } from './phonics.schema';
export type { Grapheme, Phoneme, PhonemeRef, SegmentSound, Sound, Word, WordSegment } from './phonics.types';

export interface PhonicsModuleDeps extends PhonicsServiceDeps {
  /** Where grapheme images and sound/word audio are stored. */
  objects: ObjectStore;
  /** Upload limit per file (default 5 MB) and where uploads stream to. */
  mediaLimits?: { media?: number | undefined; tempRoot?: string | undefined } | undefined;
}

export interface PhonicsModule {
  graphemes: Router;
  phonemes: Router;
  words: Router;
  /** Mounted at PUBLIC_GRAPHEME_AUDIO_PATH: public, any origin. */
  publicGraphemeAudio: Router;
  /** Mounted at PUBLIC_WORD_AUDIO_PATH: public, any origin. */
  publicWordAudio: Router;
  /** Graphemes + phonemes + words of a language, for the languages feature's delete guard. */
  countForLanguage: (languageCode: string) => Promise<number>;
}

/** Composition root for the phonics feature. */
export function phonicsModule({ objects, mediaLimits = {}, ...deps }: PhonicsModuleDeps): PhonicsModule {
  const service = createPhonicsService(deps);
  const media = createPhonicsMedia({ repository: deps.repository, objects, service, ...(deps.now ? { now: deps.now } : {}) });
  const limits: MediaLimits = { media: mediaLimits.media ?? DEFAULT_MEDIA_LIMIT, tempRoot: mediaLimits.tempRoot };
  return {
    graphemes: createGraphemesRouter(service, media, limits),
    phonemes: createPhonemesRouter(service),
    words: createWordsRouter(service, media, limits),
    publicGraphemeAudio: createPublicGraphemeAudioRouter(media),
    publicWordAudio: createPublicWordAudioRouter(media),
    countForLanguage: service.countForLanguage,
  };
}
