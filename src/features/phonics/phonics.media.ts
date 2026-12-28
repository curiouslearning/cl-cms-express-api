import type { CurrentUser } from '@/shared/auth/auth';
import { BadRequestError, ForbiddenError, NotFoundError, UnsupportedMediaTypeError } from '@/shared/http/errors';
import type { UploadedFile } from '@/shared/http/multipart';
import type { SoundAudio } from '@/shared/data/asset-registry';
import { fileFingerprint } from '@/shared/data/fingerprint';
import { BatchError, type UnitHandle } from '@/shared/data/unit-of-work';
import { acceptedTypes, checkAudioContent, checkImageContent, DEFAULT_MEDIA_LIMIT, mediaType, type MediaKind, type MediaType } from '@/shared/http/media-types';
import type { ObjectStore, StoredObject } from '@/shared/storage/object-store';
import { fileFingerprintOf } from './phonics.registry';
import type { PhonicsRepository } from './phonics.repository';
import type { PhonicsService } from './phonics.service';
import type { Grapheme, Sound, Word } from './phonics.types';

export { DEFAULT_MEDIA_LIMIT, mediaType, type MediaKind, type MediaType };

/** Top-level key prefixes of every phonics file (db:reset clears them from a local store). */
export const PHONICS_OBJECT_PREFIXES = ['graphemes', 'words'] as const;

export const graphemeImageKey = (graphemeId: string, extension: string): string => `graphemes/${graphemeId}/image.${extension}`;
export const soundAudioKey = (graphemeId: string, soundId: string, extension: string): string =>
  `graphemes/${graphemeId}/sounds/${soundId}/audio.${extension}`;
export const wordAudioKey = (wordId: string, extension: string): string => `words/${wordId}/audio.${extension}`;

/** Who writes: a token's picture or recording becomes a media draft (Git Issue #83); a person's is live. */
export type MediaWriter = Pick<CurrentUser, 'email' | 'credential'>;

/** A token's write, answered with the draft it became (REST: 202). */
export interface ProposedMediaDraft {
  draft: object;
}

/** The library's media drafts (Git Issue #83; wired in app.ts, as phonics does not import the library). */
export interface PhonicsMediaDrafts {
  propose: (
    target: { assetType: 'grapheme' | 'word'; assetId: string; field: MediaKind; soundId: string | null; languageCode: string; dir: string },
    file: UploadedFile,
    by: MediaWriter,
    note?: string | null,
  ) => Promise<object>;
  /** Removes the drafts of a deleted asset (or of one deleted sound) and their files. */
  forget: (assetId: string, soundId?: string) => Promise<void>;
}

/** The library's numbered recordings (Git Issue #39; wired in app.ts): a recording that was served is never lost. */
export interface PhonicsAudioVersions {
  /** Stores a checked file as the slot's next version and serves it, in one unit; 404 when the word or sound is gone. */
  upload: (
    slot: { assetType: 'grapheme' | 'word'; assetId: string; soundId: string | null; languageCode: string; dir: string },
    file: UploadedFile,
    type: MediaType,
    by: MediaWriter,
    note?: string | null,
  ) => Promise<void>;
  /** Before a removal or a delete: makes sure every recording the asset serves has a version. */
  adopt: (assetType: 'grapheme' | 'word', assetId: string) => Promise<void>;
}

export interface PhonicsMediaDeps {
  repository: PhonicsRepository;
  objects: ObjectStore;
  service: PhonicsService;
  /** Without it (unit tests of phonics alone) every write is live. */
  drafts?: PhonicsMediaDrafts | undefined;
  audioVersions: PhonicsAudioVersions;
  now?: () => Date;
}

/** A served file is removed only by a person: a token's remove of one, or delete of an asset holding one, is 403 (Git Issue #83). */
export const SERVED_FILE_NEEDS_A_PERSON =
  'A token cannot remove a picture or recording the apps are served: a person signed in to the CMS removes it';

/**
 * Uploads, downloads and removal of phonics files, and the entity deletes that remove their pictures too. A recording's
 * file is a version (Git Issue #39): nothing here deletes it.
 */
