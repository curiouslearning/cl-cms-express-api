import { and, eq, inArray, or } from 'drizzle-orm';
import type { DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { uniqueViolationConstraint } from '@/shared/db/rows';
import { UnprocessableEntityError } from '@/shared/http/errors';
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
import { gameManifestEntriesTable, gameManifestStepsTable, gameManifestsTable } from './game-manifests.schema';

/** The unique keys an insert can hit (drizzle/0036_game-manifests.sql). */
const MANIFEST_ID_KEY = 'game_manifests_pkey';
const ONE_LANGUAGE_MANIFEST = 'game_manifests_one_language_manifest';

type Queries = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;

const withoutSeq = ({ seq: _seq, ...manifest }: typeof gameManifestsTable.$inferSelect): GameManifestRecord => manifest;

const entriesOf = async (db: Pick<Database, 'select'>, manifestIds: readonly string[]): Promise<GameManifestEntryRecord[]> =>
  manifestIds.length === 0
    ? []
    : (await db.select().from(gameManifestEntriesTable).where(inArray(gameManifestEntriesTable.manifestId, [...manifestIds]))).sort(
        byManifestThenPosition,
      );

const insertEntries = async (tx: Queries, entries: readonly GameManifestEntryRecord[]): Promise<void> => {
  if (entries.length > 0) await tx.insert(gameManifestEntriesTable).values([...entries]);
};

/** Which of these content item ids a game of any manifest pins, inside the caller's transaction (#121 review). */
export async function pinnedItemIdsIn(tx: DbTx | Queries, itemIds: readonly string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const wanted = [...itemIds];
  const rows = await tx
    .select({ engine: gameManifestEntriesTable.engineItemId, core: gameManifestEntriesTable.coreItemId, lang: gameManifestEntriesTable.langItemId })
    .from(gameManifestEntriesTable)
    .where(
      or(
        inArray(gameManifestEntriesTable.engineItemId, wanted),
        inArray(gameManifestEntriesTable.coreItemId, wanted),
        inArray(gameManifestEntriesTable.langItemId, wanted),
      ),
    );
  const asked = new Set(wanted);
  return new Set(rows.flatMap(({ engine, core, lang }) => [engine, core, lang]).filter((id): id is string => id !== null && asked.has(id)));
}

/** Deletes a language's manifests and their games inside the caller's transaction (the language delete). */
export async function deleteGameManifestsOfLanguage(tx: DbTx | Queries, langCode: string): Promise<number> {
  const deleted = await tx
    .delete(gameManifestsTable)
    .where(eq(gameManifestsTable.langCode, langCode))
    .returning({ id: gameManifestsTable.id });
  if (deleted.length > 0) {
    await tx.delete(gameManifestEntriesTable).where(
      inArray(
        gameManifestEntriesTable.manifestId,
        deleted.map(({ id }) => id),
      ),
    );
  }
  return deleted.length;
}

/**
 * Locks a manifest FOR KEY SHARE inside the caller's transaction and says whether it exists: a group that lists it and
 * its delete wait for each other (Git Issue #65).
 */
export async function lockGameManifestIn(tx: DbTx, id: string): Promise<boolean> {
  const rows = await tx.select({ id: gameManifestsTable.id }).from(gameManifestsTable).where(eq(gameManifestsTable.id, id)).for('key share');
  return rows.length > 0;
}

export interface PostgresGameManifestsOptions {
  /**
   * Locks the content items a write newly pins inside its transaction and answers those that exist (#121 review;
   * content items' `lockContentItemsIn`, wired in repositories.ts). Not wired: nothing is locked or checked.
   */
  lockPins?: (tx: DbTx, itemIds: readonly string[]) => Promise<ReadonlySet<string>>;
  /**
   * The groups that list a manifest, read inside its delete's transaction once its row is locked (Git Issue #65; the
   * groups' `groupsListingIn`, wired in repositories.ts). Not wired: none does.
   */
  groupsListing?: (tx: DbTx, manifestId: string) => Promise<ManifestGroup[]>;
}

const pinsOf = (entries: readonly GameManifestEntryRecord[]): string[] =>
  entries.flatMap(({ engineItemId, coreItemId, langItemId }) => [engineItemId, coreItemId, langItemId]).filter((id): id is string => id !== null && id !== '');

/** Postgres implementation of GameManifestsRepository; behaves like the mock (game-manifests.repository.feature). */
export function createPostgresGameManifestsRepository(
  db: Database,
  { lockPins, groupsListing = () => Promise.resolve([]) }: PostgresGameManifestsOptions = {},
): GameManifestsRepository {
  /**
   * Locks the versions `entries` pin that `before` did not (#121 review), so a version's delete cannot come between
   * this write and its commit; a version already gone is UNKNOWN_VERSION, as a pin to an unknown version is, and the
   * transaction stores nothing. A pin the manifest already held is not checked again (it may show
   * `pinned-version-missing`).
   */
  const lockNewPins = async (tx: DbTx, entries: readonly GameManifestEntryRecord[], before: readonly GameManifestEntryRecord[] = []): Promise<void> => {
    if (lockPins === undefined) return;
    const held = new Set(pinsOf(before));
    const wanted = [...new Set(pinsOf(entries))].filter((id) => !held.has(id));
    if (wanted.length === 0) return;
    const present = await lockPins(tx, wanted);
    const missing = wanted.find((id) => !present.has(id));
    if (missing !== undefined) throw new UnprocessableEntityError('UNKNOWN_VERSION', `There is no version "${missing}"`);
  };

  /** The manifest locked FOR UPDATE inside `tx`, with its games. */
  const locked = async (tx: DbTx, id: string): Promise<StoredGameManifest | undefined> => {
    const [row] = await tx.select().from(gameManifestsTable).where(eq(gameManifestsTable.id, id)).for('update');
    return row && { manifest: withoutSeq(row), entries: await entriesOf(tx, [id]) };
  };

  return {
    findAll: async (filter = {}) => {
      const conditions = [
        ...(filter.langCode === undefined ? [] : [eq(gameManifestsTable.langCode, filter.langCode)]),
        ...(filter.purpose === undefined ? [] : [eq(gameManifestsTable.purpose, filter.purpose)]),
        ...(filter.state === undefined ? [] : [eq(gameManifestsTable.state, filter.state)]),
      ];
      const rows = await db.select().from(gameManifestsTable).where(and(...conditions));
      return rows.sort(byListOrder).map(withoutSeq);
    },

    findById: async (id) => {
      const [row] = await db.select().from(gameManifestsTable).where(eq(gameManifestsTable.id, id));
      return row && withoutSeq(row);
    },

    findLanguageManifest: async (langCode) => {
      const [row] = await db
        .select()
        .from(gameManifestsTable)
        .where(and(eq(gameManifestsTable.langCode, langCode), eq(gameManifestsTable.purpose, 'language')));
      return row && withoutSeq(row);
    },

    findEntries: (manifestIds) => entriesOf(db, manifestIds),

    insert: async (next) => {
      assertDistinctEntries(next);
      const [taken] = await db.select({ id: gameManifestsTable.id }).from(gameManifestsTable).where(eq(gameManifestsTable.id, next.manifest.id));
      if (taken) return 'id-taken';
      try {
        await db.transaction(async (tx) => {
          await lockNewPins(tx, next.entries);
          await tx.insert(gameManifestsTable).values(next.manifest);
          await insertEntries(tx, next.entries);
        });
      } catch (error: unknown) {
        // The id taken in between, or the language's one language manifest; any other violation is not hidden.
        const constraint = uniqueViolationConstraint(error);
        if (constraint === MANIFEST_ID_KEY) return 'id-taken';
        if (constraint === ONE_LANGUAGE_MANIFEST) return 'language-taken';
        throw error;
      }
      return { manifest: { ...next.manifest }, entries: next.entries.map((entry) => ({ ...entry })) };
    },

    write: (id, apply) =>
      db.transaction(async (tx) => {
        const current = await locked(tx, id);
        if (!current) return undefined;
        const next = await apply(current);
        if (next === undefined) return current;
        assertDistinctEntries({ ...next, manifest: { ...next.manifest, id } });
        await lockNewPins(tx, next.entries, current.entries);
        const { id: _id, langCode: _langCode, ...fields } = next.manifest;
        await tx.update(gameManifestsTable).set(fields).where(eq(gameManifestsTable.id, id));
        await tx.delete(gameManifestEntriesTable).where(eq(gameManifestEntriesTable.manifestId, id));
        await insertEntries(
          tx,
          next.entries.map((entry) => ({ ...entry, manifestId: id })),
        );
        return locked(tx, id);
      }),

    remove: (id, check) =>
      db.transaction(async (tx) => {
        const current = await locked(tx, id);
        if (!current) return false;
        check(current, await groupsListing(tx, id));
        await tx.delete(gameManifestEntriesTable).where(eq(gameManifestEntriesTable.manifestId, id));
        await tx.delete(gameManifestsTable).where(eq(gameManifestsTable.id, id));
        return true;
      }),

    deleteByLanguage: (langCode) => db.transaction((tx) => deleteGameManifestsOfLanguage(tx, langCode)),

    stepDone: async (name) => {
      const [row] = await db.select({ name: gameManifestStepsTable.name }).from(gameManifestStepsTable).where(eq(gameManifestStepsTable.name, name));
      return row !== undefined;
    },

    recordStep: async (name, at) => {
      await db.insert(gameManifestStepsTable).values({ name, doneAt: at }).onConflictDoNothing();
    },
  };
}
