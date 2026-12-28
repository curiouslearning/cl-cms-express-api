import { randomUUID } from 'node:crypto';
import type { CurrentUser } from '@/shared/auth/auth';
import { fileFingerprint } from '@/shared/data/fingerprint';
import type { AssetRegistryWriter, SoundAudio } from '@/shared/data/asset-registry';
import { BatchError, type UnitHandle, type UnitOfWork } from '@/shared/data/unit-of-work';
import { BadRequestError, ConflictError, NotFoundError, UnsupportedMediaTypeError } from '@/shared/http/errors';
import { acceptedTypes, checkAudioContent, checkImageContent, mediaType, type MediaKind } from '@/shared/http/media-types';
import type { UploadedFile } from '@/shared/http/multipart';
import type { ObjectStore, StoredObject } from '@/shared/storage/object-store';
import type { AudioVersionsService, ServedAudio } from './library.audio-versions.service';
import { mediaDraftSlot, type MediaDraftRecord, type MediaDraftsRepository } from './library.media-drafts.repository';

/** Who wrote: a token's write (`credential` not `session`) becomes a draft (Git Issue #83, as #120 for documents). */
export type MediaWriter = Pick<CurrentUser, 'email' | 'credential'>;
export const isDraftWriter = (by: MediaWriter): boolean => by.credential !== 'session';

export type MediaDraftAssetType = 'grapheme' | 'word' | 'syllable' | 'sentence';

/** The asset field a draft is for: a grapheme's image, a grapheme sound's audio, a word's, syllable's or sentence's audio. */
export interface MediaDraftTarget {
  assetType: MediaDraftAssetType;
  assetId: string;
  field: MediaKind;
  /** The sound that holds a grapheme's audio; null otherwise. */
  soundId: string | null;
  languageCode: string;
  /** The asset's key prefix (`graphemes/<id>`, `words/<id>`, …): the draft's file is `<dir>/drafts/<draftId>.<ext>`. */
  dir: string;
}

/** A stored file as the asset's row records it. */
export interface StoredMedia {
  key: string;
  contentType: string;
  fingerprint: string;
  bytes: number;
}

/** What the registry stores for an asset after the write (its entry is touched from these). */
export interface MediaRegistryFacts {
  text: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
  /** A grapheme's: the recording of each sound that has one (Git Issue #39). */
  soundAudio?: readonly SoundAudio[] | undefined;
}

/** One asset type's media, as a person's accept writes it (phonics' targets are wired in app.ts). */
export interface MediaDraftWriteTarget {
  /** The file the asset (or the grapheme's sound) serves now, null for none; undefined when it is gone. */
  servedKey: (assetId: string, field: MediaKind, soundId: string | null) => Promise<string | null | undefined>;
  /** The recordings the asset serves now: one, or one per sound of a grapheme; none when it is gone. */
  servedAudio: (assetId: string) => Promise<ServedAudio[]>;
  /** A grapheme's sounds in order, each with its recording's fingerprint; other types have none (Git Issue #39). */
  sounds?: (assetId: string) => Promise<{ soundId: string; fingerprint: string | null }[]>;
  /** Points the row at `stored` inside the unit and returns the asset's registry facts; `BatchError` when it is gone. */
  write: (unit: UnitHandle, assetId: string, field: MediaKind, soundId: string | null, stored: StoredMedia) => Promise<MediaRegistryFacts>;
}

/** A media draft as the API and the tools show it. */
export interface MediaDraft {
  id: string;
  assetId: string;
  assetType: MediaDraftAssetType;
  field: MediaKind;
  soundId: string | null;
  contentType: string;
  bytes: number;
  /** What the sender wrote about a recording (Git Issue #39). */
  note: string | null;
  status: MediaDraftRecord['status'];
  createdAt: string;
  createdBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  /** The signed-in route that serves the draft's file for review (never public). */
  fileUrl: string;
}

export interface MediaDraftsServiceDeps {
  repository: MediaDraftsRepository;
  objects: ObjectStore;
  unitOfWork: UnitOfWork;
  registry: AssetRegistryWriter<UnitHandle>;
  targets: Record<MediaDraftAssetType, MediaDraftWriteTarget>;
  /** An accepted recording is the slot's next version (Git Issue #39). */
  versions: Pick<AudioVersionsService, 'adopt' | 'record'>;
  now?: () => Date;
  generateId?: () => string;
}

