import type { Database } from '@/shared/db/client';

/**
 * The asset registry writer port (spec 019, research R3). Every library asset (grapheme, phoneme, syllable, word,
 * sentence) has one registry row that shares the asset's id; the repository that owns the asset calls this port
 * INSIDE the transaction of the asset's own write, so the asset and its row commit or roll back together. The
 * implementation lives in the library feature; phonics and languages see only this interface.
 */

export const ASSET_TYPES = ['grapheme', 'phoneme', 'syllable', 'word', 'sentence'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export interface RegistryEntry {
  /** The asset's own id. */
  id: string;
  languageCode: string;
  type: AssetType;
  text: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
  at: Date;
}

export interface RegistryChange {
  text?: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
  at: Date;
}

/** `Tx` is the unit of work of the implementation: a Drizzle transaction, or a `MockUnit` for in-memory mocks. */
export interface AssetRegistryWriter<Tx> {
  /** Idempotent on `id`: an existing row is left untouched (so seeding can run again). Assigns the stable key. */
  register: (tx: Tx, entry: RegistryEntry) => Promise<void>;
  /** Updates text and fingerprints and bumps `updatedAt`. Fails when the row is missing or retired (a defect). */
  touch: (tx: Tx, id: string, change: RegistryChange) => Promise<void>;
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
  retire: () => Promise.resolve(),
  deleteByLanguage: () => Promise.resolve(),
});
