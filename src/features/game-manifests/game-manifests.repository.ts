import { compareText } from '@/shared/data/collation';
import type { gameManifestEntriesTable, gameManifestsTable } from './game-manifests.schema';
import type { GameManifestPurpose, GameManifestState } from './game-manifests.types';

/** A stored manifest: the table row without its insertion order (constitution II). */
export type GameManifestRecord = Omit<typeof gameManifestsTable.$inferSelect, 'seq'>;

/** A stored game of a manifest: the table row. */
export type GameManifestEntryRecord = typeof gameManifestEntriesTable.$inferSelect;

/** A manifest with its games, in position order. */
export interface StoredGameManifest {
  manifest: GameManifestRecord;
  entries: GameManifestEntryRecord[];
}

/** A group that lists a manifest (Git Issue #65), as a refused delete names it. */
export interface ManifestGroup {
  id: string;
  code: string;
  name: string;
}

export interface GameManifestFilter {
  langCode?: string | undefined;
  purpose?: GameManifestPurpose | undefined;
  state?: GameManifestState | undefined;
}

/**
 * List order shared by every implementation (data-model.md): language code in the root collation, the language
 * manifest first, then name in the root collation, then insertion order (`seq`).
 */
export const byListOrder = (
  a: Pick<GameManifestRecord, 'langCode' | 'purpose' | 'name'> & { seq: number },
  b: Pick<GameManifestRecord, 'langCode' | 'purpose' | 'name'> & { seq: number },
): number => {
  const byLanguage = compareText(a.langCode, b.langCode);
  if (byLanguage !== 0) return byLanguage;
  if (a.purpose !== b.purpose && (a.purpose === 'language' || b.purpose === 'language')) return a.purpose === 'language' ? -1 : 1;
  const byName = compareText(a.name, b.name);
  if (byName !== 0) return byName;
  return a.seq - b.seq;
};

/** Entry order: by manifest id (plain string order), then position. */
export const byManifestThenPosition = (a: GameManifestEntryRecord, b: GameManifestEntryRecord): number => {
  if (a.manifestId !== b.manifestId) return a.manifestId < b.manifestId ? -1 : 1;
  return a.position - b.position;
};

/**
 * A manifest lists each game once (the entries' primary key): throws, naming the first game listed twice, so both
 * implementations refuse duplicates the same way and before storing anything.
 */
export function assertDistinctEntries(stored: StoredGameManifest): void {
  const seen = new Set<string>();
  for (const { appKey } of stored.entries) {
    if (seen.has(appKey)) throw new Error(`Manifest "${stored.manifest.id}" lists the game "${appKey}" more than once`);
    seen.add(appKey);
  }
}

/**
 * The manifests (#121). Implementations: `game-manifests.repository.mock.ts` and
 * `game-manifests.repository.postgres.ts`; both pass `__tests__/game-manifests.repository.feature`.
 */
export interface GameManifestsRepository {
  /** Every manifest, or those of one language, purpose and/or state, in list order. */
  findAll: (filter?: GameManifestFilter) => Promise<GameManifestRecord[]>;
  findById: (id: string) => Promise<GameManifestRecord | undefined>;
  /** The language manifest of a language. */
  findLanguageManifest: (langCode: string) => Promise<GameManifestRecord | undefined>;
  /** The games of the given manifests, by manifest id then position. */
  findEntries: (manifestIds: readonly string[]) => Promise<GameManifestEntryRecord[]>;
  /**
   * Stores a new manifest with its games, atomically. `'language-taken'` when it is a language manifest and its
   * language already has one (nothing is stored); `'id-taken'` when the id is in use. Two games with one key throw
   * (`assertDistinctEntries`) and store nothing.
   */
  insert: (stored: StoredGameManifest) => Promise<StoredGameManifest | 'language-taken' | 'id-taken'>;
  /**
   * Read-modify-write under a lock on the manifest: `apply` gets the stored manifest and returns its new state, or
   * nothing to leave it as it is. The new state is stored atomically, its games replacing every stored game. An error
   * thrown by `apply` stores nothing and is rethrown. Answers the stored state after the write; undefined for an
   * unknown id. The manifest's id and language are kept whatever `apply` returns. A new state listing a game twice
   * throws (`assertDistinctEntries`) and stores nothing.
   */
  write: (
    id: string,
    apply: (current: StoredGameManifest) => Promise<StoredGameManifest | undefined>,
  ) => Promise<StoredGameManifest | undefined>;
  /**
   * Deletes a manifest and its games under the same lock, once `check` (given the stored manifest and the groups that
   * list it) has not thrown; false for an unknown id.
   */
  remove: (id: string, check: (current: StoredGameManifest, groups: readonly ManifestGroup[]) => void) => Promise<boolean>;
  /** Deletes a language's manifests and their games (when the language is deleted); how many manifests. */
  deleteByLanguage: (langCode: string) => Promise<number>;
  /** Whether the one-time start-up step of this name was recorded as done (T042). */
  stepDone: (name: string) => Promise<boolean>;
  /** Records a one-time start-up step as done; recording it again changes nothing. */
  recordStep: (name: string, at: Date) => Promise<void>;
}

/** Which of these content item ids a game of any manifest pins: the mock's pin check for content items (#121 review). */
export async function pinnedItemIds(repository: GameManifestsRepository, itemIds: readonly string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const asked = new Set(itemIds);
  const entries = await repository.findEntries((await repository.findAll()).map((manifest) => manifest.id));
  return new Set(
    entries.flatMap(({ engineItemId, coreItemId, langItemId }) => [engineItemId, coreItemId, langItemId]).filter((id): id is string => id !== null && asked.has(id)),
  );
}
