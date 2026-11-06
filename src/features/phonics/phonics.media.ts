import { BadRequestError, NotFoundError, UnsupportedMediaTypeError } from '@/shared/http/errors';
import type { UploadedFile } from '@/shared/http/multipart';
import { fileFingerprint } from '@/shared/data/fingerprint';
import type { ObjectStore, StoredObject } from '@/shared/storage/object-store';
import type { PhonicsRepository } from './phonics.repository';
import type { PhonicsService } from './phonics.service';
import type { Grapheme, Sound, Word } from './phonics.types';

/** Every phonics file is at most 5 MB (contract v1). */
export const DEFAULT_MEDIA_LIMIT = 5 * 1024 * 1024;

export type MediaKind = 'image' | 'audio';

/** Accepted content types and the lower-case extension each is stored under. */
const EXTENSIONS: Record<MediaKind, Record<string, string>> = {
  image: { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' },
  audio: { 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm' },
};

/** Other names for accepted audio types: WAV and MP3 spellings, and how browsers label `.webm` files. */
const AUDIO_ALIASES: Record<string, string> = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'video/webm': 'audio/webm',
};

export interface MediaType {
  contentType: string;
  extension: string;
}

/** The stored type of a declared part type (parameters such as `;codecs=opus` ignored), or undefined if refused. */
export function mediaType(kind: MediaKind, declared: string): MediaType | undefined {
  const base = (declared.split(';')[0] ?? '').trim().toLowerCase();
  const contentType = kind === 'audio' ? (AUDIO_ALIASES[base] ?? base) : base;
  const extension = EXTENSIONS[kind][contentType];
  return extension === undefined ? undefined : { contentType, extension };
}

/** Top-level key prefixes of every phonics file (db:reset clears them from a local store). */
export const PHONICS_OBJECT_PREFIXES = ['graphemes', 'words'] as const;

export const graphemeImageKey = (graphemeId: string, extension: string): string => `graphemes/${graphemeId}/image.${extension}`;
export const soundAudioKey = (graphemeId: string, soundId: string, extension: string): string =>
  `graphemes/${graphemeId}/sounds/${soundId}/audio.${extension}`;
export const wordAudioKey = (wordId: string, extension: string): string => `words/${wordId}/audio.${extension}`;

export interface PhonicsMediaDeps {
  repository: PhonicsRepository;
  objects: ObjectStore;
  service: PhonicsService;
  now?: () => Date;
}

/** Uploads, downloads and removal of phonics files, and the entity deletes that remove their files too. */
export interface PhonicsMedia {
  // `base` = the public API origin for the `publicAudioUrl`s of the answer.
  putGraphemeImage: (graphemeId: string, file: UploadedFile, base: string) => Promise<Grapheme>;
  graphemeImage: (graphemeId: string) => Promise<StoredObject>;
  deleteGraphemeImage: (graphemeId: string) => Promise<void>;
  putSoundAudio: (graphemeId: string, soundId: string, file: UploadedFile, base: string) => Promise<Sound>;
  soundAudio: (graphemeId: string, soundId: string) => Promise<StoredObject>;
  deleteSoundAudio: (graphemeId: string, soundId: string) => Promise<void>;
  putWordAudio: (wordId: string, file: UploadedFile, base: string) => Promise<Word>;
  wordAudio: (wordId: string) => Promise<StoredObject>;
  deleteWordAudio: (wordId: string) => Promise<void>;
  deleteGrapheme: (graphemeId: string) => Promise<void>;
  deleteSound: (graphemeId: string, soundId: string) => Promise<void>;
  deleteWord: (wordId: string) => Promise<void>;
}

const ACCEPTED = (kind: MediaKind): string => Object.keys(EXTENSIONS[kind]).join(', ');

export function createPhonicsMedia({ repository, objects, service, now = () => new Date() }: PhonicsMediaDeps): PhonicsMedia {
  const accept = (kind: MediaKind, file: UploadedFile): MediaType => {
    const type = mediaType(kind, file.mimeType);
    if (!type) throw new UnsupportedMediaTypeError(`"${file.mimeType}" is not an accepted ${kind} type (${ACCEPTED(kind)})`);
    if (file.size === 0) throw new BadRequestError('The uploaded file is empty');
    return type;
  };

  /** Best effort: an object left behind is harmless and never served (no row points to it). */
  const discard = async (keys: (string | null)[]): Promise<void> => {
    await Promise.allSettled(keys.flatMap((key) => (key === null ? [] : [objects.delete(key)])));
  };

  /** Stores a new file; after `link` records it, the replaced file is removed. If the row vanished, so does the file. */
  const replace = async (
    key: string,
    file: UploadedFile,
    type: MediaType,
    previous: string | null,
    kind: MediaKind,
    link: (fingerprint: string) => Promise<boolean>,
    notFound: () => NotFoundError,
  ): Promise<void> => {
    const { size, checksum } = await objects.putFile(key, file.path, type.contentType);
    // The fingerprint comes from the object store's metadata (never from reading the file back) and is written with the key.
    if (!(await link(fileFingerprint(kind, { key, contentType: type.contentType, size, checksum })))) {
      await discard([key]);
      throw notFound();
    }
    if (previous !== key) await discard([previous]);
  };

  const read = async (key: string | null, contentType: string | null, what: string): Promise<StoredObject> => {
    const object = key === null ? undefined : await objects.get(key);
    if (!object) throw new NotFoundError(`No ${what}`);
    return { bytes: object.bytes, contentType: contentType ?? object.contentType };
  };

  const graphemeNotFound = (id: string) => (): NotFoundError => new NotFoundError(`Grapheme "${id}" not found`);
  const soundNotFound = (id: string) => (): NotFoundError => new NotFoundError(`Sound "${id}" not found`);
  const wordNotFound = (id: string) => (): NotFoundError => new NotFoundError(`Word "${id}" not found`);

  const requireGrapheme = async (id: string) => {
    const row = await repository.findGrapheme(id);
    if (!row) throw graphemeNotFound(id)();
    return row;
  };
  const requireSound = async (graphemeId: string, soundId: string) => {
    const row = await repository.findSound(soundId);
    if (!row || row.graphemeId !== graphemeId) throw soundNotFound(soundId)();
    return row;
  };
  const requireWord = async (id: string) => {
    const row = await repository.findWord(id);
    if (!row) throw wordNotFound(id)();
    return row;
  };

  return {
    putGraphemeImage: async (graphemeId, file, base) => {
      const type = accept('image', file);
      const grapheme = await requireGrapheme(graphemeId);
      const key = graphemeImageKey(graphemeId, type.extension);
      await replace(key, file, type, grapheme.imageKey, 'image', async (fingerprint) => {
        const row = await repository.updateGrapheme(graphemeId, { imageKey: key, imageType: type.contentType, imageFingerprint: fingerprint, updatedAt: now() });
        return typeof row !== 'string';
      }, graphemeNotFound(graphemeId));
      return service.getGrapheme(graphemeId, base);
    },

    graphemeImage: async (graphemeId) => {
      const grapheme = await requireGrapheme(graphemeId);
      return read(grapheme.imageKey, grapheme.imageType, 'image for this grapheme');
    },

    deleteGraphemeImage: async (graphemeId) => {
      const grapheme = await requireGrapheme(graphemeId);
      if (grapheme.imageKey === null) return;
      await repository.updateGrapheme(graphemeId, { imageKey: null, imageType: null, imageFingerprint: null, updatedAt: now() });
      await discard([grapheme.imageKey]);
    },

    putSoundAudio: async (graphemeId, soundId, file, base) => {
      const type = accept('audio', file);
      const sound = await requireSound(graphemeId, soundId);
      const key = soundAudioKey(graphemeId, soundId, type.extension);
      await replace(key, file, type, sound.audioKey, 'audio', async (fingerprint) => {
        const row = await repository.updateSound(soundId, { audioKey: key, audioType: type.contentType, audioFingerprint: fingerprint, updatedAt: now() });
        return typeof row !== 'string';
      }, soundNotFound(soundId));
      return service.getSound(graphemeId, soundId, base);
    },

    soundAudio: async (graphemeId, soundId) => {
      const sound = await requireSound(graphemeId, soundId);
      return read(sound.audioKey, sound.audioType, 'audio for this sound');
    },

    deleteSoundAudio: async (graphemeId, soundId) => {
      const sound = await requireSound(graphemeId, soundId);
      if (sound.audioKey === null) return;
      await repository.updateSound(soundId, { audioKey: null, audioType: null, audioFingerprint: null, updatedAt: now() });
      await discard([sound.audioKey]);
    },

    putWordAudio: async (wordId, file, base) => {
      const type = accept('audio', file);
      const word = await requireWord(wordId);
      const key = wordAudioKey(wordId, type.extension);
      await replace(key, file, type, word.audioKey, 'audio', async (fingerprint) => {
        const row = await repository.updateWord(wordId, { audioKey: key, audioType: type.contentType, audioFingerprint: fingerprint, updatedAt: now() });
        return typeof row !== 'string';
      }, wordNotFound(wordId));
      return service.getWord(wordId, base);
    },

    wordAudio: async (wordId) => {
      const word = await requireWord(wordId);
      return read(word.audioKey, word.audioType, 'audio for this word');
    },

    deleteWordAudio: async (wordId) => {
      const word = await requireWord(wordId);
      if (word.audioKey === null) return;
      await repository.updateWord(wordId, { audioKey: null, audioType: null, audioFingerprint: null, updatedAt: now() });
      await discard([word.audioKey]);
    },

    deleteGrapheme: async (graphemeId) => {
      const { grapheme, sounds } = await service.deleteGrapheme(graphemeId);
      await discard([grapheme.imageKey, ...sounds.map((sound) => sound.audioKey)]);
    },

    deleteSound: async (graphemeId, soundId) => {
      const sound = await service.deleteSound(graphemeId, soundId);
      await discard([sound.audioKey]);
    },

    deleteWord: async (wordId) => {
      const word = await service.deleteWord(wordId);
      await discard([word.audioKey]);
    },
  };
}