export interface MediaDraftsService {
  /** Stores a token's file, with what it wrote about it, as a pending draft of the target; the slot's earlier pending draft is superseded. */
  propose: (target: MediaDraftTarget, file: UploadedFile, by: MediaWriter, note?: string | null) => Promise<MediaDraft>;
  /**
   * A person accepts a pending draft: in one unit the draft is marked accepted, the asset's row points at its file and
   * the registry entry follows; a recording is also recorded as the next version, by the draft's sender (#39), and a
   * picture replaces the one served before, whose file is then removed. 409 when not pending, 404 when the asset is gone.
   */
  accept: (id: string, by: MediaWriter) => Promise<MediaDraft>;
  /** A person discards a pending draft; its file is removed. 409 when not pending. */
  discard: (id: string, by: MediaWriter) => Promise<MediaDraft>;
  /** The draft's file, for review. */
  file: (id: string) => Promise<StoredObject>;
  /** The pending drafts of these assets, newest first. */
  pending: (assetIds: readonly string[]) => Promise<MediaDraft[]>;
  /** How many pending drafts each asset of a language has (none absent), in one read. */
  pendingCounts: (languageCode: string) => Promise<Map<string, number>>;
  /** Removes an asset's drafts (or one sound's) and their files: the asset or the sound was deleted. */
  forget: (assetId: string, soundId?: string) => Promise<void>;
}

export const toMediaDraft = (row: MediaDraftRecord): MediaDraft => ({
  id: row.id,
  assetId: row.assetId,
  assetType: row.assetType as MediaDraftAssetType,
  field: row.field as MediaKind,
  soundId: row.soundId,
  contentType: row.contentType,
  bytes: row.bytes,
  note: row.note,
  status: row.status,
  createdAt: row.createdAt.toISOString(),
  createdBy: row.createdBy,
  reviewedBy: row.reviewedBy,
  reviewedAt: row.reviewedAt?.toISOString() ?? null,
  fileUrl: `/api/library/media-drafts/${row.id}/file`,
});

const NOT_PENDING = 'This media draft is no longer pending: it was accepted, discarded or replaced by a newer one';

