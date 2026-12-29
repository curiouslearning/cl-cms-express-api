import { compareText } from '@/shared/data/collation';
import { NotFoundError } from '@/shared/http/errors';
import type { groupManifestsTable, groupsTable } from './groups.schema';
import type { GroupStatus } from './groups.types';

/** A stored group: the table row without its insertion order (constitution II). */
export type GroupRecord = Omit<typeof groupsTable.$inferSelect, 'seq'>;

/** A stored "this group gets this manifest for this language": the table row. */
export type GroupManifestRecord = typeof groupManifestsTable.$inferSelect;

/** A group with the manifests it lists, by language code. */
export interface StoredGroup {
  group: GroupRecord;
  manifests: GroupManifestRecord[];
}

export interface GroupFilter {
  status?: GroupStatus | undefined;
  /** Only the groups that list this manifest. */
  manifestId?: string | undefined;
}

/** List order shared by every implementation: open groups first, then name in the root collation, then insertion order. */
export const byListOrder = (
  a: Pick<GroupRecord, 'status' | 'name'> & { seq: number },
  b: Pick<GroupRecord, 'status' | 'name'> & { seq: number },
): number => {
  if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
  const byName = compareText(a.name, b.name);
  return byName === 0 ? a.seq - b.seq : byName;
};

export const byLanguage = (a: GroupManifestRecord, b: GroupManifestRecord): number => compareText(a.langCode, b.langCode);

/**
 * The groups (Git Issue #65). Implementations: `groups.repository.mock.ts` and `groups.repository.postgres.ts`; both
 * pass `__tests__/groups.repository.feature`. There is no delete: a code is never free again.
 */
export interface GroupsRepository {
  /** Every group, or those of one status and/or listing one manifest, in list order. */
  findAll: (filter?: GroupFilter) => Promise<StoredGroup[]>;
  findById: (id: string) => Promise<StoredGroup | undefined>;
  /** Stores a new group with no manifests; `'code-taken'` when a group, open or closed, has the code. */
  insert: (group: GroupRecord) => Promise<StoredGroup | 'code-taken'>;
  /**
   * Read-modify-write under a lock on the group: `apply` gets the stored group and returns its new state, or nothing to
   * leave it as it is. An error thrown by `apply` stores nothing and is rethrown. Answers the stored state after the
   * write; undefined for an unknown id. The id and code are kept whatever `apply` returns. Only the languages whose
   * manifest differs are written, so a language deleted meanwhile never comes back through another language's change.
   * A newly listed manifest that no longer exists is a `NotFoundError`, and nothing is stored.
   */
  write: (id: string, apply: (current: StoredGroup) => StoredGroup | undefined) => Promise<StoredGroup | undefined>;
  /** Takes a language's manifests out of every group (when the language is deleted); the ids of the groups that listed it, sorted. No version changes. */
  deleteByLanguage: (langCode: string) => Promise<string[]>;
}

export const manifestGone = (id: string): NotFoundError => new NotFoundError(`Manifest "${id}" not found`);

/** What a write changes in a group's manifests: the languages no longer listed, and the rows that are new or replace one. */
export function manifestChanges(before: readonly GroupManifestRecord[], after: readonly GroupManifestRecord[]): { removed: string[]; given: GroupManifestRecord[] } {
  return {
    removed: before.filter((row) => !after.some((next) => next.langCode === row.langCode)).map((row) => row.langCode),
    given: after.filter((row) => before.find((current) => current.langCode === row.langCode)?.manifestId !== row.manifestId),
  };
}
