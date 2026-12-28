import { randomUUID } from 'node:crypto';
import type { SoundAudio } from '@/shared/data/asset-registry';
import type { UnitHandle } from '@/shared/data/unit-of-work';
import type { GraphemePatch, PhonemePatch, PhonicsRepository, WordPatch } from './phonics.repository';

/** What the registry stores for an asset the batch wrote (the workflow registers or touches it from these). */
export interface BatchRegistryFacts {
  id: string;
  type: 'grapheme' | 'phoneme' | 'word';
  languageCode: string;
  text: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
  /** A grapheme with audio: the recording of each sound that has one (Git Issue #39). */
  soundAudio?: readonly SoundAudio[];
}

/**
 * The phonics half of a bulk write (spec 021, R18): plain items in, the narrow batch methods of the repository out.
 * It builds the rows (ids, timestamps) and passes the unit's handle on; it writes nothing but phonics tables and never
 * touches the registry. Every method stops at the first item that cannot be written with a `BatchError`.
 */
export interface PhonicsBatchWriter {
  insertPhonemes: (unit: UnitHandle, language: string, items: readonly { label: string; ipa: string | null }[]) => Promise<string[]>;
  updatePhonemes: (unit: UnitHandle, items: readonly { id: string; label?: string; ipa?: string | null }[]) => Promise<void>;
  insertGraphemes: (unit: UnitHandle, language: string, items: readonly { text: string; notes: string }[]) => Promise<string[]>;
  updateGraphemes: (unit: UnitHandle, items: readonly { id: string; text?: string; notes?: string }[]) => Promise<void>;
  insertGraphemeSounds: (unit: UnitHandle, items: readonly { graphemeId: string; phonemeId: string; sortOrder: number }[]) => Promise<string[]>;
  /** Locks the rows of this kind that exist among `ids` (`FOR UPDATE`) until the unit ends. */
  lockAssets: (unit: UnitHandle, kind: 'phoneme' | 'grapheme' | 'word', ids: readonly string[]) => Promise<void>;
  /** The sortOrder a new sound of each grapheme takes: highest existing + 1, 0 when it has none (read in the unit; call after the graphemes are locked). */
  nextSoundOrders: (unit: UnitHandle, graphemeIds: readonly string[]) => Promise<Map<string, number>>;
  insertWords: (unit: UnitHandle, language: string, items: readonly { text: string; gloss: string | null; tags: readonly string[] }[]) => Promise<string[]>;
  updateWords: (unit: UnitHandle, items: readonly { id: string; text?: string; gloss?: string | null; tags?: readonly string[] }[]) => Promise<void>;
  /** Sets each word's segments (positions 0..n-1), replacing the ones it has. */
  setWordSegments: (unit: UnitHandle, items: readonly { wordId: string; soundIds: readonly string[] }[]) => Promise<void>;
  /** The registry facts of these assets as the unit sees them (reads only). */
  registryFacts: (unit: UnitHandle, ids: readonly string[]) => Promise<BatchRegistryFacts[]>;
}

export interface PhonicsBatchDeps {
  repository: PhonicsRepository;
  now?: () => Date;
  generateId?: () => string;
}

export function createPhonicsBatchWriter({ repository, now = () => new Date(), generateId = randomUUID }: PhonicsBatchDeps): PhonicsBatchWriter {
  const stamp = (): { createdAt: Date; updatedAt: Date } => {
    const at = now();
    return { createdAt: at, updatedAt: at };
  };
  const optional = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

  return {
    insertPhonemes: async (unit, language, items) => {
      const rows = items.map((item) => ({ id: generateId(), languageCode: language, label: item.label, ipa: item.ipa, ...stamp() }));
      await repository.insertPhonemes(rows, unit);
      return rows.map((row) => row.id);
    },
    updatePhonemes: (unit, items) =>
      repository.updatePhonemes(items.map(({ id, ...fields }): { id: string; patch: PhonemePatch } => ({ id, patch: { ...optional(fields), updatedAt: now() } })), unit),
    insertGraphemes: async (unit, language, items) => {
      const rows = items.map((item) => ({
        id: generateId(), languageCode: language, text: item.text, notes: item.notes, imageKey: null, imageType: null, imageFingerprint: null, imageBytes: null, ...stamp(),
      }));
      await repository.insertGraphemes(rows, unit);
      return rows.map((row) => row.id);
    },
    updateGraphemes: (unit, items) =>
      repository.updateGraphemes(items.map(({ id, ...fields }): { id: string; patch: GraphemePatch } => ({ id, patch: { ...optional(fields), updatedAt: now() } })), unit),
    insertGraphemeSounds: async (unit, items) => {
      const rows = items.map((item) => ({
        id: generateId(), graphemeId: item.graphemeId, phonemeId: item.phonemeId, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, sortOrder: item.sortOrder, ...stamp(),
      }));
      await repository.insertGraphemeSounds(rows, unit);
      return rows.map((row) => row.id);
    },
    lockAssets: (unit, kind, ids) => repository.lockAssets(kind, ids, unit),
    nextSoundOrders: (unit, graphemeIds) => repository.nextSoundOrders(graphemeIds, unit),
    insertWords: async (unit, language, items) => {
      const rows = items.map((item) => ({
        id: generateId(), languageCode: language, text: item.text, gloss: item.gloss, tags: [...item.tags], audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, ...stamp(),
      }));
      await repository.insertWords(rows, unit);
      return rows.map((row) => row.id);
    },
    updateWords: (unit, items) =>
      repository.updateWords(
        items.map(({ id, tags, ...fields }): { id: string; patch: WordPatch } => ({ id, patch: { ...optional(fields), ...(tags === undefined ? {} : { tags: [...tags] }), updatedAt: now() } })),
        unit,
      ),
    setWordSegments: (unit, items) => repository.insertWordSegments(items.map((item) => ({ wordId: item.wordId, soundIds: item.soundIds })), unit),
    registryFacts: (unit, ids) => repository.registryFacts(ids, unit),
  };
}