export interface PhonicsMedia {
  // `base` = the public API origin for the `publicAudioUrl`s of the answer. `by` = who writes: a token's file becomes a
  // media draft (Git Issue #83) and the answer is `{ draft }`; a token never removes a served file (403).
  putGraphemeImage: (graphemeId: string, file: UploadedFile, base: string, by?: MediaWriter) => Promise<Grapheme | ProposedMediaDraft>;
  graphemeImage: (graphemeId: string) => Promise<StoredObject>;
  deleteGraphemeImage: (graphemeId: string, by?: MediaWriter) => Promise<void>;
  // `note`: what the writer says about the recording (Git Issue #39); its version or draft keeps it.
  putSoundAudio: (graphemeId: string, soundId: string, file: UploadedFile, base: string, by: MediaWriter, note?: string | null) => Promise<Sound | ProposedMediaDraft>;
  soundAudio: (graphemeId: string, soundId: string) => Promise<StoredObject>;
  deleteSoundAudio: (graphemeId: string, soundId: string, by?: MediaWriter) => Promise<void>;
  putWordAudio: (wordId: string, file: UploadedFile, base: string, by: MediaWriter, note?: string | null) => Promise<Word | ProposedMediaDraft>;
  wordAudio: (wordId: string) => Promise<StoredObject>;
  deleteWordAudio: (wordId: string, by?: MediaWriter) => Promise<void>;
  deleteGrapheme: (graphemeId: string, by?: MediaWriter) => Promise<void>;
  deleteSound: (graphemeId: string, soundId: string, by?: MediaWriter) => Promise<void>;
  deleteWord: (wordId: string, by?: MediaWriter) => Promise<void>;
}

