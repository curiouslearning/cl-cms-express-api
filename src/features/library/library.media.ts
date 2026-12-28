import { fileFingerprint } from '@/shared/data/fingerprint';
import { BatchError } from '@/shared/data/unit-of-work';
import { fileFingerprintOf, type RegistryFacts } from './library.facts';
import type { AudioVersionsService } from './library.audio-versions.service';
import { isDraftWriter, type MediaDraft, type MediaDraftAssetType, type MediaDraftsService, type MediaDraftWriteTarget, type MediaWriter } from './library.media-drafts.service';
import { BadRequestError, ForbiddenError, NotFoundError, UnsupportedMediaTypeError, ValidationError } from '@/shared/http/errors';
import { acceptedTypes, checkAudioContent, mediaType, type MediaType } from '@/shared/http/media-types';
import type { UploadedFile } from '@/shared/http/multipart';
import type { ObjectStore, StoredObject } from '@/shared/storage/object-store';
import type { TextAssetPatch, TextAssetRepository } from './library.repository';
import type { TextAssetService } from './library.service';

/** Top-level key prefixes of every library file (db:reset clears them from a local store). */
export const LIBRARY_OBJECT_PREFIXES = ['syllables', 'sentences', 'ui-texts'] as const;

type AudioRow = { id: string; audioKey: string | null; audioType: string | null; audioFingerprint: string | null; audioBytes: number | null; updatedAt: Date };

export interface TextAssetMediaDeps<R extends AudioRow, V> {
  /** `syllables`, `sentences` or `ui-texts`: the key prefix `<prefix>/<id>/audio.<ext>`. */
  prefix: (typeof LIBRARY_OBJECT_PREFIXES)[number];
  /** `Syllable`, `Sentence`, `UI text`: for messages. */
  label: string;
  store: TextAssetRepository<R & { languageCode: string; text: string }>;
  service: TextAssetService<V, never, never, R>;
  objects: ObjectStore;
  /**
   * Syllables and sentences: a token's recording is a media draft (Git Issue #83), and every recording that was served is
   * a numbered version whose file is never deleted (#39). UI text has neither: its writes stay live and in place.
   */
  managed?: { assetType: MediaDraftAssetType; drafts: () => MediaDraftsService; versions: () => AudioVersionsService } | undefined;
  now?: () => Date;
}

/** A served file is removed only by a person (Git Issue #83). */
export const SERVED_FILE_NEEDS_A_PERSON =
  'A token cannot remove a picture or recording the apps are served: a person signed in to the CMS removes it';

/**
 * Uploads, downloads and removal of one kind's audio, and the delete that does both. `by` = who writes: when managed, a token's recording becomes a media draft (answered `{ draft }`) and a token never removes a
 * served file (403).
 */
export interface TextAssetMedia<V, R> {
  /** `note`: what the writer says about the recording; an unmanaged kind keeps none and refuses one (400). */
  putAudio: (id: string, file: UploadedFile, by: MediaWriter, note?: string | null) => Promise<V | { draft: MediaDraft }>;
  audio: (id: string) => Promise<StoredObject>;
  deleteAudio: (id: string, by?: MediaWriter) => Promise<void>;
  /** Deletes the asset (refused while referenced) and its drafts, and an unmanaged one's audio object. */
  deleteAsset: (id: string, by?: MediaWriter) => Promise<R>;
}

