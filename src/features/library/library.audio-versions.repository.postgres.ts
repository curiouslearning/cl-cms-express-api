import { count, eq, sql } from 'drizzle-orm';
import { asTransaction, BatchError } from '@/shared/data/unit-of-work';
import type { DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { bySoundThenNewest, type AudioVersionsRepository } from './library.audio-versions.repository';
import { libraryAudioVersionsTable } from './library.schema';

export interface PostgresAudioVersionsOptions {
  /** Locks the language row FOR SHARE in the caller's transaction, false when it is gone (the languages feature's; wired in repositories.ts). */
  lockLanguage?: (tx: DbTx, code: string) => Promise<boolean>;
}

/** Audio versions on Postgres (Git Issue #39): the same results and order as the mock. */
export function createPostgresAudioVersionsRepository(db: Database, { lockLanguage = () => Promise.resolve(true) }: PostgresAudioVersionsOptions = {}): AudioVersionsRepository {
  const t = libraryAudioVersionsTable;
  return {
    record: async (version, unit) => {
      const tx = asTransaction(unit);
      if (!(await lockLanguage(tx, version.languageCode))) throw new BatchError(0, 'no-language');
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
    countByLanguage: (languageCode) => db.select({ n: count() }).from(t).where(eq(t.languageCode, languageCode)).then(([row]) => row?.n ?? 0),
    listFor: async (assetId) => (await db.select().from(t).where(eq(t.assetId, assetId))).sort(bySoundThenNewest),
    listByLanguage: (languageCode) => db.select().from(t).where(eq(t.languageCode, languageCode)),
  };
}