export function createPhonicsMedia({ repository, objects, service, drafts, audioVersions, now = () => new Date() }: PhonicsMediaDeps): PhonicsMedia {
  /** The drafts port when `by` is a token's write (not a session's), else undefined: the write is live. */
  const draftsFor = (by: MediaWriter | undefined): PhonicsMediaDrafts | undefined => (by !== undefined && by.credential !== 'session' ? drafts : undefined);
  /** A token may not remove a file the apps are served. */
  const guardServed = (by: MediaWriter | undefined, keys: readonly (string | null)[]): void => {
    if (by !== undefined && by.credential !== 'session' && keys.some((key) => key !== null)) throw new ForbiddenError(SERVED_FILE_NEEDS_A_PERSON);
  };
  const accept = (kind: MediaKind, file: UploadedFile): MediaType => {
    const type = mediaType(kind, file.mimeType);
    if (!type) throw new UnsupportedMediaTypeError(`"${file.mimeType}" is not an accepted ${kind} type (${acceptedTypes(kind)})`);
    if (file.size === 0) throw new BadRequestError('The uploaded file is empty');
    // The first bytes must be those of the declared type: audio since spec 019 T021, pictures since Git Issue #149.
    if (kind === 'audio') checkAudioContent(type, file.head);
    else checkImageContent(type, file.head);
    return type;
  };

  /** Best effort: an object left behind is harmless and never served (no row points to it). */
  const discard = async (keys: (string | null)[]): Promise<void> => {
    await Promise.allSettled(keys.flatMap((key) => (key === null ? [] : [objects.delete(key)])));
  };

  /**
   * Stores a new picture; after `link` records it (with its fingerprint and its size, CLT-130), the replaced file is
   * removed. If the row vanished, so does the file.
   */
  const replace = async (
    key: string,
    file: UploadedFile,
    type: MediaType,
    previous: string | null,
    link: (fingerprint: string, bytes: number) => Promise<boolean>,
    notFound: () => NotFoundError,
  ): Promise<void> => {
    const { size, checksum } = await objects.putFile(key, file.path, type.contentType);
    // The fingerprint and the size come from the object store's metadata (never from reading the file back) and are
    // written with the key.
    if (!(await link(fileFingerprint('image', { key, contentType: type.contentType, size, checksum }), size))) {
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
  const soundNotFound = (id: string): NotFoundError => new NotFoundError(`Sound "${id}" not found`);
  const wordNotFound = (id: string): NotFoundError => new NotFoundError(`Word "${id}" not found`);

  const requireGrapheme = async (id: string) => {
    const row = await repository.findGrapheme(id);
    if (!row) throw graphemeNotFound(id)();
    return row;
  };
  const requireSound = async (graphemeId: string, soundId: string) => {
    const row = await repository.findSound(soundId);
    if (!row || row.graphemeId !== graphemeId) throw soundNotFound(soundId);
    return row;
  };
  const requireWord = async (id: string) => {
    const row = await repository.findWord(id);
    if (!row) throw wordNotFound(id);
    return row;
  };

  return {
    putGraphemeImage: async (graphemeId, file, base, by) => {
      const type = accept('image', file);
      const grapheme = await requireGrapheme(graphemeId);
      const port = draftsFor(by);
      if (port && by) {
        return { draft: await port.propose({ assetType: 'grapheme', assetId: graphemeId, field: 'image', soundId: null, languageCode: grapheme.languageCode, dir: `graphemes/${graphemeId}` }, file, by) };
      }
      const key = graphemeImageKey(graphemeId, type.extension);
      await replace(key, file, type, grapheme.imageKey, async (fingerprint, bytes) => {
        const row = await repository.updateGrapheme(graphemeId, { imageKey: key, imageType: type.contentType, imageFingerprint: fingerprint, imageBytes: bytes, updatedAt: now() });
        return typeof row !== 'string';
      }, graphemeNotFound(graphemeId));
      return service.getGrapheme(graphemeId, base);
    },

    graphemeImage: async (graphemeId) => {
      const grapheme = await requireGrapheme(graphemeId);
      return read(grapheme.imageKey, grapheme.imageType, 'image for this grapheme');
    },

    deleteGraphemeImage: async (graphemeId, by) => {
      const grapheme = await requireGrapheme(graphemeId);
      if (grapheme.imageKey === null) return;
      guardServed(by, [grapheme.imageKey]);
      await repository.updateGrapheme(graphemeId, { imageKey: null, imageType: null, imageFingerprint: null, imageBytes: null, updatedAt: now() });
      await discard([grapheme.imageKey]);
    },

    putSoundAudio: async (graphemeId, soundId, file, base, by, note) => {
      const type = accept('audio', file);
      await requireSound(graphemeId, soundId);
      const port = draftsFor(by);
      const { languageCode } = await requireGrapheme(graphemeId);
      if (port) {
        return { draft: await port.propose({ assetType: 'grapheme', assetId: graphemeId, field: 'audio', soundId, languageCode, dir: `graphemes/${graphemeId}` }, file, by, note) };
      }
      await audioVersions.upload({ assetType: 'grapheme', assetId: graphemeId, soundId, languageCode, dir: `graphemes/${graphemeId}/sounds/${soundId}` }, file, type, by, note);
      return service.getSound(graphemeId, soundId, base);
    },

    soundAudio: async (graphemeId, soundId) => {
      const sound = await requireSound(graphemeId, soundId);
      return read(sound.audioKey, sound.audioType, 'audio for this sound');
    },

    deleteSoundAudio: async (graphemeId, soundId, by) => {
      const sound = await requireSound(graphemeId, soundId);
      if (sound.audioKey === null) return;
      guardServed(by, [sound.audioKey]);
      await audioVersions.adopt('grapheme', graphemeId);
      await repository.updateSound(soundId, { audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, updatedAt: now() });
    },

    putWordAudio: async (wordId, file, base, by, note) => {
      const type = accept('audio', file);
      const word = await requireWord(wordId);
      const port = draftsFor(by);
      if (port) {
        return { draft: await port.propose({ assetType: 'word', assetId: wordId, field: 'audio', soundId: null, languageCode: word.languageCode, dir: `words/${wordId}` }, file, by, note) };
      }
      await audioVersions.upload({ assetType: 'word', assetId: wordId, soundId: null, languageCode: word.languageCode, dir: `words/${wordId}` }, file, type, by, note);
      return service.getWord(wordId, base);
    },

    wordAudio: async (wordId) => {
      const word = await requireWord(wordId);
      return read(word.audioKey, word.audioType, 'audio for this word');
    },

    deleteWordAudio: async (wordId, by) => {
      const word = await requireWord(wordId);
      if (word.audioKey === null) return;
      guardServed(by, [word.audioKey]);
      await audioVersions.adopt('word', wordId);
      await repository.updateWord(wordId, { audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, updatedAt: now() });
    },

    deleteGrapheme: async (graphemeId, by) => {
      if (draftsFor(by)) {
        const grapheme = await requireGrapheme(graphemeId);
        guardServed(by, [grapheme.imageKey, ...(await repository.listSounds([graphemeId])).map((sound) => sound.audioKey)]);
      }
      await audioVersions.adopt('grapheme', graphemeId);
      const { grapheme } = await service.deleteGrapheme(graphemeId);
      await discard([grapheme.imageKey]);
      await drafts?.forget(graphemeId);
    },

    deleteSound: async (graphemeId, soundId, by) => {
      if (draftsFor(by)) guardServed(by, [(await requireSound(graphemeId, soundId)).audioKey]);
      await audioVersions.adopt('grapheme', graphemeId);
      await service.deleteSound(graphemeId, soundId);
      await drafts?.forget(graphemeId, soundId);
    },

    deleteWord: async (wordId, by) => {
      if (draftsFor(by)) guardServed(by, [(await requireWord(wordId)).audioKey]);
      await audioVersions.adopt('word', wordId);
      await service.deleteWord(wordId);
      await drafts?.forget(wordId);
    },
  };
}

/** A stored file as an asset's row records it. */
export interface StoredMediaFile {
  key: string;
  contentType: string;
  fingerprint: string;
  bytes: number;
}

/** A recording an asset (or one of a grapheme's sounds) serves now, as the library's versions read it (Git Issue #39). */
export interface PhonicsServedAudio {
  soundId: string | null;
  languageCode: string;
  key: string;
  contentType: string;
  fingerprint: string;
  bytes: number | null;
}

/** What the registry stores for an asset after a write (the library touches its entry from these). */
export interface MediaRegistryFacts {
  text: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
  soundAudio?: readonly SoundAudio[] | undefined;
}

/** One asset type's media as a person's accept of a token's media draft writes it (Git Issue #83; wired in app.ts). */
export interface PhonicsDraftTarget {
  /** The file the asset (or the grapheme's sound) serves now, null for none; undefined when it is gone. */
  servedKey: (assetId: string, field: MediaKind, soundId: string | null) => Promise<string | null | undefined>;
  /** The recordings the asset serves now: a word's one, or one per sound of a grapheme; none when it is gone. */
  servedAudio: (assetId: string) => Promise<PhonicsServedAudio[]>;
  /** A grapheme's sounds in order, each with its recording's fingerprint; a word has none (Git Issue #39). */
  sounds?: (assetId: string) => Promise<{ soundId: string; fingerprint: string | null }[]>;
  /** Points the row at `stored` inside the unit and returns the asset's registry facts; `BatchError` when it is gone. */
  write: (unit: UnitHandle, assetId: string, field: MediaKind, soundId: string | null, stored: StoredMediaFile) => Promise<MediaRegistryFacts>;
}

/** The grapheme (image, or a sound's audio) and word (audio) targets of media drafts, on the batch writes. */
export function createPhonicsDraftTargets(repository: PhonicsRepository, now: () => Date = () => new Date()): { grapheme: PhonicsDraftTarget; word: PhonicsDraftTarget } {
  const factsOf = async (unit: UnitHandle, id: string): Promise<MediaRegistryFacts> => {
    const [facts] = await repository.registryFacts([id], unit);
    if (!facts) throw new BatchError(0, 'not-found');
    return { text: facts.text, contentFingerprint: facts.contentFingerprint, audioFingerprint: facts.audioFingerprint, soundAudio: facts.soundAudio };
  };
  const servedOf = (
    row: { audioKey: string | null; audioType: string | null; audioFingerprint: string | null; audioBytes: number | null; updatedAt: Date },
    soundId: string | null,
    languageCode: string,
  ): PhonicsServedAudio[] => {
    const fingerprint = fileFingerprintOf(row.audioKey, row.audioType, row.audioFingerprint, row.updatedAt);
    if (row.audioKey === null || fingerprint === null) return [];
    return [{ soundId, languageCode, key: row.audioKey, contentType: row.audioType ?? 'application/octet-stream', fingerprint, bytes: row.audioBytes }];
  };
  return {
    grapheme: {
      servedKey: async (graphemeId, field, soundId) => {
        if (field === 'image') return (await repository.findGrapheme(graphemeId))?.imageKey;
        const sound = soundId === null ? undefined : await repository.findSound(soundId);
        return sound?.graphemeId === graphemeId ? sound.audioKey : undefined;
      },
      servedAudio: async (graphemeId) => {
        const grapheme = await repository.findGrapheme(graphemeId);
        if (!grapheme) return [];
        return (await repository.listSounds([graphemeId])).flatMap((sound) => servedOf(sound, sound.id, grapheme.languageCode));
      },
      sounds: async (graphemeId) =>
        (await repository.listSounds([graphemeId])).map((sound) => ({ soundId: sound.id, fingerprint: fileFingerprintOf(sound.audioKey, sound.audioType, sound.audioFingerprint, sound.updatedAt) })),
      write: async (unit, graphemeId, field, soundId, stored) => {
        // Lock order as in the REST writes: the grapheme, then its sound.
        await repository.lockAssets('grapheme', [graphemeId], unit);
        if (field === 'image') {
          await repository.updateGraphemes([{ id: graphemeId, patch: { imageKey: stored.key, imageType: stored.contentType, imageFingerprint: stored.fingerprint, imageBytes: stored.bytes, updatedAt: now() } }], unit);
        } else {
          if (soundId === null) throw new BatchError(0, 'not-found');
          await repository.updateGraphemeSounds([{ id: soundId, patch: { audioKey: stored.key, audioType: stored.contentType, audioFingerprint: stored.fingerprint, audioBytes: stored.bytes, updatedAt: now() } }], unit);
        }
        return factsOf(unit, graphemeId);
      },
    },
    word: {
      servedKey: async (wordId) => (await repository.findWord(wordId))?.audioKey,
      servedAudio: async (wordId) => {
        const word = await repository.findWord(wordId);
        return word ? servedOf(word, null, word.languageCode) : [];
      },
      write: async (unit, wordId, _field, _soundId, stored) => {
        await repository.updateWords([{ id: wordId, patch: { audioKey: stored.key, audioType: stored.contentType, audioFingerprint: stored.fingerprint, audioBytes: stored.bytes, updatedAt: now() } }], unit);
        return factsOf(unit, wordId);
      },
    },
  };
}
