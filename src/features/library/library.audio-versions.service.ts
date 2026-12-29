import { createHash, randomUUID } from 'node:crypto';
import type { AssetRegistryWriter, SoundAudio } from '@/shared/data/asset-registry';
import { fileFingerprint, graphemeAudioFingerprint } from '@/shared/data/fingerprint';
import { BatchError, type UnitHandle, type UnitOfWork } from '@/shared/data/unit-of-work';
import { NotFoundError } from '@/shared/http/errors';
import type { MediaKind, MediaType } from '@/shared/http/media-types';
import type { UploadedFile } from '@/shared/http/multipart';
import type { ObjectStore, StoredObject } from '@/shared/storage/object-store';
import type { AudioVersionRecord, AudioVersionsRepository } from './library.audio-versions.repository';
import { mediaDraftSlot } from './library.media-drafts.repository';
import type { MediaDraftAssetType, MediaDraftWriteTarget } from './library.media-drafts.service';
import { NOT_REVIEWED, type CurrentReview } from './library.reviews.service';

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
  /** The marker of its asset's content now (`contentMarkerOf`), for a review of the recording; null when the asset is deleted. */
  contentMarker: string | null;
  /** This recording's review state (Git Issue #40); a new version starts at `notReviewed`. */
  review: CurrentReview;
}

/** The recordings a snapshot's item pointed at. */
export interface SnapshotAudioVersions {
  versions: AudioVersion[];
  /** The ids of a grapheme's sounds whose recording was not kept. */
  notKept: string[];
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
  /** The accepted media draft that put this file in place, if one did. */
  acceptedDraft: (objectKey: string) => Promise<{ createdBy: string; createdAt: Date; note: string | null } | undefined>;
  /** The review states of an asset's recordings, by version id (Git Issue #40); all `notReviewed` without it. */
  reviewsOf?: (assetId: string, contentMarker: string | null) => Promise<Map<string, CurrentReview>>;
  /** The marker of an asset's content now (Git Issue #40); null for a deleted one, and without it. */
  contentMarker?: (assetId: string) => Promise<string | null>;
  now?: () => Date;
  generateId?: () => string;
}

/** Numbered recordings (Git Issue #39, R-60): every one that was served is kept, with its file. */
export interface AudioVersionsService {
  /**
   * Before a write that replaces or removes a recording: makes sure every recording the asset serves has a version (its
   * uploader unknown, unless an accepted draft names the file), and that what a grapheme's audio fingerprint is made of is kept.
   */
  adopt: (assetType: MediaDraftAssetType, assetId: string) => Promise<void>;
  /** Inside the unit that made `stored` the served recording, after its write: records it as the slot's next version (`id`, or a new one). */
  record: (unit: UnitHandle, slot: AudioSlot, stored: { key: string; contentType: string; fingerprint: string; bytes: number }, origin: AudioOrigin, id?: string) => Promise<void>;
  /** A person's upload: stores the checked file under `<dir>/audio/<version id>`, serves it and records it, in one unit. */
  upload: (slot: AudioSlot & { dir: string }, file: UploadedFile, type: MediaType, by: { email: string }, note?: string | null) => Promise<void>;
  /** An asset's versions, in the order of a grapheme's sounds (removed ones last) and newest first; a deleted asset's too. 404 for an id the library never had. */
  list: (assetId: string, showUploader: boolean) => Promise<AudioVersion[]>;
  /**
   * The versions a snapshot's item pointed at: one, or one per sound of a grapheme that had a recording; none for an item
   * without audio. `notKept`: the sounds whose recording was replaced before versions were kept; 404 when all were.
   */
  ofSnapshotItem: (item: { assetId: string; assetType: string; audioFingerprint: string | null }, showUploader: boolean) => Promise<SnapshotAudioVersions>;
  /** A version's bytes, never another recording's: 404 when they are gone or the file holds other ones. */
  file: (id: string) => Promise<StoredObject>;
}

/** The checksum kinds an object store driver reports (`PutResult`), so a fingerprint made on either is recognised. */
const CHECKSUMS = ['sha256', 'md5'] as const;

