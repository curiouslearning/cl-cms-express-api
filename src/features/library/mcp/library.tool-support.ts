import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AppError, BadRequestError, NotFoundError, PayloadTooLargeError, ReferencedError, UnsupportedMediaTypeError, ValidationError } from '@/shared/http/errors';
import { acceptedTypes, DEFAULT_MEDIA_LIMIT, mediaType, type MediaKind } from '@/shared/http/media-types';
import type { ZodType } from 'zod';
import type { Logger } from '@/shared/http/logging';
import type { MediaWriter } from '../library.media-drafts.service';
import type { UploadedFile } from '@/shared/http/multipart';
import type { LibraryAssetDetail, LibraryAssetSummary } from '../library.types';
import type { ApplyGate } from './library.upsert.gate';
import type { AssetRegistryWriter, AssetType, SoundAudio } from '@/shared/data/asset-registry';
import type { UnitHandle, UnitOfWork } from '@/shared/data/unit-of-work';
import type { SentenceRecord, SyllableRecord, TextAssetRepository, UiTextRecord } from '../library.repository';

import type { AudioVersionsService } from '../library.audio-versions.service';
import type { LibraryReadService } from '../library.read.service';
import type { ReviewsService } from '../library.reviews.service';
import type { SentencesService, SyllablesService } from '../library.service';
import type { UiTextsService } from '../library.uitexts.service';
import type { SnapshotsService } from '../library.snapshots.service';
import type { AssetTypeAdapter } from './asset-types/adapter';
import type { ReferenceForm } from './library.references';
import type { AssetRef } from './library.tool-schemas';

/** A live registry row with the fingerprints the upsert plan hashes. */
export interface RegistryRow extends RegistryAsset {
  contentFingerprint: string;
  audioFingerprint: string | null;
}

/** The phonics half of a bulk write: structurally `PhonicsBatchWriter` (src/app.ts passes it in; the library never imports phonics). */
export interface PhonicsBatchPort {
  insertPhonemes: (unit: UnitHandle, language: string, items: readonly { label: string; ipa: string | null }[]) => Promise<string[]>;
  updatePhonemes: (unit: UnitHandle, items: readonly { id: string; label?: string; ipa?: string | null }[]) => Promise<void>;
  insertGraphemes: (unit: UnitHandle, language: string, items: readonly { text: string; notes: string }[]) => Promise<string[]>;
  updateGraphemes: (unit: UnitHandle, items: readonly { id: string; text?: string; notes?: string }[]) => Promise<void>;
  insertGraphemeSounds: (unit: UnitHandle, items: readonly { graphemeId: string; phonemeId: string; sortOrder: number }[]) => Promise<string[]>;
  lockAssets: (unit: UnitHandle, kind: 'phoneme' | 'grapheme' | 'word', ids: readonly string[]) => Promise<void>;
  nextSoundOrders: (unit: UnitHandle, graphemeIds: readonly string[]) => Promise<Map<string, number>>;
  insertWords: (unit: UnitHandle, language: string, items: readonly { text: string; gloss: string | null; tags: readonly string[] }[]) => Promise<string[]>;
  updateWords: (unit: UnitHandle, items: readonly { id: string; text?: string; gloss?: string | null; tags?: readonly string[] }[]) => Promise<void>;
  setWordSegments: (unit: UnitHandle, items: readonly { wordId: string; soundIds: readonly string[] }[]) => Promise<void>;
  registryFacts: (unit: UnitHandle, ids: readonly string[]) => Promise<{ id: string; languageCode: string; text: string; contentFingerprint: string; audioFingerprint: string | null; soundAudio?: readonly SoundAudio[] }[]>;
}

/** The text asset repository's batch methods (a syllable or sentence kind). */
export type TextAssetBatchPort<R extends { id: string }> = Pick<TextAssetRepository<R & { languageCode: string; text: string }>, 'insertMany' | 'updateMany' | 'findMany' | 'lockMany'>;

/** What a bulk write needs besides the services: all of it plain ports, wired in src/app.ts. */
export interface UpsertDeps {
  unitOfWork: UnitOfWork;
  /** Limits applies in this process (MCP_UPSERT_CONCURRENCY); src/app.ts builds one gate for the process. */
  gate: ApplyGate;
  registry: AssetRegistryWriter<UnitHandle>;
  phonics: PhonicsBatchPort;
  syllables: TextAssetBatchPort<SyllableRecord>;
  sentences: TextAssetBatchPort<SentenceRecord>;
  uiTexts: TextAssetBatchPort<UiTextRecord>;
  now: () => Date;
  generateId: () => string;
}

