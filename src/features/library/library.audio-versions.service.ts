import { randomUUID } from 'node:crypto';
import type { AssetRegistryWriter, SoundAudio } from '@/shared/data/asset-registry';
import { fileFingerprint } from '@/shared/data/fingerprint';
import { BatchError, type UnitHandle, type UnitOfWork } from '@/shared/data/unit-of-work';
import { NotFoundError } from '@/shared/http/errors';
import type { MediaKind, MediaType } from '@/shared/http/media-types';
import type { UploadedFile } from '@/shared/http/multipart';
import type { ObjectStore, StoredObject } from '@/shared/storage/object-store';
import type { AudioVersionRecord, AudioVersionsRepository } from './library.audio-versions.repository';
import { mediaDraftSlot } from './library.media-drafts.repository';
import type { MediaDraftAssetType, MediaDraftWriteTarget } from './library.media-drafts.service';

/** The recording an asset (or one of a grapheme's sounds) serves now, as its row records it. */
export interface ServedAudio {
  soundId: string | null;
  languageCode: string;
  key: string;
  contentType: string;
  fingerprint: string;
  /** Null for a file stored before sizes were kept. */
  bytes: number | null;
}

/** One recording slot: a word's, syllable's or sentence's audio, or that of a grapheme's sound. */
export interface AudioSlot {
  assetType: MediaDraftAssetType;
  assetId: string;
  /** The sound that holds a grapheme's audio; null otherwise. */
  soundId: string | null;
  languageCode: string;
}

/** Who uploaded a recording, when, and what they wrote about it. */
export interface AudioOrigin {
  uploadedBy: string;
  uploadedAt: Date;
  note: string | null;
}

/** An audio version as the API shows it. */
export interface AudioVersion {
  id: string;
  assetId: string;
  assetType: MediaDraftAssetType;
  soundId: string | null;
  /** 1-based per recording slot. */
  version: number;
  /** Whether the asset serves this recording now. */
  current: boolean;
  contentType: string;
  bytes: number | null;
  note: string | null;
  uploadedAt: string | null;
  /** For editors only, as a snapshot's author; null when unknown too. */
  uploadedBy: string | null;
  /** The signed-in route that serves the version's file (never public). */
  fileUrl: string;
}

export interface AudioVersionsServiceDeps {
  repository: AudioVersionsRepository;
  objects: ObjectStore;
  unitOfWork: UnitOfWork;
  registry: AssetRegistryWriter<UnitHandle>;
  targets: Record<MediaDraftAssetType, MediaDraftWriteTarget>;
  /** The registry's row of an asset, a deleted one's too. */
  findAsset: (id: string) => Promise<{ assetType: string } | undefined>;
  /** What a grapheme's audio fingerprint was made of; undefined when it was never stored. */
  soundAudioOf: (audioFingerprint: string) => Promise<SoundAudio[] | undefined>;
  now?: () => Date;
  generateId?: () => string;
}

/** Numbered recordings (Git Issue #39, R-60): every one that was served is kept, with its file. */
export interface AudioVersionsService {
  /** The recording the slot serves now; undefined for none. Read it before the unit that replaces it. */
  served: (assetType: MediaDraftAssetType, assetId: string, soundId: string | null) => Promise<ServedAudio | undefined>;
  /**
   * Inside the unit that made `stored` the served recording, after its write: records it as the slot's next version. The
   * one served before gets its own version first when it has none (its uploader is unknown).
   */
  record: (unit: UnitHandle, slot: AudioSlot, before: ServedAudio | undefined, stored: { key: string; contentType: string; fingerprint: string; bytes: number }, origin: AudioOrigin) => Promise<void>;
  /** A person's upload: stores the checked file under `<dir>/audio/<version id>`, serves it and records it, in one unit. */
  upload: (slot: AudioSlot & { dir: string }, file: UploadedFile, type: MediaType, by: { email: string }, note?: string | null) => Promise<void>;
  /** Before a removal or a delete: makes sure what the asset (or one sound) serves has a version. */
  adopt: (assetType: MediaDraftAssetType, assetId: string, soundId?: string) => Promise<void>;
  /** An asset's versions, by sound and newest first; a deleted asset's too. 404 for an id the library never had. */
  list: (assetId: string, showUploader: boolean) => Promise<AudioVersion[]>;
  /**
   * The versions a snapshot's item pointed at: one, or one per sound of a grapheme that had a recording; none for an item
   * without audio. 404 when none of them was kept (replaced before versions were).
   */
  ofSnapshotItem: (item: { assetId: string; assetType: string; audioFingerprint: string | null }, showUploader: boolean) => Promise<AudioVersion[]>;
  /** A version's bytes; 404 when they are gone or a later recording took their place in the store. */
  file: (id: string) => Promise<StoredObject>;
}

