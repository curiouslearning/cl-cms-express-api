import type { UnitHandle } from '@/shared/data/unit-of-work';
import type { libraryAudioVersionsTable } from './library.schema';

/** A stored audio version (Git Issue #39). */
export type AudioVersionRecord = typeof libraryAudioVersionsTable.$inferSelect;

/** What an insert takes: the store assigns the number. */
export type NewAudioVersion = Omit<AudioVersionRecord, 'version'>;

/** By sound (none first), the newest version of each first. */
export const bySoundThenNewest = (a: AudioVersionRecord, b: AudioVersionRecord): number => {
  const [left, right] = [a.soundId ?? '', b.soundId ?? ''];
  return left === right ? b.version - a.version : left < right ? -1 : 1;
};

/**
 * Data-access port for `library_audio_versions` (rows are only added) and the reads of `library_grapheme_audio`.
 * Implementations: `library.audio-versions.repository.mock.ts` and `library.audio-versions.repository.postgres.ts`; both
 * pass `__tests__/library.audio-versions.repository.feature`.
 */
export interface AudioVersionsRepository {
  /**
   * Inside the caller's unit: stores the slot's next version, or returns the one it already has with this fingerprint.
   * Two units that write one slot run one after the other, from this call to the end of the first. The language row stays
   * locked too, so its delete never passes a recording unseen; `BatchError { reason: 'no-language' }` when it is gone.
   */
  record: (version: NewAudioVersion, unit: UnitHandle) => Promise<AudioVersionRecord>;
  find: (id: string) => Promise<AudioVersionRecord | undefined>;
  /** How many versions a language has: with any, it cannot be deleted (R-60). */
  countByLanguage: (languageCode: string) => Promise<number>;
  /** An asset's versions (`bySoundThenNewest`), a deleted asset's too. */
  listFor: (assetId: string) => Promise<AudioVersionRecord[]>;
  /** Every version of a language, in no order (one read, for a record of the whole language; Git Issue #58). */
  listByLanguage: (languageCode: string) => Promise<AudioVersionRecord[]>;
}