/** A live registry row, as the key and id lookups return it. */
export interface RegistryAsset {
  id: string;
  key: string;
  type: AssetType;
  languageCode: string;
}

/** What the library tools use of phonics (src/app.ts wires the phonics service in; the library never imports phonics). */
export interface PhonemeView {
  id: string;
  languageCode: string;
  label: string;
  ipa: string | null;
}
export interface SoundView {
  id: string;
  graphemeId: string;
  phoneme: { id: string; label: string; ipa: string | null };
  hasAudio: boolean;
  publicAudioUrl: string | null;
  sortOrder: number;
}
export interface GraphemeView {
  id: string;
  languageCode: string;
  text: string;
  notes: string;
  hasImage: boolean;
  sounds: SoundView[];
  createdAt: string;
  updatedAt: string;
}
export interface WordView {
  id: string;
  languageCode: string;
  text: string;
  gloss: string | null;
  tags: string[];
  hasAudio: boolean;
  publicAudioUrl: string | null;
  segments: { position: number; sound: SoundView & { graphemeText: string } }[];
  createdAt: string;
  updatedAt: string;
}
export interface PhonicsToolPort {
  /** `base` is the origin of the audio URLs in the answer. */
  listGraphemes: (language: string, base: string) => Promise<GraphemeView[]>;
  listPhonemes: (language: string) => Promise<PhonemeView[]>;
  getGrapheme: (id: string, base: string) => Promise<GraphemeView>;
  listWords: (language: string, base: string) => Promise<WordView[]>;
  createGrapheme: (input: { languageCode: string; text: string; notes: string }, base: string) => Promise<GraphemeView>;
  updateGrapheme: (id: string, input: { text?: string; notes?: string }, base: string) => Promise<GraphemeView>;
  /** Deletes the grapheme, its sounds and their files (refused while content references it or a word uses a sound). */
  removeGrapheme: (id: string, by: MediaWriter) => Promise<void>;
  createWord: (input: { languageCode: string; text: string; segments: string[]; gloss?: string | null; tags?: string[] }, base: string) => Promise<WordView>;
  updateWord: (id: string, input: { text?: string; segments?: string[]; gloss?: string | null; tags?: string[] }, base: string) => Promise<WordView>;
  removeWord: (id: string, by: MediaWriter) => Promise<void>;
  addSound: (graphemeId: string, input: { phonemeId: string }, base: string) => Promise<SoundView>;
  updateSound: (graphemeId: string, soundId: string, input: { phonemeId?: string; sortOrder?: number }, base: string) => Promise<SoundView>;
  /** Removes the sound and its audio file (refused while content references it or a word segment uses it). */
  removeSound: (graphemeId: string, soundId: string, by: MediaWriter) => Promise<void>;
  createPhoneme: (input: { languageCode: string; label: string; ipa?: string | null }) => Promise<PhonemeView>;
  updatePhoneme: (id: string, input: { label?: string; ipa?: string | null }) => Promise<PhonemeView>;
  deletePhoneme: (id: string) => Promise<void>;
  /**
   * Stores the file (type, size and content already checked by the caller; the media layer checks them again) and
   * returns nothing: the tools re-read the asset. `by` is the token's owner: the file is a media draft a person accepts
   * (Git Issue #83), and a token never removes a served file (403).
   */
  setSoundAudio: (graphemeId: string, soundId: string, file: UploadedFile, base: string, by: MediaWriter, note?: string | null) => Promise<unknown>;
  removeSoundAudio: (graphemeId: string, soundId: string, by: MediaWriter) => Promise<void>;
  setWordAudio: (wordId: string, file: UploadedFile, base: string, by: MediaWriter, note?: string | null) => Promise<unknown>;
  removeWordAudio: (wordId: string, by: MediaWriter) => Promise<void>;
  setGraphemeImage: (graphemeId: string, file: UploadedFile, base: string, by: MediaWriter) => Promise<unknown>;
  removeGraphemeImage: (graphemeId: string, by: MediaWriter) => Promise<void>;
}

/** The audio uploads of a text asset kind, and the delete that removes the file too. */
export interface AudioMedia {
  putAudio: (id: string, file: UploadedFile, by: MediaWriter, note?: string | null) => Promise<unknown>;
  deleteAudio: (id: string, by?: MediaWriter) => Promise<void>;
  deleteAsset: (id: string, by?: MediaWriter) => Promise<unknown>;
}

