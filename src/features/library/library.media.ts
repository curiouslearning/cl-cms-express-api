import { fileFingerprint } from '@/shared/data/fingerprint';
import { BadRequestError, NotFoundError, UnsupportedMediaTypeError } from '@/shared/http/errors';
import { acceptedTypes, mediaType, type MediaType } from '@/shared/http/media-types';
import type { UploadedFile } from '@/shared/http/multipart';
import type { ObjectStore, StoredObject } from '@/shared/storage/object-store';
import type { LibraryRepository } from './library.repository';
import type { SyllablesService } from './library.service';
import type { Syllable } from './library.types';

/** Top-level key prefixes of every library file (db:reset clears them from a local store). */
export const LIBRARY_OBJECT_PREFIXES = ['syllables', 'sentences'] as const;

export const syllableAudioKey = (id: string, extension: string): string => `syllables/${id}/audio.${extension}`;

export interface LibraryMediaDeps {
  repository: LibraryRepository;
  objects: ObjectStore;
  syllables: SyllablesService;
  now?: () => Date;
}

/** Uploads, downloads and removal of the library's audio files, and the deletes that remove their files too. */
export interface LibraryMedia {
  putSyllableAudio: (id: string, file: UploadedFile) => Promise<Syllable>;
  syllableAudio: (id: string) => Promise<StoredObject>;
  deleteSyllableAudio: (id: string) => Promise<void>;
  deleteSyllable: (id: string) => Promise<void>;
}

export function createLibraryMedia({ repository, objects, syllables, now = () => new Date() }: LibraryMediaDeps): LibraryMedia {
  const accept = (file: UploadedFile): MediaType => {
    const type = mediaType('audio', file.mimeType);
    if (!type) throw new UnsupportedMediaTypeError(`"${file.mimeType}" is not an accepted audio type (${acceptedTypes('audio')})`);
    if (file.size === 0) throw new BadRequestError('The uploaded file is empty');
    return type;
  };

  /** Best effort: an object left behind is harmless and never served (no row points to it). */
  const discard = async (keys: (string | null)[]): Promise<void> => {
    await Promise.allSettled(keys.flatMap((key) => (key === null ? [] : [objects.delete(key)])));
  };

  const require = async (id: string) => {
    const row = await repository.syllables.find(id);
    if (!row) throw new NotFoundError(`Syllable "${id}" not found`);
    return row;
  };

  return {
    putSyllableAudio: async (id, file) => {
      const type = accept(file);
      const syllable = await require(id);
      const key = syllableAudioKey(id, type.extension);
      const { size, checksum } = await objects.putFile(key, file.path, type.contentType);
      // The fingerprint comes from the object store's metadata (never from reading the file back) and is written with the key.
      const fingerprint = fileFingerprint('audio', { key, contentType: type.contentType, size, checksum });
      const row = await repository.syllables.update(id, { audioKey: key, audioType: type.contentType, audioFingerprint: fingerprint, updatedAt: now() });
      if (typeof row === 'string') {
        await discard([key]);
        throw new NotFoundError(`Syllable "${id}" not found`);
      }
      if (syllable.audioKey !== key) await discard([syllable.audioKey]);
      return syllables.get(id);
    },

    syllableAudio: async (id) => {
      const syllable = await require(id);
      const object = syllable.audioKey === null ? undefined : await objects.get(syllable.audioKey);
      if (!object) throw new NotFoundError('No audio for this syllable');
      return { bytes: object.bytes, contentType: syllable.audioType ?? object.contentType };
    },

    deleteSyllableAudio: async (id) => {
      const syllable = await require(id);
      if (syllable.audioKey === null) return;
      await repository.syllables.update(id, { audioKey: null, audioType: null, audioFingerprint: null, updatedAt: now() });
      await discard([syllable.audioKey]);
    },

    deleteSyllable: async (id) => {
      const row = await syllables.delete(id);
      await discard([row.audioKey]);
    },
  };
}
