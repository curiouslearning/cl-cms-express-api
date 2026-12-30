// The language library (spec 019, CLT-121): the asset registry with stable keys, syllables, sentences, the unified
// read API and snapshots.
import type { Router } from 'express';
import { createLibraryReadService, type LibraryReadService, type LibraryReferences } from './library.read.service';
import { createLibraryRouter } from './library.routes';
import { createSnapshotsService, type SnapshotsService } from './library.snapshots.service';
import type { LibraryRepository, SentenceRecord, SyllableRecord } from './library.repository';
import { createSentenceSchema, createSyllableSchema, updateSentenceSchema, updateSyllableSchema } from './library.validation';
import { createSentencesService, createSyllablesService, type LibraryServiceDeps, type SentencesService, type SyllablesService } from './library.service';
import { createTextAssetMedia, textAssetDraftTarget, type TextAssetMedia } from './library.media';
import type { AudioVersionsRepository } from './library.audio-versions.repository';
import type { ReviewsRepository } from './library.reviews.repository';
import { createProvenanceService, type ProvenanceService } from './library.provenance.service';
import { createReviewsService, type ReviewsService } from './library.reviews.service';
import { createAudioVersionsService, type AudioVersionsService } from './library.audio-versions.service';
import type { MediaDraftsRepository } from './library.media-drafts.repository';
import { createMediaDraftsService, type MediaDraftsService, type MediaDraftWriteTarget } from './library.media-drafts.service';
import { sentenceFacts, syllableFacts } from './library.facts';
import { projectLibraryReferences, type LibraryProjected, type LibraryReferenceType } from './library.projection';
import { createTemplateSentences, type TemplateSentences } from './library.template';
import type { Sentence, Syllable } from './library.types';
import { createPublicTextAssetAudioRouter, createTextAssetRouter } from './library.textassets.routes';
import { createUiTextsService, type UiTextsService, type UiTextsServiceDeps } from './library.uitexts.service';
import type { UiText } from './library.types';
import type { UiTextRecord } from './library.repository';
import { uiTextRoutes } from './library.uitexts.routes';
import { createUiTextSchema, updateUiTextSchema } from './library.validation';
import type { AssetRegistryWriter } from '@/shared/data/asset-registry';
import type { UnitHandle, UnitOfWork } from '@/shared/data/unit-of-work';
import { libraryOwnSources } from './library.sources';
import type { AssetSource } from './library.source';
import { DEFAULT_MEDIA_LIMIT, type MediaLimits } from '@/shared/http/media-types';
import type { ObjectStore } from '@/shared/storage/object-store';
export { libraryAssetsTable, libraryAudioVersionsTable, libraryGraphemeAudioTable, libraryMediaDraftsTable, libraryReviewsTable, librarySnapshotItemsTable, librarySnapshotsTable, sentencesTable, syllablesTable, uiTextsTable } from './library.schema';
export {
  createMockRegistry,
  createPostgresLibraryRepository,
  createPostgresRegistryWriter,
  countLibraryRows,
  type MockRegistry,
} from './library.registry';
export type { LibraryAssetRecord, LibraryRepository, SentenceRecord, SyllableRecord } from './library.repository';
export { libraryTools } from './mcp/library.tools';
export { createApplyGate } from './mcp/library.upsert.gate';
export type { LibraryToolDeps, RegistryAsset } from './mcp/library.tool-support';
export { baseKeyOf, slugOf } from './library.keys';
export { matchReferencesByKey, type ReferenceMatch, type SoundsPort } from './library.match';
export { seedLibrary } from './library.seed';
export { sentenceFacts, syllableFacts } from './library.facts';
export { LIBRARY_OBJECT_PREFIXES } from './library.media';
export {
  mockLibraryReferenceLocker,
  PUBLIC_SENTENCE_AUDIO_PATH,
  PUBLIC_SYLLABLE_AUDIO_PATH,
  type LibraryProjected,
  type LibraryReferenceType,
  type PublicTextAsset,
} from './library.projection';
export { lockLibraryReferenceTargets } from './library.textassets.postgres';
export { createMockAudioVersionsRepository } from './library.audio-versions.repository.mock';
export { createPostgresAudioVersionsRepository } from './library.audio-versions.repository.postgres';
export type { AudioVersionsRepository } from './library.audio-versions.repository';
export { REVIEW_STATES } from './library.reviews.repository';
export type { PreparedReview, ReviewsService } from './library.reviews.service';
export { createMockReviewsRepository } from './library.reviews.repository.mock';
export { createPostgresReviewsRepository, deleteReviewsOfLanguage } from './library.reviews.repository.postgres';
export type { ReviewsRepository } from './library.reviews.repository';
export { createMockMediaDraftsRepository } from './library.media-drafts.repository.mock';
export { createPostgresMediaDraftsRepository } from './library.media-drafts.repository.postgres';
export type { MediaDraftsRepository } from './library.media-drafts.repository';
export type { MediaDraft, MediaDraftsService, MediaDraftTarget, MediaDraftWriteTarget, MediaWriter } from './library.media-drafts.service';
export { isDraftWriter } from './library.media-drafts.service';