/** The library services the tools call (the service layer, never a REST route). */
export interface LibraryToolServices {
  read: LibraryReadService;
  snapshots: SnapshotsService;
  syllables: SyllablesService;
  sentences: SentencesService;
  /** Deletes the asset, then its audio object (what REST's DELETE does). */
  syllableMedia: AudioMedia;
  sentenceMedia: AudioMedia;
  /** UI text (Git Issue #43): the service, so its rules hold, and its media (deletes the text, then its recording). */
  uiTexts: UiTextsService;
  uiTextMedia: AudioMedia;
  /** Review states and comments, and the recordings they are about (Git Issue #40). */
  reviews: ReviewsService;
  audioVersions: AudioVersionsService;
}

export interface LibraryToolDeps {
  library: LibraryToolServices;
  phonics: PhonicsToolPort;
  /** Supplied by the languages feature (wired in src/app.ts). */
  languageExists: (code: string) => Promise<boolean>;
  /** The live registry row with this key (src/app.ts wires the library repository's `findAssetByKey`). */
  findAssetByKey: (key: string) => Promise<RegistryAsset | undefined>;
  /** The live registry row with this id (src/app.ts wires the library repository's `findAsset`). */
  findAssetById: (id: string) => Promise<RegistryAsset | undefined>;
  /** The size limit per media file (default 5 MB) and where decoded payloads are written before they are stored. */
  mediaLimits?: { media?: number | undefined; tempRoot?: string | undefined } | undefined;
  /** Every live registry row of a language with its fingerprints (src/app.ts wires the library repository's `listAssets`). */
  listAssets: (language: string) => Promise<RegistryRow[]>;
  /** What a bulk write needs: the unit of work, the registry writer and the narrow batch writers (src/app.ts wires them). */
  upsert: UpsertDeps;
  /** For warnings the tools log (a usages lookup that failed). */
  logger?: Logger;
  /** Adapters for further asset types, next to the built-in ones (a new type is one adapter; tests use it too). */
  extraAdapters?: readonly AssetTypeAdapter[];
  /** Further reference forms for the resolver (a new form is one entry; tests use it too). */
  extraReferenceForms?: readonly { slot: string; form: ReferenceForm }[];
}

/** A 400-class error naming the input field, as the REST layer raises them. */
export const invalidField = (path: string, message: string): ValidationError => new ValidationError(message, [{ path: [path], message }]);

/** An unknown `language` is a VALIDATION error on that field, never an empty result. */
export async function requireLanguage(deps: Pick<LibraryToolDeps, 'languageExists'>, language: string): Promise<void> {
  if (!(await deps.languageExists(language))) throw invalidField('language', `Unknown language "${language}"`);
}

/** An asset reference to the asset's id: an `id` as it is, a `key` through the registry (NOT_FOUND when unknown or retired). */
export async function resolveAssetId(deps: Pick<LibraryToolDeps, 'findAssetByKey'>, ref: AssetRef): Promise<string> {
  if (ref.id !== undefined) return ref.id;
  const row = ref.key === undefined ? undefined : await deps.findAssetByKey(ref.key);
  if (!row) throw new NotFoundError(`Library asset with key "${ref.key ?? ''}" not found`);
  return row.id;
}

/** Library audio and image links are paths on this API; tool results carry them absolute (`ctx.publicBase`). */
export const absoluteUrl = (base: string, url: string | null): string | null => (url === null || !url.startsWith('/') ? url : `${base}${url}`);

