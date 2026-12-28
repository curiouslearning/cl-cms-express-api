// Phonics: graphemes, phonemes, sounds (grapheme–phoneme correspondences) and words (spec 009).
import type { Router } from 'express';
import type { ObjectStore } from '@/shared/storage/object-store';
import { createPhonicsDraftTargets, createPhonicsMedia, DEFAULT_MEDIA_LIMIT, type PhonicsAudioVersions, type PhonicsDraftTarget, type PhonicsMedia, type PhonicsMediaDrafts } from './phonics.media';
import {
  createGraphemesRouter,
  createPhonemesRouter,
  createPublicGraphemeAudioRouter,
  createPublicWordAudioRouter,
  createWordsRouter,
  type MediaLimits,
} from './phonics.routes';
import { phonicsLibrarySource, type PhonicsLibrarySource } from './phonics.library-source';
import { projectReferences, type Projected, type ReferenceTarget } from './phonics.projection';
import { createPhonicsBatchWriter, type PhonicsBatchWriter } from './phonics.batch';
import { createPhonicsService, type PhonicsService, type PhonicsServiceDeps } from './phonics.service';
import { createTemplateWords, type TemplateWords } from './phonics.template';

export type {
  GraphemeRecord,
  PhonemeRecord,
  PhonicsRepository,
  PhonicsSeed,
  SoundRecord,
  WordRecord,
  WordSegmentRecord,
} from './phonics.repository';
export type { PhonicsLibrarySource } from './phonics.library-source';
export type { TemplateWord, TemplateWords } from './phonics.template';
export { PHONICS_OBJECT_PREFIXES } from './phonics.media';
export { PUBLIC_GRAPHEME_AUDIO_PATH, PUBLIC_WORD_AUDIO_PATH } from './phonics.service';
export { formatFtmReport, ftmSourceDir, seedFtm, type FtmSeedReport } from './phonics.seed-ftm';
export { createMockPhonicsRepository, mockDeleteGraphemeBehindGuard } from './phonics.repository.mock';
export { phonicsFixtures } from './phonics.fixtures';
export { graphemeFacts, phonemeFacts, wordFacts } from './phonics.registry';
export { countPhonicsRows, createPostgresPhonicsRepository, lockReferenceTargets, seedPhonics } from './phonics.repository.postgres';
export { normalizeTags } from './phonics.repository';
export type { ReferenceTargetKey } from './phonics.repository';
export { graphemeSoundsTable, graphemesTable, phonemesTable, wordSegmentsTable, wordsTable } from './phonics.schema';
export type { Grapheme, Phoneme, PhonemeRef, SegmentSound, Sound, Usage, Word, WordSegment } from './phonics.types';
export type { PhonicsBatchWriter } from './phonics.batch';
export { phonicsFields } from './phonics.validation';
export type { PhonicsService, ReferencePorts } from './phonics.service';
export {
  referenceKey,
  type Projected,
  type PublicGrapheme,
  type PublicGraphemeSound,
  type PublicProjection,
  type PublicSound,
  type PublicWord,
  type ReferenceTarget,
  type ReferenceType,
} from './phonics.projection';

/** The public projections of references (spec 017), for the apps feature's start-up sync (wired in app.ts). */
export const phonicsReferenceProjector =
  (repository: PhonicsServiceDeps['repository']) =>
  (languageCode: string, refs: readonly ReferenceTarget[], base: string): Promise<Map<string, Projected>> =>
    projectReferences(repository, languageCode, refs, base);

/**
 * The mock counterpart of `lockReferenceTargets`: which referenced rows still exist (the in-memory repositories
 * serialise through the shared keyed lock instead of row locks).
 */
export const mockReferenceLocker =
  (repository: PhonicsServiceDeps['repository']) =>
  async (targets: readonly ReferenceTarget[]): Promise<Set<string>> => {
    const found = new Set<string>();
    for (const { type, id } of targets) {
      const row =
        type === 'grapheme' ? await repository.findGrapheme(id) : type === 'word' ? await repository.findWord(id) : await repository.findSound(id);
      if (row) found.add(`${type}:${id}`);
    }
    return found;
  };