/** The public projections of syllable and sentence references (Git Issue #114), for the apps feature's start-up sync. */
export const libraryReferenceProjector =
  (repository: LibraryRepository) =>
  (languageCode: string, refs: readonly { type: LibraryReferenceType; id: string }[], base: string): Promise<Map<string, LibraryProjected>> =>
    projectLibraryReferences(repository, languageCode, refs, base);
export type { AssetSource, SourceItem } from './library.source';
export type { LibraryAssetDetailPart } from './library.types';
export type { TemplateSentence, TemplateSentences } from './library.template';
export type { LibraryAssetSummary, LibraryPage, LibrarySummary } from './library.types';
export { RECORDED_TYPES } from './library.read.service';
export type { AssetToRecord, LibraryReadService, LibraryReferences, OpenedLibrary, RecordedType, UsageLike } from './library.read.service';
export type { AssetProvenance, LibraryProvenance, LibraryProvenanceDraft, ProvenanceService } from './library.provenance.service';
export type { SnapshotsService } from './library.snapshots.service';
export type { SentencesService, SyllablesService } from './library.service';
export type { UiTextsService } from './library.uitexts.service';

export interface LibraryModuleDeps extends LibraryServiceDeps {
  /** Where the audio files are stored. */
  objects: ObjectStore;
  /** Upload limit per file (default 5 MB) and where uploads stream to. */
  mediaLimits?: { media?: number | undefined; tempRoot?: string | undefined } | undefined;
  /** Supplied by the apps feature (wired in app.ts): where an asset is used. */
  references: LibraryReferences;
  /** The other features' assets; phonics supplies graphemes, phonemes and words (wired in src/app.ts). */
  sources: readonly AssetSource[];
  /** The UI text import's all-or-nothing unit and the registry writer it calls inside it (Git Issue #43). */
  unitOfWork: UnitOfWork;
  registryWriter: AssetRegistryWriter<UnitHandle>;
  /** Every language with its status, for the UI text audit (Git Issue #43). */
  listLanguages: UiTextsServiceDeps['listLanguages'];
  /** Pictures and recordings a token wrote (Git Issue #83), and the grapheme and word media an accept writes (phonics, wired in app.ts). */
  mediaDrafts: MediaDraftsRepository;
  /** Every recording that was served (Git Issue #39). */
  audioVersions: AudioVersionsRepository;
  /** The review history of assets and recordings (Git Issue #40). */
  reviews: ReviewsRepository;
  draftTargets: { grapheme: MediaDraftWriteTarget; word: MediaDraftWriteTarget };
}

/** The services the library's MCP tools call (wired by src/app.ts). */
export interface LibraryServices {
  read: LibraryReadService;
  snapshots: SnapshotsService;
  syllables: SyllablesService;
  sentences: SentencesService;
  /** Audio uploads and the deletes that remove the audio file too. */
  syllableMedia: TextAssetMedia<Syllable, SyllableRecord>;
  sentenceMedia: TextAssetMedia<Sentence, SentenceRecord>;
  /** The parent app's UI text (Git Issue #43) and its recordings. */
  uiTexts: UiTextsService;
  uiTextMedia: TextAssetMedia<UiText, UiTextRecord>;
  /** A token's pictures and recordings, waiting for a signed-in editor (Git Issue #83). */
  mediaDrafts: MediaDraftsService;
  /** The numbered recordings (Git Issue #39). */
  audioVersions: AudioVersionsService;
  /** Review states and comments (Git Issue #40). */
  reviews: ReviewsService;
  /** What a language's library was when something was made from it (Git Issue #58). */
  provenance: ProvenanceService;
}

