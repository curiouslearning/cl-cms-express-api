import { eq, sql } from 'drizzle-orm';
import { asTransaction } from '@/shared/data/unit-of-work';
import type { Database } from '@/shared/db/client';
import { bySoundThenNewest, type AudioVersionsRepository } from './library.audio-versions.repository';
import { libraryAudioVersionsTable } from './library.schema';

/** Audio versions on Postgres (Git Issue #39): the same results and order as the mock. */
export function createPostgresAudioVersionsRepository(db: Database): AudioVersionsRepository {
  const t = libraryAudioVersionsTable;
  return {
    record: async (version, unit) => {
      const tx = asTransaction(unit);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`library-audio-version:${version.slot}`}))`);
      const slot = await tx.select().from(t).where(eq(t.slot, version.slot));
      const known = slot.find((row) => row.fingerprint === version.fingerprint);
      if (known) return known;
      const [row] = await tx
        .insert(t)
        .values({ ...version, version: Math.max(0, ...slot.map((earlier) => earlier.version)) + 1 })
        .returning();
      if (!row) throw new Error('The audio version was not stored');
      return row;
    },
    find: async (id) => (await db.select().from(t).where(eq(t.id, id)))[0],
    listFor: async (assetId) => (await db.select().from(t).where(eq(t.assetId, assetId))).sort(bySoundThenNewest),
  };
}