export interface PhonicsModuleDeps extends PhonicsServiceDeps {
  /** Where grapheme images and sound/word audio are stored. */
  objects: ObjectStore;
  /** Upload limit per file (default 5 MB) and where uploads stream to. */
  mediaLimits?: { media?: number | undefined; tempRoot?: string | undefined } | undefined;
  /** PUBLIC_API_BASE: the origin of every `publicAudioUrl` (default: the request's origin). */
  publicApiBase?: string | undefined;
  /** The library's media drafts: a token's picture or recording waits for a person (Git Issue #83; wired in app.ts). */
  mediaDrafts?: PhonicsMediaDrafts | undefined;
  /** The library's numbered recordings: a person's upload is the next one, and none is lost (Git Issue #39; wired in app.ts). */
  audioVersions: PhonicsAudioVersions;
}

/** The services the library's MCP tools call (wired by src/app.ts). */
export interface PhonicsServices {
  phonics: PhonicsService;
  /** Uploads, and the deletes that remove their files too. */
  media: PhonicsMedia;
  /** The phonics half of a bulk write (spec 021): plain items in, the repository's batch writes out. */
  batch: PhonicsBatchWriter;
}

export interface PhonicsModule {
  /** The service layer, for other entry points than REST (the MCP tools). */
  services: PhonicsServices;
  graphemes: Router;
  phonemes: Router;
  words: Router;
  /** Mounted at PUBLIC_GRAPHEME_AUDIO_PATH: public, any origin. */
  publicGraphemeAudio: Router;
  /** Mounted at PUBLIC_WORD_AUDIO_PATH: public, any origin. */
  publicWordAudio: Router;
  /** Graphemes + phonemes + words of a language, for the languages feature's delete guard. */
  countForLanguage: (languageCode: string) => Promise<number>;
  /** The public projections of references in a language (spec 017), for the apps feature. */
  projectReferences: (languageCode: string, refs: readonly ReferenceTarget[], base: string) => Promise<Map<string, Projected>>;
  /** Graphemes, phonemes and words as library assets (spec 019), for the library feature (wired in app.ts). */
  librarySource: PhonicsLibrarySource;
  /** Words as the "seed a language from a template" workflow reads and writes them (spec 020; wired in app.ts). */
  templateWords: TemplateWords;
  /** Grapheme and word media as a person's accept of a token's media draft writes them (Git Issue #83; wired in app.ts). */
  draftTargets: { grapheme: PhonicsDraftTarget; word: PhonicsDraftTarget };
}

/** Composition root for the phonics feature. */
export function phonicsModule({ objects, mediaLimits = {}, publicApiBase, mediaDrafts, audioVersions, ...deps }: PhonicsModuleDeps): PhonicsModule {
  const service = createPhonicsService(deps);
  const media = createPhonicsMedia({ repository: deps.repository, objects, service, drafts: mediaDrafts, audioVersions, ...(deps.now ? { now: deps.now } : {}) });
  const limits: MediaLimits = { media: mediaLimits.media ?? DEFAULT_MEDIA_LIMIT, tempRoot: mediaLimits.tempRoot };
  return {
    services: { phonics: service, media, batch: createPhonicsBatchWriter({ repository: deps.repository, ...(deps.now ? { now: deps.now } : {}), ...(deps.generateId ? { generateId: deps.generateId } : {}) }) },
    graphemes: createGraphemesRouter(service, media, limits, publicApiBase),
    phonemes: createPhonemesRouter(service),
    words: createWordsRouter(service, media, limits, publicApiBase),
    publicGraphemeAudio: createPublicGraphemeAudioRouter(media),
    publicWordAudio: createPublicWordAudioRouter(media),
    countForLanguage: service.countForLanguage,
    projectReferences: (languageCode, refs, base) => projectReferences(deps.repository, languageCode, refs, base),
    librarySource: phonicsLibrarySource(deps.repository),
    templateWords: createTemplateWords(deps.repository, service),
    draftTargets: createPhonicsDraftTargets(deps.repository, deps.now),
  };
}