/** Parses `value` with `schema`; an invalid value is a VALIDATION error (a `ZodError` thrown from a handler would be INTERNAL). */
export function parseOrInvalid<T>(schema: ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.map(({ path, message }) => ({ path: path.filter((p): p is string | number => typeof p !== 'symbol'), message }));
  throw new ValidationError(issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; '), issues);
}

/** At most this many usages go into the details of a REFERENCED answer; `truncated` says there were more. */
export const MAX_USAGES_IN_DETAILS = 50;

/** 409 `REFERENCED` that carries the usages as well as the count (a REST client gets them from the usages route). */
class ReferencedWithUsages extends AppError {
  constructor(message: string, details: { contentCount: unknown; usages?: readonly unknown[] }) {
    const { usages } = details;
    super(409, 'REFERENCED', message, {
      contentCount: details.contentCount,
      // A lookup that failed leaves `usages` out: "no usages" would be a false answer.
      ...(usages === undefined ? {} : { usages: usages.slice(0, MAX_USAGES_IN_DETAILS), ...(usages.length > MAX_USAGES_IN_DETAILS ? { truncated: true } : {}) }),
    });
  }
}

/**
 * Runs a delete; a refusal because app contents use the asset names those usages (of `assetId`, which stays) in its
 * details, at most 50 of them. When the usages cannot be read, the count stays and the list is left out (a warning is
 * logged, never the cause: it can carry data).
 */
export async function withUsagesOnReferenced<T>(deps: Pick<LibraryToolDeps, 'library' | 'logger'>, assetId: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error: unknown) {
    if (!(error instanceof ReferencedError)) throw error;
    const contentCount = (error.details as { contentCount?: unknown } | undefined)?.contentCount;
    let usages: readonly unknown[] | undefined;
    try {
      usages = await deps.library.read.usages(assetId);
    } catch {
      deps.logger?.warn('usages lookup failed', { assetId });
    }
    throw new ReferencedWithUsages(error.message, { contentCount, ...(usages === undefined ? {} : { usages }) });
  }
}

/** Library audio and image links are paths on this API; tool results carry them absolute (`ctx.publicBase`). */
export const withAbsoluteUrl = <T extends LibraryAssetSummary>(base: string, asset: T): T => ({ ...asset, audioUrl: absoluteUrl(base, asset.audioUrl) });

/** An asset's detail with every audio URL (its own, its sounds', its segments' sounds') absolute. */
export const detailWithAbsoluteUrls = (base: string, asset: LibraryAssetDetail): LibraryAssetDetail => {
  const withUrls = withAbsoluteUrl(base, asset);
  const { detail } = withUrls;
  if (detail.type === 'grapheme' || detail.type === 'phoneme') {
    return { ...withUrls, detail: { ...detail, sounds: detail.sounds.map((sound) => ({ ...sound, audioUrl: absoluteUrl(base, sound.audioUrl) })) } };
  }
  if (detail.type === 'word') {
    return {
      ...withUrls,
      detail: { ...detail, segments: detail.segments.map((s) => ({ ...s, sound: { ...s.sound, audioUrl: absoluteUrl(base, s.sound.audioUrl) } })) },
    };
  }
  return withUrls;
};

/** The first bytes of a file that magic-number checks read (a WAV header needs 12). */
const HEAD_BYTES = 12;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Unpacks a base64 media payload the way a REST upload arrives: the declared type must be accepted for `kind`, the
 * decoded size is bounded **before** decoding, the text must be valid base64 and not empty. The bytes go to a temporary
 * file (so the storage layer takes the same `UploadedFile` as REST and applies its own content checks), which is
 * removed whether `use` succeeds or fails.
 */
export async function withBase64File<T>(
  limits: LibraryToolDeps['mediaLimits'],
  kind: MediaKind,
  input: { mimeType: string; dataBase64: string },
  use: (file: UploadedFile) => Promise<T>,
): Promise<T> {
  if (!mediaType(kind, input.mimeType)) throw new UnsupportedMediaTypeError(`"${input.mimeType}" is not an accepted ${kind} type (${acceptedTypes(kind)})`);
  const max = limits?.media ?? DEFAULT_MEDIA_LIMIT;
  const text = input.dataBase64;
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  // Decoded size from the text length alone: nothing is decoded (or allocated) before the limit is known to hold.
  if (Math.floor((text.length * 3) / 4) - padding > max) throw new PayloadTooLargeError(`The ${kind} file is larger than the ${String(max)} byte limit`);
  if (text.length % 4 !== 0 || !BASE64.test(text)) throw new BadRequestError('"dataBase64" is not valid base64 (standard alphabet, padded, no line breaks)');
  const bytes = Buffer.from(text, 'base64');
  if (bytes.length === 0) throw new BadRequestError('The uploaded file is empty');
  const dir = await mkdtemp(path.join(limits?.tempRoot ?? tmpdir(), 'cl-mcp-'));
  try {
    const file = path.join(dir, 'upload');
    await writeFile(file, bytes);
    return await use({ field: 'file', path: file, size: bytes.length, originalName: 'upload', mimeType: input.mimeType, head: new Uint8Array(bytes.subarray(0, HEAD_BYTES)) });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