export function createAudioVersionsService({ repository, objects, unitOfWork, registry, targets, findAsset, soundAudioOf, acceptedDraft, reviewsOf = () => Promise.resolve(new Map()), contentMarker = () => Promise.resolve(null), now = () => new Date(), generateId = randomUUID }: AudioVersionsServiceDeps): AudioVersionsService {
  const targetOf = (assetType: string): MediaDraftWriteTarget | undefined => (targets as Partial<Record<string, MediaDraftWriteTarget>>)[assetType];
  const servedBy = async (assetType: string, assetId: string): Promise<ServedAudio[]> => (await targetOf(assetType)?.servedAudio(assetId)) ?? [];

  /** A served recording nothing recorded: the previous image or a seed wrote it, or a person accepted a token's draft there. */
  const recordUnknown = (unit: UnitHandle, assetType: string, assetId: string, served: ServedAudio, draft: Awaited<ReturnType<AudioVersionsServiceDeps['acceptedDraft']>>): Promise<AudioVersionRecord> =>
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
        note: draft?.note ?? null,
        uploadedAt: draft?.createdAt ?? null,
        uploadedBy: draft?.createdBy ?? null,
        createdAt: now(),
      },
      unit,
    );

  /** What a grapheme's audio fingerprint is made of now, when no write kept it (a release from before versions wrote it). */
  const unkeptSoundAudio = async (assetType: string, assetId: string): Promise<{ audioFingerprint: string; soundAudio: SoundAudio[] } | undefined> => {
    const sounds = (await targetOf(assetType)?.sounds?.(assetId)) ?? [];
    const audioFingerprint = graphemeAudioFingerprint(sounds.map((sound) => sound.fingerprint));
    if (audioFingerprint === null || (await soundAudioOf(audioFingerprint)) !== undefined) return undefined;
    return { audioFingerprint, soundAudio: sounds.flatMap(({ soundId, fingerprint }) => (fingerprint === null ? [] : [{ soundId, fingerprint }])) };
  };

  /** The asset's versions, once every recording it serves has one and a grapheme's set of them is kept. */
  const settled = async (assetType: string, assetId: string, served: readonly ServedAudio[]): Promise<AudioVersionRecord[]> => {
    const versions = await repository.listFor(assetId);
    const unknown = served.filter((audio) => !versions.some((row) => row.soundId === audio.soundId && row.fingerprint === audio.fingerprint));
    const [first] = served;
    const set = first === undefined ? undefined : await unkeptSoundAudio(assetType, assetId);
    if (first === undefined || (unknown.length === 0 && set === undefined)) return versions;
    const drafts = await Promise.all(unknown.map((audio) => acceptedDraft(audio.key)));
    await unitOfWork.run(async (unit) => {
      for (const [index, audio] of unknown.entries()) await recordUnknown(unit, assetType, assetId, audio, drafts[index]);
      if (set) await registry.keepSoundAudio(unit, { id: assetId, languageCode: first.languageCode, ...set });
    });
    return repository.listFor(assetId);
  };

  const record: AudioVersionsService['record'] = async (unit, { assetType, assetId, soundId, languageCode }, stored, origin, id = generateId()) => {
    await repository.record(
      {
        id,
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
  const adopt: AudioVersionsService['adopt'] = async (assetType, assetId) => {
    await settled(assetType, assetId, await servedBy(assetType, assetId));
  };

  const listed = async (assetType: string, assetId: string, showUploader: boolean, wanted: (row: AudioVersionRecord) => boolean): Promise<AudioVersion[]> => {
    const audio = await servedBy(assetType, assetId);
    const order = ((await targetOf(assetType)?.sounds?.(assetId)) ?? []).map((sound) => sound.soundId);
    const place = (soundId: string | null): number => (order.includes(soundId ?? '') ? order.indexOf(soundId ?? '') : order.length);
    const rows = (await settled(assetType, assetId, audio)).filter(wanted);
    const marker = await contentMarker(assetId);
    const states = await reviewsOf(assetId, marker);
    return rows.sort((a, b) => place(a.soundId) - place(b.soundId)).map((row) => ({
      id: row.id,
      assetId: row.assetId,
      assetType: row.assetType as MediaDraftAssetType,
      soundId: row.soundId,
      version: row.version,
      current: audio.some((one) => one.soundId === row.soundId && one.key === row.objectKey && one.fingerprint === row.fingerprint),
      contentType: row.contentType,
      bytes: row.bytes,
      note: row.note,
      uploadedAt: row.uploadedAt?.toISOString() ?? null,
      uploadedBy: showUploader ? row.uploadedBy : null,
      fileUrl: `/api/library/audio-versions/${row.id}/file`,
      contentMarker: marker,
      review: states.get(row.id) ?? NOT_REVIEWED,
    }));
  };

  return {
    adopt,
    record,

    upload: async ({ dir, ...slot }, file, type, by, note = null) => {
      const field: MediaKind = 'audio';
      const id = generateId();
      const key = `${dir}/audio/${id}.${type.extension}`;
      await adopt(slot.assetType, slot.assetId);
      const { size, checksum } = await objects.putFile(key, file.path, type.contentType);
      // From the object store's metadata, never from reading the file back.
      const stored = { key, contentType: type.contentType, fingerprint: fileFingerprint(field, { key, contentType: type.contentType, size, checksum }), bytes: size };
      const at = now();
      let written = false as boolean;
      try {
        await unitOfWork.run(async (unit) => {
          const facts = await targets[slot.assetType].write(unit, slot.assetId, field, slot.soundId, stored);
          await registry.touch(unit, slot.assetId, { ...facts, at });
          await record(unit, slot, stored, { uploadedBy: by.email, uploadedAt: at, note }, id);
          written = true;
        });
      } catch (error: unknown) {
        // Work that did not finish cannot be committed: its file goes. Once it finished, the error is the commit's, which
        // the database may still complete after the connection dropped, unseen by any read now: the file stays. Best
        // effort: a file left behind is never served.
        if (!written) await Promise.allSettled([objects.delete(key)]);
        throw error instanceof BatchError ? new NotFoundError(`The ${slot.soundId === null ? slot.assetType : 'sound'} of this recording no longer exists`) : error;
      }
    },

    list: async (assetId, showUploader) => {
      const asset = await findAsset(assetId);
      if (!asset) throw new NotFoundError(`Library asset "${assetId}" not found`);
      return listed(asset.assetType, assetId, showUploader, () => true);
    },

    ofSnapshotItem: async ({ assetId, assetType, audioFingerprint }, showUploader) => {
      if (audioFingerprint === null) return { versions: [], notKept: [] };
      const recordings: readonly { soundId: string | null; fingerprint: string }[] = assetType === 'grapheme' ? ((await soundAudioOf(audioFingerprint)) ?? []) : [{ soundId: null, fingerprint: audioFingerprint }];
      const versions = await listed(assetType, assetId, showUploader, (row) =>
        recordings.some((one) => one.soundId === row.soundId && one.fingerprint === row.fingerprint),
      );
      if (versions.length === 0) throw new NotFoundError('The recording this snapshot pointed at was not kept: it was replaced before versions were');
      const notKept = recordings.flatMap(({ soundId }) => (soundId === null || versions.some((version) => version.soundId === soundId) ? [] : [soundId]));
      return { versions, notKept };
    },

    file: async (id) => {
      const row = await repository.find(id);
      if (!row) throw new NotFoundError(`Audio version "${id}" not found`);
      const versions = await settled(row.assetType, row.assetId, await servedBy(row.assetType, row.assetId));
      const object = await objects.get(row.objectKey);
      const gone = () => new NotFoundError("This version's file is no longer in the store");
      if (!object) throw gone();
      // The previous image writes a new recording over the old one's file, so several versions can name one: the bytes say
      // whose they are.
      const checksums = CHECKSUMS.map((kind) => `${kind}:${createHash(kind).update(object.bytes).digest('hex')}`);
      const holds = ({ objectKey: key, contentType, fingerprint }: AudioVersionRecord): boolean =>
        checksums.some((checksum) => fileFingerprint('audio', { key, contentType, size: object.bytes.byteLength, checksum }) === fingerprint);
      // A recording from before fingerprints has one without a checksum (`legacyFileFingerprint`), which no bytes can
      // match: the file is its own while the bytes are no other version's and none was written there after it. Sizes came
      // after fingerprints and are only written with one, so a recording with a size has a checksum, as every upload does.
      const keptWithoutChecksum = (): boolean =>
        row.uploadedAt === null && row.bytes === null && !versions.some((other) => other.objectKey === row.objectKey && (other.version > row.version || holds(other)));
      if (!holds(row) && !keptWithoutChecksum()) throw gone();
      return { bytes: object.bytes, contentType: row.contentType };
    },
  };
}
