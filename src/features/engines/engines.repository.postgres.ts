import { eq, getTableColumns, sql } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing, single } from '@/shared/db/rows';
import { enginesFixtures, type EnginesSeed } from './engines.fixtures';
import { byEngineThenSlug, bySlug, type EnginesRepository } from './engines.repository';
import { coresTable, coreSlugsTable, enginesTable, engineSlugsTable } from './engines.schema';

const { seq: _coreSeq, ...coreColumns } = getTableColumns(coresTable);

/**
 * Postgres implementation of EnginesRepository; behaves like the mock (engines.repository.feature). Lists are read
 * in insertion order and sorted with the mock's comparators, so ties and locale-aware order match exactly.
 */
export function createPostgresEnginesRepository(db: Database): EnginesRepository {
  return {
    findAll: async () => (await db.select().from(enginesTable)).sort(bySlug),

    findBySlug: async (slug) => (await db.select().from(enginesTable).where(eq(enginesTable.slug, slug)))[0],

    update: async (slug, patch) =>
      Object.keys(patch).length === 0
        ? (await db.select().from(enginesTable).where(eq(enginesTable.slug, slug)))[0]
        : (await db.update(enginesTable).set(patch).where(eq(enginesTable.slug, slug)).returning())[0],

    findCores: async (engineSlug) =>
      (
        await db
          .select(coreColumns)
          .from(coresTable)
          .where(engineSlug === undefined ? undefined : eq(coresTable.engineSlug, engineSlug))
          .orderBy(coresTable.seq)
      ).sort(bySlug),

    upsertEngine: async (row) => {
      const { slug: _slug, ...changes } = row;
      const rows = await db
        .insert(enginesTable)
        .values(row)
        .onConflictDoUpdate({ target: enginesTable.slug, set: changes })
        .returning();
      return single(rows, 'engine');
    },

    upsertCore: async (row) => {
      const rows = await db
        .insert(coresTable)
        .values(row)
        .onConflictDoUpdate({
          target: [coresTable.engineSlug, coresTable.slug],
          // A new `seq` moves the replaced core to the end of its ties, as the mock does.
          set: { title: row.title, createdAt: row.createdAt, seq: sql`default` },
        })
        .returning(coreColumns);
      return single(rows, 'core');
    },

    findEngineSlugReservations: async () => (await db.select().from(engineSlugsTable)).sort(bySlug),

    reserveEngineSlug: async (row) =>
      (await db.insert(engineSlugsTable).values(row).onConflictDoNothing().returning())[0],

    findCoreSlugReservations: async (engineSlug) =>
      (
        await db
          .select()
          .from(coreSlugsTable)
          .where(engineSlug === undefined ? undefined : eq(coreSlugsTable.engineSlug, engineSlug))
      ).sort(byEngineThenSlug),

    reserveCoreSlug: async (row) =>
      (await db.insert(coreSlugsTable).values(row).onConflictDoNothing().returning())[0],
  };
}

/** Loads the engines fixtures; rows that already exist are left as they are, so seeding twice changes nothing. */
export async function seedEngines(db: Database, seed: EnginesSeed = enginesFixtures()): Promise<void> {
  await insertMissing(db, enginesTable, seed.engines);
  await insertMissing(db, coresTable, seed.cores);
  await insertMissing(db, engineSlugsTable, seed.engineSlugs);
  await insertMissing(db, coreSlugsTable, seed.coreSlugs);
}
