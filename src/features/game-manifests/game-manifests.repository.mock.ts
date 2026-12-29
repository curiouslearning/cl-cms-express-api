import { createKeyedLock, type KeyedLock } from '@/shared/data/keyed-lock';
import { gameManifestsFixtures } from './game-manifests.fixtures';
import {
  assertDistinctEntries,
  byListOrder,
  byManifestThenPosition,
  type GameManifestEntryRecord,
  type GameManifestRecord,
  type GameManifestsRepository,
  type ManifestGroup,
  type StoredGameManifest,
} from './game-manifests.repository';
import { GAME_MANIFEST_PURPOSES, GAME_MANIFEST_STATES } from './game-manifests.types';

interface Row {
  manifest: GameManifestRecord;
  seq: number;
}

export interface MockGameManifestsOptions {
  /** The groups that list a manifest (Git Issue #65), wired in repositories.ts. Not wired: none does. */
  groupsListing?: (manifestId: string) => Promise<ManifestGroup[]>;
  /** The lock per manifest, shared with the groups (Git Issue #65). Not wired: the repository's own. */
  lock?: KeyedLock;
}

/**
 * In-memory manifests over a private copy of the seed. Writes and removals of one manifest run one after the other
 * (a keyed lock, the mock's stand-in for `select … for update`).
 */
export function createMockGameManifestsRepository(
  seed: { manifests: GameManifestRecord[]; entries: GameManifestEntryRecord[] } = gameManifestsFixtures(),
  { groupsListing = () => Promise.resolve([]), lock = createKeyedLock() }: MockGameManifestsOptions = {},
): GameManifestsRepository {
  const manifests = new Map<string, Row>();
  const entries = new Map<string, GameManifestEntryRecord[]>();
  const steps = new Map<string, Date>();
  let seq = 0;

  /** The table's purpose and state checks, so the mock refuses what Postgres refuses. */
  const checked = (manifest: GameManifestRecord): GameManifestRecord => {
    if (!(GAME_MANIFEST_PURPOSES as readonly string[]).includes(manifest.purpose)) throw new Error(`Invalid purpose "${manifest.purpose}"`);
    if (!(GAME_MANIFEST_STATES as readonly string[]).includes(manifest.state)) throw new Error(`Invalid state "${manifest.state}"`);
    return structuredClone(manifest);
  };
  const languageTaken = (manifest: GameManifestRecord): boolean =>
    manifest.purpose === 'language' &&
    [...manifests.values()].some((row) => row.manifest.purpose === 'language' && row.manifest.langCode === manifest.langCode && row.manifest.id !== manifest.id);
  const stored = (id: string): StoredGameManifest | undefined => {
    const row = manifests.get(id);
    return row && structuredClone({ manifest: row.manifest, entries: entries.get(id) ?? [] });
  };

  for (const manifest of seed.manifests) manifests.set(manifest.id, { manifest: structuredClone(manifest), seq: (seq += 1) });
  for (const entry of seed.entries) entries.set(entry.manifestId, [...(entries.get(entry.manifestId) ?? []), structuredClone(entry)].sort(byManifestThenPosition));

  return {
    findAll: (filter = {}) =>
      Promise.resolve(
        [...manifests.values()]
          .filter(
            ({ manifest }) =>
              (filter.langCode === undefined || manifest.langCode === filter.langCode) &&
              (filter.purpose === undefined || manifest.purpose === filter.purpose) &&
              (filter.state === undefined || manifest.state === filter.state),
          )
          .sort((a, b) => byListOrder({ ...a.manifest, seq: a.seq }, { ...b.manifest, seq: b.seq }))
          .map(({ manifest }) => structuredClone(manifest)),
      ),

    findById: (id) => Promise.resolve(stored(id)?.manifest),

    findLanguageManifest: (langCode) =>
      Promise.resolve(structuredClone([...manifests.values()].find(({ manifest }) => manifest.purpose === 'language' && manifest.langCode === langCode)?.manifest)),

    findEntries: (manifestIds) =>
      Promise.resolve(manifestIds.flatMap((id) => structuredClone(entries.get(id) ?? [])).sort(byManifestThenPosition)),

    insert: (next) =>
      Promise.resolve().then(() => {
        assertDistinctEntries(next);
        if (manifests.has(next.manifest.id)) return 'id-taken' as const;
        if (languageTaken(next.manifest)) return 'language-taken' as const;
        manifests.set(next.manifest.id, { manifest: checked(next.manifest), seq: (seq += 1) });
        entries.set(next.manifest.id, structuredClone(next.entries));
        return structuredClone(next);
      }),

    write: (id, apply) =>
      lock(id, async () => {
        const current = stored(id);
        if (!current) return undefined;
        const next = await apply(current);
        if (next === undefined) return stored(id);
        assertDistinctEntries({ ...next, manifest: { ...next.manifest, id } });
        const row = manifests.get(id);
        if (!row) return undefined;
        const manifest = checked({ ...next.manifest, id, langCode: row.manifest.langCode });
        if (languageTaken(manifest)) throw new Error(`The language "${manifest.langCode}" already has a language manifest`);
        manifests.set(id, { manifest, seq: row.seq });
        entries.set(id, structuredClone(next.entries).map((entry) => ({ ...entry, manifestId: id })));
        return stored(id);
      }),

    remove: (id, check) =>
      lock(id, async () => {
        const groups = await groupsListing(id);
        const current = stored(id);
        if (!current) return false;
        check(current, groups);
        manifests.delete(id);
        entries.delete(id);
        return true;
      }),

    deleteByLanguage: async (langCode) => {
      let deleted = 0;
      for (const [id, { manifest }] of [...manifests]) {
        if (manifest.langCode !== langCode) continue;
        await lock(id, () => {
          if (manifests.delete(id)) deleted += 1;
          entries.delete(id);
          return Promise.resolve();
        });
      }
      return deleted;
    },

    stepDone: (name) => Promise.resolve(steps.has(name)),

    recordStep: (name, at) => {
      if (!steps.has(name)) steps.set(name, new Date(at));
      return Promise.resolve();
    },
  };
}
