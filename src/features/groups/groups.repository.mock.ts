import { createKeyedLock, noLock, type KeyedLock } from '@/shared/data/keyed-lock';
import { byLanguage, byListOrder, manifestChanges, manifestGone, type GroupManifestRecord, type GroupRecord, type GroupsRepository, type StoredGroup } from './groups.repository';

interface Row {
  group: GroupRecord;
  /** By language code. */
  manifests: Map<string, GroupManifestRecord>;
  seq: number;
}

export interface MockGroupsOptions {
  /** Whether a manifest a write newly lists still exists. Not wired: every one does. */
  manifestExists?: (manifestId: string) => Promise<boolean>;
  /** The lock per manifest a delete of the manifest takes too, so the two never interleave. Not wired: no lock. */
  lockManifest?: KeyedLock;
}

/** In-memory groups over a private copy of the seed; writes of one group run one after the other (a keyed lock). */
export function createMockGroupsRepository(
  seed: { groups: GroupRecord[]; manifests: GroupManifestRecord[] } = { groups: [], manifests: [] },
  { manifestExists = () => Promise.resolve(true), lockManifest = noLock }: MockGroupsOptions = {},
): GroupsRepository {
  const rows = new Map<string, Row>();
  const lock = createKeyedLock();
  let seq = 0;
  const add = (group: GroupRecord, manifests: readonly GroupManifestRecord[] = []): void => {
    rows.set(group.id, { group: structuredClone(group), manifests: new Map(manifests.map((row) => [row.langCode, structuredClone(row)])), seq: (seq += 1) });
  };
  const stored = (row: Row): StoredGroup => structuredClone({ group: row.group, manifests: [...row.manifests.values()].sort(byLanguage) });

  /** Runs `run` holding the lock of every manifest in `ids`, taken one after the other. */
  const holding = <T>([id, ...rest]: readonly string[], run: () => Promise<T>): Promise<T> =>
    id === undefined ? run() : lockManifest(id, () => holding(rest, run));

  for (const group of seed.groups) {
    add(
      group,
      seed.manifests.filter((row) => row.groupId === group.id),
    );
  }

  return {
    findAll: ({ status, manifestId } = {}) =>
      Promise.resolve(
        [...rows.values()]
          .filter(
            (row) =>
              (status === undefined || row.group.status === status) &&
              (manifestId === undefined || [...row.manifests.values()].some((given) => given.manifestId === manifestId)),
          )
          .sort((a, b) => byListOrder({ ...a.group, seq: a.seq }, { ...b.group, seq: b.seq }))
          .map(stored),
      ),

    findById: (id) => {
      const row = rows.get(id);
      return Promise.resolve(row && stored(row));
    },

    insert: (group) => {
      if ([...rows.values()].some((row) => row.group.code === group.code)) return Promise.resolve('code-taken');
      add(group);
      return Promise.resolve({ group: structuredClone(group), manifests: [] });
    },

    write: (id, apply) =>
      lock(id, async () => {
        const row = rows.get(id);
        if (!row) return undefined;
        const current = stored(row);
        const next = apply(stored(row));
        if (next === undefined) return current;
        const { removed, given } = manifestChanges(current.manifests, next.manifests);
        return holding([...new Set(given.map(({ manifestId }) => manifestId))].sort(), async () => {
          for (const { manifestId } of given) if (!(await manifestExists(manifestId))) throw manifestGone(manifestId);
          row.group = structuredClone({ ...next.group, id, code: row.group.code });
          for (const langCode of removed) row.manifests.delete(langCode);
          for (const manifest of given) row.manifests.set(manifest.langCode, structuredClone({ ...manifest, groupId: id }));
          return stored(row);
        });
      }),

    deleteByLanguage: (langCode) => Promise.resolve([...rows.values()].filter((row) => row.manifests.delete(langCode)).map(({ group }) => group.id).sort()),
  };
}
