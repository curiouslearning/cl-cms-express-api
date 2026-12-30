import type { UnitHandle } from '@/shared/data/unit-of-work';
import type { AudioVersionsRepository } from './library.audio-versions.repository';
import type { LibraryRepository } from './library.repository';
import { contentMarkerOf } from './library.reviews.marker';
import type { ReviewsRepository, StateReview } from './library.reviews.repository';
import { currentReview, type CurrentReview } from './library.reviews.service';
import type { SnapshotsService } from './library.snapshots.service';
import type { SourceItem } from './library.source';
import type { SnapshotItem } from './library.types';

/** A review state as a record keeps it: when it was set can be read from the history. */
export type RecordedReview = Pick<CurrentReview, 'state' | 'changedSince'>;

/** One served recording of an asset and its review state at that moment. */
export interface RecordingProvenance extends RecordedReview {
  /** The letter's sound it belongs to; null for any other asset. */
  soundId: string | null;
  /** Its version number; null for a recording no version was kept of. */
  version: number | null;
}

/** One asset as it was used: its audio fingerprint is in the snapshot, which never changes. */
export interface AssetProvenance {
  key: string;
  review: RecordedReview;
  recordings: RecordingProvenance[];
}

/** What a language's library was when something was made from it (Git Issue #58, R-66). */
export interface LibraryProvenance {
  /** Null when no asset was used. */
  snapshotId: string | null;
  assets: AssetProvenance[];
}

/** The same before its snapshot is stored: `keepSnapshot` stores it in the caller's unit and answers its id. */
export interface LibraryProvenanceDraft {
  assets: AssetProvenance[];
  /** Null when no asset was used. */
  keepSnapshot: ((unit: UnitHandle) => Promise<string>) | null;
}

export interface ProvenanceServiceDeps {
  snapshots: Pick<SnapshotsService, 'capture'>;
  /** Every item of a language, as the sources report it. */
  items: (languageCode: string) => Promise<SourceItem[]>;
  reviews: Pick<ReviewsRepository, 'currentByLanguage' | 'currentRecordingsByLanguage'>;
  audioVersions: Pick<AudioVersionsRepository, 'listByLanguage'>;
  soundAudioOf: LibraryRepository['soundAudioOf'];
}

export interface ProvenanceService {
  /**
   * Reads what a snapshot of the language holds now, to be kept in `by`'s name when what was made from it is recorded, and the review state of
   * the assets with these keys and of the recordings they serve. An asset deleted since its key was read is left out, as
   * the snapshot does not hold it.
   */
  record: (languageCode: string, keys: readonly string[], by: string) => Promise<LibraryProvenanceDraft>;
}

export function createProvenanceService({ snapshots, items, reviews, audioVersions, soundAudioOf }: ProvenanceServiceDeps): ProvenanceService {
  /** The recordings a snapshot's item points at, by sound. */
  const servedBy = async ({ type, audioFingerprint }: SnapshotItem): Promise<{ soundId: string | null; fingerprint: string }[]> => {
    if (audioFingerprint === null) return [];
    return type === 'grapheme' ? ((await soundAudioOf(audioFingerprint)) ?? []) : [{ soundId: null, fingerprint: audioFingerprint }];
  };

  return {
    record: async (languageCode, keys, by) => {
      if (keys.length === 0) return { assets: [], keepSnapshot: null };
      const snapshot = await snapshots.capture(languageCode, by);
      const [sourceItems, ownStates, recordingStates, versions] = await Promise.all([
        items(languageCode),
        reviews.currentByLanguage(languageCode),
        reviews.currentRecordingsByLanguage(languageCode),
        audioVersions.listByLanguage(languageCode),
      ]);
      const sources = new Map(sourceItems.map((item) => [item.asset.id, item]));
      const byKey = new Map(snapshot.items.map((item) => [item.key, item]));
      const used = keys.flatMap((key) => byKey.get(key) ?? []);
      const assets = await Promise.all(
        used.map(async (item): Promise<AssetProvenance> => {
          const source = sources.get(item.assetId);
          const stateOf = (review: StateReview | undefined): RecordedReview => {
            const { state, changedSince } = currentReview(review, () => (source ? contentMarkerOf(source) : null));
            return { state, changedSince };
          };
          const recordings = (await servedBy(item)).map(({ soundId, fingerprint }): RecordingProvenance => {
            const version = versions.find((row) => row.assetId === item.assetId && row.soundId === soundId && row.fingerprint === fingerprint);
            return { soundId, version: version?.version ?? null, ...stateOf(version && recordingStates.get(version.id)) };
          });
          return { key: item.key, review: stateOf(ownStates.get(item.assetId)), recordings };
        }),
      );
      return { assets, keepSnapshot: snapshot.keep };
    },
  };
}