export function createMediaDraftsService({ repository, objects, unitOfWork, registry, targets, versions, now = () => new Date(), generateId = randomUUID }: MediaDraftsServiceDeps): MediaDraftsService {
  /** Best effort: a file left behind is never served (no row points to it). */
  const discardFiles = async (keys: readonly string[]): Promise<void> => {
    await Promise.allSettled(keys.map((key) => objects.delete(key)));
  };
  const requireDraft = async (id: string): Promise<MediaDraftRecord> => {
    const row = await repository.find(id);
    if (!row) throw new NotFoundError(`Media draft "${id}" not found`);
    return row;
  };
  /** Marks a pending draft reviewed in one unit; a draft that stopped being pending meanwhile is a 409. */
  const review = async (id: string, status: 'accepted' | 'discarded', by: MediaWriter): Promise<MediaDraftRecord> => {
    try {
      return await unitOfWork.run((unit) => repository.review(id, { status, by: by.email, at: now() }, unit));
    } catch (error: unknown) {
      if (error instanceof BatchError) throw new ConflictError(NOT_PENDING);
      throw error;
    }
  };

  const forget = async (assetId: string, soundId?: string): Promise<void> => {
    const gone = await repository.deleteFor(assetId, soundId);
    // An accepted draft's file is the asset's: its delete removes a picture, and a recording is a version (#39).
    await discardFiles(gone.filter((row) => row.status === 'pending').map((row) => row.objectKey));
  };

  return {
    propose: async (target, file, by, note = null) => {
      const type = mediaType(target.field, file.mimeType);
      if (!type) throw new UnsupportedMediaTypeError(`"${file.mimeType}" is not an accepted ${target.field} type (${acceptedTypes(target.field)})`);
      if (file.size === 0) throw new BadRequestError('The uploaded file is empty');
      if (target.field === 'audio') checkAudioContent(type, file.head);
      else checkImageContent(type, file.head);
      const id = generateId();
      const key = `${target.dir}/drafts/${id}.${type.extension}`;
      const { size, checksum } = await objects.putFile(key, file.path, type.contentType);
      const row = {
        id,
        assetId: target.assetId,
        assetType: target.assetType,
        field: target.field,
        soundId: target.soundId,
        slot: mediaDraftSlot(target.assetId, target.field, target.soundId),
        languageCode: target.languageCode,
        objectKey: key,
        contentType: type.contentType,
        // The fingerprint the asset's row records once a person accepts it: the file keeps this key.
        fingerprint: fileFingerprint(target.field, { key, contentType: type.contentType, size, checksum }),
        bytes: size,
        createdAt: now(),
        createdBy: by.email,
        note,
      };
      let written = false as boolean;
      let inserted: Awaited<ReturnType<MediaDraftsRepository['insert']>>;
      try {
        inserted = await unitOfWork.run(async (unit) => {
          const result = await repository.insert(row, unit);
          written = true;
          return result;
        });
      } catch (error: unknown) {
        // As an upload's (#39): once the work finished, the commit is in doubt and may still land, so the file stays.
        if (!written) await discardFiles([key]);
        throw error;
      }
      const { draft, superseded } = inserted;
      if (superseded) await discardFiles([superseded.objectKey]);
      // A person may have deleted the asset (or the sound) since it was checked, and its delete forgot its drafts before
      // this one was stored: forget it now, so no pending draft is left that nothing can reach.
      if ((await targets[target.assetType].servedKey(target.assetId, target.field, target.soundId)) === undefined) {
        await forget(target.assetId, target.soundId ?? undefined);
        throw new NotFoundError(`The ${target.assetType} of this media draft no longer exists`);
      }
      return toMediaDraft(draft);
    },

    accept: async (id, by) => {
      const draft = await requireDraft(id);
      if (draft.status !== 'pending') throw new ConflictError(NOT_PENDING);
      const target = targets[draft.assetType as MediaDraftAssetType];
      const field = draft.field as MediaKind;
      const gone = (): NotFoundError => new NotFoundError(`The ${draft.assetType} of this media draft no longer exists`);
      // Checked again at accept time: the asset and the draft's file must still be there.
      const previous = await target.servedKey(draft.assetId, field, draft.soundId);
      if (previous === undefined) throw gone();
      if (!(await objects.exists(draft.objectKey))) throw new ConflictError("This media draft's file is gone: discard it and upload the file again");
      const assetType = draft.assetType as MediaDraftAssetType;
      if (field === 'audio') await versions.adopt(assetType, draft.assetId);
      const stored = { key: draft.objectKey, contentType: draft.contentType, fingerprint: draft.fingerprint, bytes: draft.bytes };
      const at = now();
      let reviewed: MediaDraftRecord;
      try {
        reviewed = await unitOfWork.run(async (unit) => {
          const row = await repository.review(id, { status: 'accepted', by: by.email, at }, unit);
          let facts: MediaRegistryFacts;
          try {
            facts = await target.write(unit, draft.assetId, field, draft.soundId, stored);
          } catch (error: unknown) {
            throw error instanceof BatchError ? gone() : error;
          }
          await registry.touch(unit, draft.assetId, { ...facts, at });
          if (field === 'audio') {
            const slot = { assetType, assetId: draft.assetId, soundId: draft.soundId, languageCode: draft.languageCode };
            await versions.record(unit, slot, stored, { uploadedBy: draft.createdBy, uploadedAt: draft.createdAt, note: draft.note });
          }
          return row;
        });
      } catch (error: unknown) {
        if (error instanceof BatchError) throw new ConflictError(NOT_PENDING);
        throw error;
      }
      if (field === 'image' && previous !== null && previous !== draft.objectKey) await discardFiles([previous]);
      return toMediaDraft(reviewed);
    },

    discard: async (id, by) => {
      const draft = await requireDraft(id);
      if (draft.status !== 'pending') throw new ConflictError(NOT_PENDING);
      const reviewed = await review(id, 'discarded', by);
      await discardFiles([draft.objectKey]);
      return toMediaDraft(reviewed);
    },

    file: async (id) => {
      const draft = await requireDraft(id);
      const object = draft.status === 'pending' ? await objects.get(draft.objectKey) : undefined;
      if (!object) throw new NotFoundError('No file for this media draft: only a pending draft has one to review');
      return { bytes: object.bytes, contentType: draft.contentType };
    },

    pending: async (assetIds) => (await repository.listPending(assetIds)).map(toMediaDraft),

    pendingCounts: (languageCode) => repository.countPending(languageCode),

    forget,
  };
}
