import { AppError, NotFoundError, ReferencedError, ValidationError } from '@/shared/http/errors';
import type { ZodType } from 'zod';
import type { AssetType } from '@/shared/data/asset-registry';
import type { LibraryReadService } from '../library.read.service';
import type { SentencesService, SyllablesService } from '../library.service';
import type { SnapshotsService } from '../library.snapshots.service';
import type { AssetTypeAdapter } from './asset-types/adapter';
import type { ReferenceForm } from './library.references';
import type { AssetRef } from './library.tool-schemas';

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
  createGrapheme: (input: { languageCode: string; text: string; notes: string }, base: string) => Promise<GraphemeView>;
  updateGrapheme: (id: string, input: { text?: string; notes?: string }, base: string) => Promise<GraphemeView>;
  /** Deletes the grapheme, its sounds and their files (refused while content references it or a word uses a sound). */
  removeGrapheme: (id: string) => Promise<void>;
  createWord: (input: { languageCode: string; text: string; segments: string[]; gloss?: string | null; tags?: string[] }, base: string) => Promise<WordView>;
  updateWord: (id: string, input: { text?: string; segments?: string[]; gloss?: string | null; tags?: string[] }, base: string) => Promise<WordView>;
  removeWord: (id: string) => Promise<void>;
  addSound: (graphemeId: string, input: { phonemeId: string }, base: string) => Promise<SoundView>;
  updateSound: (graphemeId: string, soundId: string, input: { phonemeId?: string; sortOrder?: number }, base: string) => Promise<SoundView>;
  /** Removes the sound and its audio file (refused while content references it or a word segment uses it). */
  removeSound: (graphemeId: string, soundId: string) => Promise<void>;
  createPhoneme: (input: { languageCode: string; label: string; ipa?: string | null }) => Promise<PhonemeView>;
  updatePhoneme: (id: string, input: { label?: string; ipa?: string | null }) => Promise<PhonemeView>;
  deletePhoneme: (id: string) => Promise<void>;
}

/** The library services the tools call (the service layer, never a REST route). */
export interface LibraryToolServices {
  read: LibraryReadService;
  snapshots: SnapshotsService;
  syllables: SyllablesService;
  sentences: SentencesService;
  /** Deletes the asset, then its audio object (what REST's DELETE does). */
  syllableMedia: { deleteAsset: (id: string) => Promise<unknown> };
  sentenceMedia: { deleteAsset: (id: string) => Promise<unknown> };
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

/** 409 `REFERENCED` that carries the usages as well as the count (a REST client gets them from the usages route). */
class ReferencedWithUsages extends AppError {
  constructor(message: string, contentCount: unknown, usages: unknown) {
    super(409, 'REFERENCED', message, { contentCount, usages });
  }
}

/** Runs a delete; a refusal because app contents use the asset names those usages (of `assetId`, which stays) in its details. */
export async function withUsagesOnReferenced<T>(deps: Pick<LibraryToolDeps, 'library'>, assetId: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error: unknown) {
    if (!(error instanceof ReferencedError)) throw error;
    const usages = await deps.library.read.usages(assetId).catch(() => []);
    throw new ReferencedWithUsages(error.message, (error.details as { contentCount?: unknown } | undefined)?.contentCount, usages);
  }
}
