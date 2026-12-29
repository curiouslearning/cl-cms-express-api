import { and, eq, inArray } from 'drizzle-orm';
import type { ManifestGroup } from '@/features/game-manifests';
import type { DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { uniqueViolationConstraint } from '@/shared/db/rows';
import { byLanguage, byListOrder, manifestChanges, manifestGone, type GroupManifestRecord, type GroupRecord, type GroupsRepository, type StoredGroup } from './groups.repository';
import { groupManifestsTable, groupsTable } from './groups.schema';

const CODE_KEY = 'groups_code_unique';

type Queries = Pick<Database, 'select'>;

const withoutSeq = ({ seq: _seq, ...group }: typeof groupsTable.$inferSelect): GroupRecord => group;

const manifestsOf = async (db: Queries, groupIds: readonly string[]): Promise<GroupManifestRecord[]> =>
  groupIds.length === 0 ? [] : (await db.select().from(groupManifestsTable).where(inArray(groupManifestsTable.groupId, [...groupIds]))).sort(byLanguage);

/** The groups, open and closed, that list a manifest, in list order, inside the caller's transaction (the manifest's delete). */
export async function groupsListingIn(tx: DbTx, manifestId: string): Promise<ManifestGroup[]> {
  const rows = await tx
    .select({ group: groupsTable })
    .from(groupsTable)
    .innerJoin(groupManifestsTable, eq(groupManifestsTable.groupId, groupsTable.id))
    .where(eq(groupManifestsTable.manifestId, manifestId));
  return rows
    .map(({ group }) => group)
    .sort(byListOrder)
    .map(({ id, code, name }) => ({ id, code, name }));
}

/** Takes a language's manifests out of every group inside the caller's transaction (the language's delete); the ids of the groups that listed it, sorted. */
export async function deleteGroupManifestsOfLanguage(tx: Pick<Database, 'delete'>, langCode: string): Promise<string[]> {
  const gone = await tx.delete(groupManifestsTable).where(eq(groupManifestsTable.langCode, langCode)).returning({ groupId: groupManifestsTable.groupId });
  return gone.map(({ groupId }) => groupId).sort();
}

export interface PostgresGroupsOptions {
  /**
   * Locks a manifest a write newly lists, inside its transaction, and says whether it exists (the manifests'
   * `lockGameManifestIn`, wired in repositories.ts). Not wired: nothing is locked or checked.
   */
  lockManifest?: (tx: DbTx, manifestId: string) => Promise<boolean>;
}

/** Postgres implementation of GroupsRepository; behaves like the mock (groups.repository.feature). */
export function createPostgresGroupsRepository(db: Database, { lockManifest = () => Promise.resolve(true) }: PostgresGroupsOptions = {}): GroupsRepository {
  /** The group locked FOR UPDATE inside `tx`, with its manifests. */
  const locked = async (tx: DbTx, id: string): Promise<StoredGroup | undefined> => {
    const [row] = await tx.select().from(groupsTable).where(eq(groupsTable.id, id)).for('update');
    return row && { group: withoutSeq(row), manifests: await manifestsOf(tx, [id]) };
  };

  return {
    findAll: async ({ status, manifestId } = {}) => {
      const rows = await db
        .select()
        .from(groupsTable)
        .where(
          and(
            status === undefined ? undefined : eq(groupsTable.status, status),
            manifestId === undefined
              ? undefined
              : inArray(groupsTable.id, db.select({ id: groupManifestsTable.groupId }).from(groupManifestsTable).where(eq(groupManifestsTable.manifestId, manifestId))),
          ),
        );
      const manifests = await manifestsOf(
        db,
        rows.map(({ id }) => id),
      );
      return rows.sort(byListOrder).map((row) => ({ group: withoutSeq(row), manifests: manifests.filter(({ groupId }) => groupId === row.id) }));
    },

    findById: async (id) => {
      const [row] = await db.select().from(groupsTable).where(eq(groupsTable.id, id));
      return row && { group: withoutSeq(row), manifests: await manifestsOf(db, [id]) };
    },

    insert: async (group) => {
      try {
        await db.insert(groupsTable).values(group);
      } catch (error: unknown) {
        if (uniqueViolationConstraint(error) === CODE_KEY) return 'code-taken';
        throw error;
      }
      return { group: { ...group }, manifests: [] };
    },

    write: (id, apply) =>
      db.transaction(async (tx) => {
        const current = await locked(tx, id);
        if (!current) return undefined;
        const next = apply(structuredClone(current));
        if (next === undefined) return current;
        const { removed, given } = manifestChanges(current.manifests, next.manifests);
        // The manifests first, then the group's rows: the order a language's delete takes them in.
        for (const { manifestId } of given) if (!(await lockManifest(tx, manifestId))) throw manifestGone(manifestId);
        const { id: _id, code: _code, ...fields } = next.group;
        await tx.update(groupsTable).set(fields).where(eq(groupsTable.id, id));
        if (removed.length > 0) {
          await tx.delete(groupManifestsTable).where(and(eq(groupManifestsTable.groupId, id), inArray(groupManifestsTable.langCode, removed)));
        }
        for (const { langCode, manifestId, givenAt, givenBy } of given) {
          await tx
            .insert(groupManifestsTable)
            .values({ groupId: id, langCode, manifestId, givenAt, givenBy })
            .onConflictDoUpdate({ target: [groupManifestsTable.groupId, groupManifestsTable.langCode], set: { manifestId, givenAt, givenBy } });
        }
        return locked(tx, id);
      }),

    deleteByLanguage: (langCode) => deleteGroupManifestsOfLanguage(db, langCode),
  };
}