export interface LibraryModule {
  /** The service layer, for other entry points than REST (the MCP tools). */
  services: LibraryServices;
  /** Mounted at /api/library. */
  library: Router;
  /** Mounted at /api/syllables. */
  syllables: Router;
  /** Mounted at /api/sentences. */
  sentences: Router;
  /** Mounted at /api/ui-texts (Git Issue #43). */
  uiTexts: Router;
  /** Mounted at PUBLIC_SYLLABLE_AUDIO_PATH and PUBLIC_SENTENCE_AUDIO_PATH: public, any origin (Git Issue #114). */
  publicSyllableAudio: Router;
  publicSentenceAudio: Router;
  /** Rows the library owns in a language, for the languages feature's delete guard. */
  countForLanguage: (languageCode: string) => Promise<number>;
  /** Recordings kept for a language and the sets of them letters had (Git Issue #39), for the same guard. */
  countRecordings: (languageCode: string) => Promise<number>;
  /**
   * Live registry rows per language as the completeness counts of the Language resource (spec 020), in one grouped
   * query; a language with no rows is absent (it reads as zeros). `languageCodes` limits it to those languages.
   */
  liveCounts: (languageCodes?: readonly string[]) => Promise<Map<string, LiveLibraryCounts>>;
  /** Sentences as the "seed a language from a template" workflow reads and writes them (spec 020; wired in app.ts). */
  templateSentences: TemplateSentences;
  /** The public projections of syllable and sentence references in a language (Git Issue #114), for the apps feature. */
  projectReferences: (languageCode: string, refs: readonly { type: LibraryReferenceType; id: string }[], base: string) => Promise<Map<string, LibraryProjected>>;
}

/** Graphemes, phonemes, words and sentences of a language library (syllables are not part of the completeness counts). */
export interface LiveLibraryCounts {
  graphemes: number;
  phonemes: number;
  words: number;
  sentences: number;
}

