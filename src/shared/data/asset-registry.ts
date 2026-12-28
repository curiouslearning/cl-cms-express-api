import type { Database } from '@/shared/db/client';

/**
 * The asset registry writer port (spec 019, research R3). Every library asset (grapheme, phoneme, syllable, word,
 * sentence, UI text) has one registry row that shares the asset's id; the repository that owns the asset calls this port
 * INSIDE the transaction of the asset's own write, so the asset and its row commit or roll back together. The
 * implementation lives in the library feature; phonics and languages see only this interface.
 */

/**
 * The types games know: the published language file and game requirements list these (Git Issue #43). UI text is the
 * parent app's, so it never reaches either.
 */
export const GAME_ASSET_TYPES = ['grapheme', 'phoneme', 'syllable', 'word', 'sentence'] as const;
export type GameAssetType = (typeof GAME_ASSET_TYPES)[number];
export const isGameAssetType = (type: string): type is GameAssetType => (GAME_ASSET_TYPES as readonly string[]).includes(type);

/** Every type of the library registry: the game types and the parent app's UI text (Git Issue #43). */
export const ASSET_TYPES = [...GAME_ASSET_TYPES, 'ui_text'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

/** One sound of a grapheme and its recording's fingerprint: what a grapheme's audio fingerprint is made of (Git Issue #39). */
export interface SoundAudio {
  soundId: string;
  fingerprint: string;
}

export interface RegistryEntry {
  /** The asset's own id. */
  id: string;
  languageCode: string;
  type: AssetType;
  text: string;
  /** What the key's slug is made from when it isn't the text (UI text: its app key, Git Issue #43). */
  keyText?: string | undefined;
  contentFingerprint: string;
  audioFingerprint: string | null;
  /** A grapheme with audio: which recording each of its sounds has, kept under `audioFingerprint` (Git Issue #39). */
  soundAudio?: readonly SoundAudio[] | undefined;
  at: Date;
}

export interface RegistryChange {
  text?: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
  /** A grapheme with audio: which recording each of its sounds has, kept under `audioFingerprint` (Git Issue #39). */
  soundAudio?: readonly SoundAudio[] | undefined;
  at: Date;
}

/** `Tx` is the unit of work of the implementation: a Drizzle transaction, or a `MockUnit` for in-memory mocks. */
export interface AssetRegistryWriter<Tx> {
  /** Idempotent on `id`: an existing row is left untouched (so seeding can run again). Assigns the stable key. */
  register: (tx: Tx, entry: RegistryEntry) => Promise<void>;
  /** Updates text and fingerprints and bumps `updatedAt`. Fails when the row is missing or retired (a defect). */
  touch: (tx: Tx, id: string, change: RegistryChange) => Promise<void>;
  /** Keeps what a grapheme's audio fingerprint is made of when its own write did not (Git Issue #39); a kept one stays. */
  keepSoundAudio: (tx: Tx, grapheme: { id: string; languageCode: string; audioFingerprint: string; soundAudio: readonly SoundAudio[] }) => Promise<void>;
  /** Marks the row retired (the key stays reserved). Fails when there is no row. */
  retire: (tx: Tx, id: string, at: Date) => Promise<void>;
  /** Removes every row of a language (the language delete). */
  deleteByLanguage: (tx: Tx, languageCode: string) => Promise<void>;
}

/** A Drizzle transaction. */
export type DbTx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** The mock's stand-in for a transaction: undo steps run in reverse when the unit fails. */
export interface MockUnit {
  undo: (() => void)[];
}

/** Runs `run` as one all-or-nothing unit over in-memory data: on a throw every registered undo runs, newest first. */
export async function atomic<T>(run: (unit: MockUnit) => Promise<T>): Promise<T> {
  const unit: MockUnit = { undo: [] };
  try {
    return await run(unit);
  } catch (error: unknown) {
    for (const step of unit.undo.reverse()) step();
    throw error;
  }
}

/** A writer that does nothing, for a repository built without a registry (unit tests of one feature). */
export const noRegistry = <Tx>(): AssetRegistryWriter<Tx> => ({
  register: () => Promise.resolve(),
  touch: () => Promise.resolve(),
  keepSoundAudio: () => Promise.resolve(),
  retire: () => Promise.resolve(),
  deleteByLanguage: () => Promise.resolve(),
});