export function createTextAssetMedia<R extends AudioRow, V>({
  prefix,
  label,
  store,
  service,
  objects,
  managed,
  now = () => new Date(),
}: TextAssetMediaDeps<R, V>): TextAssetMedia<V, R> {
  const guardServed = (by: MediaWriter | undefined, key: string | null): void => {
    if (managed && by !== undefined && isDraftWriter(by) && key !== null) throw new ForbiddenError(SERVED_FILE_NEEDS_A_PERSON);
  };
  const accept = (file: UploadedFile): MediaType => {
    const type = mediaType('audio', file.mimeType);
    if (!type) throw new UnsupportedMediaTypeError(`"${file.mimeType}" is not an accepted audio type (${acceptedTypes('audio')})`);
    if (file.size === 0) throw new BadRequestError('The uploaded file is empty');
    checkAudioContent(type, file.head);
    return type;
  };

  /** Best effort: an object left behind is harmless and never served (no row points to it). */
  const discard = async (keys: (string | null)[]): Promise<void> => {
    await Promise.allSettled(keys.flatMap((key) => (key === null ? [] : [objects.delete(key)])));
  };

  const notFound = (id: string): NotFoundError => new NotFoundError(`${label} "${id}" not found`);
  const requireRow = async (id: string) => {
    const row = await store.find(id);
    if (!row) throw notFound(id);
    return row;
  };
  const patch = (value: Record<string, unknown>): TextAssetPatch<R & { languageCode: string; text: string }> =>
    value as TextAssetPatch<R & { languageCode: string; text: string }>;

  return {
    putAudio: async (id, file, by, note) => {
      const type = accept(file);
      const row = await requireRow(id);
      if (managed && isDraftWriter(by)) {
        return { draft: await managed.drafts().propose({ assetType: managed.assetType, assetId: id, field: 'audio', soundId: null, languageCode: row.languageCode, dir: `${prefix}/${id}` }, file, by, note) };
      }
      if (managed) {
        await managed.versions().upload({ assetType: managed.assetType, assetId: id, soundId: null, languageCode: row.languageCode, dir: `${prefix}/${id}` }, file, type, by, note);
        return service.get(id);
      }
      if (note) {
        const message = `No note is kept for the recording of a ${label}: leave "note" out`;
        throw new ValidationError(message, [{ path: ['note'], message }]);
      }
      const key = `${prefix}/${id}/audio.${type.extension}`;
      const { size, checksum } = await objects.putFile(key, file.path, type.contentType);
      // The fingerprint and the size (CLT-130) come from the object store's metadata (never from reading the file back)
      // and are written with the key.
      const fingerprint = fileFingerprint('audio', { key, contentType: type.contentType, size, checksum });
      const updated = await store.update(id, patch({ audioKey: key, audioType: type.contentType, audioFingerprint: fingerprint, audioBytes: size, updatedAt: now() }));
      if (typeof updated === 'string') {
        await discard([key]);
        throw notFound(id);
      }
      if (row.audioKey !== key) await discard([row.audioKey]);
      return service.get(id);
    },

    audio: async (id) => {
      const row = await requireRow(id);
      const object = row.audioKey === null ? undefined : await objects.get(row.audioKey);
      if (!object) throw new NotFoundError(`No audio for this ${label.toLowerCase()}`);
      return { bytes: object.bytes, contentType: row.audioType ?? object.contentType };
    },

    deleteAudio: async (id, by) => {
      const row = await requireRow(id);
      if (row.audioKey === null) return;
      guardServed(by, row.audioKey);
      await managed?.versions().adopt(managed.assetType, id);
      await store.update(id, patch({ audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, updatedAt: now() }));
      if (!managed) await discard([row.audioKey]);
    },

    deleteAsset: async (id, by) => {
      if (managed && by !== undefined && isDraftWriter(by)) guardServed(by, (await requireRow(id)).audioKey);
      await managed?.versions().adopt(managed.assetType, id);
      const row = await service.delete(id);
      if (managed) await managed.drafts().forget(id);
      else await discard([row.audioKey]);
      return row;
    },
  };
}

/** A syllable's or sentence's audio as a person's accept of a token's media draft writes it (Git Issue #83). */
export function textAssetDraftTarget<R extends AudioRow & { languageCode: string; text: string }>(
  store: TextAssetRepository<R>,
  facts: (row: R) => RegistryFacts,
  now: () => Date = () => new Date(),
): MediaDraftWriteTarget {
  return {
    servedKey: async (id) => (await store.find(id))?.audioKey,
    servedAudio: async (id) => {
      const row = await store.find(id);
      const fingerprint = row ? fileFingerprintOf(row) : null;
      if (!row || row.audioKey === null || fingerprint === null) return [];
      return [{ soundId: null, languageCode: row.languageCode, key: row.audioKey, contentType: row.audioType ?? 'application/octet-stream', fingerprint, bytes: row.audioBytes }];
    },
    write: async (unit, id, _field, _soundId, stored) => {
      const [row] = await store.updateMany(
        [{ id, patch: { audioKey: stored.key, audioType: stored.contentType, audioFingerprint: stored.fingerprint, audioBytes: stored.bytes, updatedAt: now() } as unknown as TextAssetPatch<R> }],
        unit,
      );
      if (!row) throw new BatchError(0, 'not-found');
      const { text, contentFingerprint, audioFingerprint } = facts(row);
      return { text, contentFingerprint, audioFingerprint };
    },
  };
}