/** Composition root for the library feature. */
export function libraryModule({ sources, objects, mediaLimits = {}, references, unitOfWork, registryWriter, mediaDrafts: mediaDraftsRepository, audioVersions: audioVersionsRepository, reviews: reviewsRepository, draftTargets, ...deps }: LibraryModuleDeps): LibraryModule {
  const syllables = createSyllablesService(deps);
  const sentences = createSentencesService(deps);
  const uiTexts = createUiTextsService({ ...deps, unitOfWork, registry: registryWriter });
  const uiTextMedia = createTextAssetMedia({
    prefix: 'ui-texts',
    label: 'UI text',
    store: deps.repository.uiTexts,
    service: uiTexts,
    objects,
    ...(deps.now ? { now: deps.now } : {}),
  });
  // The drafts and versions services are built below; the media only call them once they exist.
  const managedAs = (assetType: 'syllable' | 'sentence') => ({ assetType, drafts: () => mediaDrafts, versions: () => audioVersions });
  const syllableMedia = createTextAssetMedia({
    prefix: 'syllables',
    label: 'Syllable',
    store: deps.repository.syllables,
    service: syllables,
    objects,
    managed: managedAs('syllable'),
    ...(deps.now ? { now: deps.now } : {}),
  });
  const sentenceMedia = createTextAssetMedia({
    prefix: 'sentences',
    label: 'Sentence',
    store: deps.repository.sentences,
    service: sentences,
    objects,
    managed: managedAs('sentence'),
    ...(deps.now ? { now: deps.now } : {}),
  });
  const limits: MediaLimits = { media: mediaLimits.media ?? DEFAULT_MEDIA_LIMIT, tempRoot: mediaLimits.tempRoot };
  const targets = {
    ...draftTargets,
    syllable: textAssetDraftTarget(deps.repository.syllables, syllableFacts, deps.now),
    sentence: textAssetDraftTarget(deps.repository.sentences, sentenceFacts, deps.now),
  };
  const reviews = createReviewsService({
    repository: reviewsRepository,
    findAsset: (id) => deps.repository.findAsset(id),
    contentMarker: (id) => read.contentMarker(id),
    findAudioVersion: (id) => audioVersionsRepository.find(id),
    ...(deps.now ? { now: deps.now } : {}),
  });
  const audioVersions = createAudioVersionsService({
    repository: audioVersionsRepository,
    objects,
    unitOfWork,
    registry: registryWriter,
    targets,
    findAsset: (id) => deps.repository.findAsset(id),
    soundAudioOf: (fingerprint) => deps.repository.soundAudioOf(fingerprint),
    acceptedDraft: (objectKey) => mediaDraftsRepository.findAccepted(objectKey),
    reviewsOf: (assetId, marker) => reviews.ofRecordings(assetId, marker),
    contentMarker: (assetId) => read.contentMarker(assetId),
    ...(deps.now ? { now: deps.now } : {}),
  });
  const mediaDrafts = createMediaDraftsService({
    repository: mediaDraftsRepository,
    objects,
    unitOfWork,
    registry: registryWriter,
    targets,
    versions: audioVersions,
    ...(deps.now ? { now: deps.now } : {}),
  });
  const snapshots = createSnapshotsService({
    ...deps,
    settleAudio: async (languageCode) => {
      for (const id of await deps.repository.graphemesWithoutSoundAudio(languageCode)) await audioVersions.adopt('grapheme', id);
    },
  });
  const allSources = [...sources, ...libraryOwnSources(deps.repository)];
  const provenance = createProvenanceService({
    snapshots,
    items: async (languageCode) => (await Promise.all(allSources.map((source) => source.list(languageCode)))).flat(),
    reviews: reviewsRepository,
    audioVersions: audioVersionsRepository,
    soundAudioOf: (fingerprint) => deps.repository.soundAudioOf(fingerprint),
  });
  const read = createLibraryReadService({
    latestSnapshotId: snapshots.latestId,
    registry: deps.repository,
    references,
    sources: allSources,
    pendingMediaDrafts: (ids) => mediaDrafts.pending(ids),
    pendingMediaDraftCounts: (languageCode) => mediaDrafts.pendingCounts(languageCode),
    currentReviews: (languageCode) => reviewsRepository.currentByLanguage(languageCode),
    currentReview: async (assetId) => (await reviewsRepository.currentOf(assetId)).find((review) => review.audioVersionId === null),
  });
  return {
    services: { read, snapshots, syllables, sentences, syllableMedia, sentenceMedia, uiTexts, uiTextMedia, mediaDrafts, audioVersions, reviews, provenance },
    library: createLibraryRouter(read, snapshots, mediaDrafts, audioVersions, reviews),
    syllables: createTextAssetRouter({
      service: syllables,
      createSchema: createSyllableSchema,
      updateSchema: updateSyllableSchema,
      audio: { media: syllableMedia, limits },
      usages: (id) => references.usages([{ type: 'syllable', id }]),
    }),
    sentences: createTextAssetRouter({
      service: sentences,
      createSchema: createSentenceSchema,
      updateSchema: updateSentenceSchema,
      audio: { media: sentenceMedia, limits },
      usages: (id) => references.usages([{ type: 'sentence', id }]),
    }),
    uiTexts: createTextAssetRouter({
      service: uiTexts,
      createSchema: createUiTextSchema,
      updateSchema: updateUiTextSchema,
      audio: { media: uiTextMedia, limits },
      usages: (id) => references.usages([{ type: 'ui_text', id }]),
      before: uiTextRoutes(uiTexts),
    }),
    publicSyllableAudio: createPublicTextAssetAudioRouter(syllableMedia),
    publicSentenceAudio: createPublicTextAssetAudioRouter(sentenceMedia),
    templateSentences: createTemplateSentences(sentences),
    projectReferences: (languageCode, refs, base) => projectLibraryReferences(deps.repository, languageCode, refs, base),
    liveCounts: async (languageCodes) => {
      const live = await deps.repository.countLive(languageCodes);
      return new Map(
        [...live].map(([code, byType]) => [
          code,
          { graphemes: byType.grapheme ?? 0, phonemes: byType.phoneme ?? 0, words: byType.word ?? 0, sentences: byType.sentence ?? 0 },
        ]),
      );
    },
    countRecordings: async (languageCode) => (await audioVersionsRepository.countByLanguage(languageCode)) + (await deps.repository.countSoundAudio(languageCode)),
    countForLanguage: async (languageCode) =>
      (await deps.repository.syllables.count(languageCode)) + (await deps.repository.sentences.count(languageCode)) + (await deps.repository.uiTexts.count(languageCode)),
  };
}
