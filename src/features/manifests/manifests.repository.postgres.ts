import { eq, getTableColumns } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing, single } from '@/shared/db/rows';
import { manifestsFixtures } from './manifests.fixtures';
import { byTypeThenName, type ManifestRecord, type ManifestsRepository } from './manifests.repository';
import { manifestsTable } from './manifests.schema';

const { seq: _seq, ...columns } = getTableColumns(manifestsTable);

/** Postgres implementation of ManifestsRepository; behaves like the mock (manifests.repository.feature). */
export function createPostgresManifestsRepository(db: Database): ManifestsRepository {
  const findById = async (id: string) =>
    (await db.select(columns).from(manifestsTable).where(eq(manifestsTable.id, id)))[0];

  return {
    findAll: async () =>
      (await db.select(columns).from(manifestsTable).orderBy(manifestsTable.seq)).sort(byTypeThenName),

    findById,

    // Like the mock's Map.set: a manifest with the same id is replaced and keeps its place.
    insert: async (row) => {
      const { id: _id, ...changes } = row;
      const rows = await db
        .insert(manifestsTable)
        .values(row)
        .onConflictDoUpdate({ target: manifestsTable.id, set: changes })
        .returning(columns);
      return single(rows, 'manifest');
    },

    update: async (id, patch) =>
      Object.keys(patch).length === 0
        ? findById(id)
        : (await db.update(manifestsTable).set(patch).where(eq(manifestsTable.id, id)).returning(columns))[0],

    deleteById: async (id) =>
      (await db.delete(manifestsTable).where(eq(manifestsTable.id, id)).returning({ id: manifestsTable.id })).length >
      0,
  };
}

/** Loads the manifest fixtures; existing rows are left as they are. */
export async function seedManifests(db: Database, seed: ManifestRecord[] = manifestsFixtures()): Promise<void> {
  await insertMissing(db, manifestsTable, seed);
}