export function createAudioVersionsService({ repository, objects, unitOfWork, registry, targets, findAsset, soundAudioOf, now = () => new Date(), generateId = randomUUID }: AudioVersionsServiceDeps): AudioVersionsService {
  const targetOf = (assetType: string): MediaDraftWriteTarget | undefined => (targets as Partial<Record<string, MediaDraftWriteTarget>>)[assetType];
  const servedBy = async (assetType: string, assetId: string): Promise<ServedAudio[]> => (await targetOf(assetType)?.servedAudio(assetId)) ?? [];

  /** A served recording nothing recorded: the previous image or a seed wrote it. */
  const recordUnknown = (unit: UnitHandle, assetType: string, assetId: string, served: ServedAudio): Promise<AudioVersionRecord> =>
    repository.record(
      {
        id: generateId(),
        assetId,
        assetType,
        soundId: served.soundId,
        slot: mediaDraftSlot(assetId, 'audio', served.soundId),
        languageCode: served.languageCode,
        objectKey: served.key,
        contentType: served.contentType,
        fingerprint: served.fingerprint,
        bytes: served.bytes,
        note: null,
        uploadedAt: null,
        uploadedBy: null,
        createdAt: now(),
      },
      unit,
    );

  /** The asset's versions, once every recording it serves has one. */
  const settled = async (assetType: string, assetId: string, served: readonly ServedAudio[]): Promise<AudioVersionRecord[]> => {
    const versions = await repository.listFor(assetId);
    const unknown = served.filter((audio) => !versions.some((row) => row.soundId === audio.soundId && row.fingerprint === audio.fingerprint));
    if (unknown.length === 0) return versions;
    await unitOfWork.run(async (unit) => {
      for (const audio of unknown) await recordUnknown(unit, assetType, assetId, audio);
    });
    return repository.listFor(assetId);
  };

  const record: AudioVersionsService['record'] = async (unit, { assetType, assetId, soundId, languageCode }, before, stored, origin) => {
    if (before && before.fingerprint !== stored.fingerprint) await recordUnknown(unit, assetType, assetId, before);
    await repository.record(
      {
        id: generateId(),
        assetId,
        assetType,
        soundId,
        slot: mediaDraftSlot(assetId, 'audio', soundId),
        languageCode,
        objectKey: stored.key,
        contentType: stored.contentType,
        fingerprint: stored.fingerprint,
        bytes: stored.bytes,
        ...origin,
        createdAt: now(),
      },
      unit,
    );
  };
  const served: AudioVersionsService['served'] = async (assetType, assetId, soundId) =>
    (await servedBy(assetType, assetId)).find((audio) => audio.soundId === soundId);

  const listed = async (assetType: string, assetId: string, showUploader: boolean, wanted: (row: AudioVersionRecord) => boolean): Promise<AudioVersion[]> => {
    const audio = await servedBy(assetType, assetId);
    return (await settled(assetType, assetId, audio)).filter(wanted).map((row) => ({
      id: row.id,
      assetId: row.assetId,
      assetType: row.assetType as MediaDraftAssetType,
      soundId: row.soundId,
      version: row.version,
      current: audio.some((one) => one.soundId === row.soundId && one.fingerprint === row.fingerprint),
      contentType: row.contentType,
      bytes: row.bytes,
      note: row.note,
      uploadedAt: row.uploadedAt?.toISOString() ?? null,
      uploadedBy: showUploader ? row.uploadedBy : null,
      fileUrl: `/api/library/audio-versions/${row.id}/file`,
    }));
  };

  return {
    served,
    record,

    upload: async ({ dir, ...slot }, file, type, by, note = null) => {
      const field: MediaKind = 'audio';
      const key = `${dir}/audio/${generateId()}.${type.extension}`;
      const before = await served(slot.assetType, slot.assetId, slot.soundId);
      const { size, checksum } = await objects.putFile(key, file.path, type.contentType);
      // From the object store's metadata, never from reading the file back.
      const stored = { key, contentType: type.contentType, fingerprint: fileFingerprint(field, { key, contentType: type.contentType, size, checksum }), bytes: size };
      const at = now();
      try {
        await unitOfWork.run(async (unit) => {
          const facts = await targets[slot.assetType].write(unit, slot.assetId, field, slot.soundId, stored);
          await registry.touch(unit, slot.assetId, { ...facts, at });
          await record(unit, slot, before, stored, { uploadedBy: by.email, uploadedAt: at, note });
        });
      } catch (error: unknown) {
        // Best effort: nothing points to it.
        await Promise.allSettled([objects.delete(key)]);
        throw error instanceof BatchError ? new NotFoundError(`The ${slot.soundId === null ? slot.assetType : 'sound'} of this recording no longer exists`) : error;
      }
    },

    adopt: async (assetType, assetId, soundId) => {
      const audio = await servedBy(assetType, assetId);
      await settled(assetType, assetId, soundId === undefined ? audio : audio.filter((one) => one.soundId === soundId));
    },

    list: async (assetId, showUploader) => {
      const asset = await findAsset(assetId);
      if (!asset) throw new NotFoundError(`Library asset "${assetId}" not found`);
      return listed(asset.assetType, assetId, showUploader, () => true);
    },

    ofSnapshotItem: async ({ assetId, assetType, audioFingerprint }, showUploader) => {
      if (audioFingerprint === null) return [];
      const recordings = assetType === 'grapheme' ? await soundAudioOf(audioFingerprint) : [{ soundId: null, fingerprint: audioFingerprint }];
      const versions = await listed(assetType, assetId, showUploader, (row) =>
        (recordings ?? []).some((one) => one.soundId === row.soundId && one.fingerprint === row.fingerprint),
      );
      if (versions.length === 0) throw new NotFoundError('The recording this snapshot pointed at was not kept: it was replaced before versions were');
      return versions;
    },

    file: async (id) => {
      const row = await repository.find(id);
      if (!row) throw new NotFoundError(`Audio version "${id}" not found`);
      // The previous image writes a new recording over the old one's file: those bytes are the later version's.
      const versions = await settled(row.assetType, row.assetId, await servedBy(row.assetType, row.assetId));
      const overwritten = versions.some((other) => other.slot === row.slot && other.version > row.version && other.objectKey === row.objectKey);
      const object = overwritten ? undefined : await objects.get(row.objectKey);
      if (!object) throw new NotFoundError("This version's file is no longer in the store");
      return { bytes: object.bytes, contentType: row.contentType };
    },
  };
}
