import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { STALE_CLAIM_MS, type ClaimResult, type UploadClaimsRepository } from './content-items.claims.repository';
import { uploadClaimsTable } from './content-items.schema';

/**
 * Postgres text cannot hold NUL, which the upload service uses to scope keys (`<uploader>\u0000<key>`). Escaping
 * the backslash first and then NUL keeps the mapping one-to-one, so distinct keys stay distinct.
 */
const storedKey = (key: string): string => key.replaceAll('\\', '\\\\').replaceAll('\u0000', '\\0');

const held = (key: string, owner: string) =>
  and(eq(uploadClaimsTable.key, storedKey(key)), eq(uploadClaimsTable.owner, owner), isNull(uploadClaimsTable.itemId));

/**
 * Postgres implementation of UploadClaimsRepository; behaves like the mock (content-items.claims.repository.feature).
 * Each operation is one statement, so racing requests cannot both win a key.
 */
export function createPostgresUploadClaimsRepository(db: Database): UploadClaimsRepository {
  return {
    claim: async (rawKey, owner, now): Promise<ClaimResult> => {
      const key = storedKey(rawKey);
      // A released claim can vanish between the two statements; then the key is free again and the next try wins.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const claimed = await db
          .insert(uploadClaimsTable)
          .values({ key, owner, claimedAt: now, itemId: null, fingerprint: null })
          .onConflictDoUpdate({
            target: uploadClaimsTable.key,
            set: { owner, claimedAt: now, itemId: null, fingerprint: null },
            // Take over only an abandoned claim: still pending and at least STALE_CLAIM_MS old.
            setWhere: sql`${isNull(uploadClaimsTable.itemId)} and ${lte(
              uploadClaimsTable.claimedAt,
              new Date(now.getTime() - STALE_CLAIM_MS),
            )}`,
          })
          .returning({ key: uploadClaimsTable.key });
        if (claimed.length > 0) return { status: 'claimed' };

        const [existing] = await db.select().from(uploadClaimsTable).where(eq(uploadClaimsTable.key, key));
        if (existing?.itemId != null && existing.fingerprint != null) {
          return { status: 'done', itemId: existing.itemId, fingerprint: existing.fingerprint };
        }
        if (existing) return { status: 'pending' };
      }
      return { status: 'pending' };
    },

    holds: async (key, owner) =>
      (await db.select({ key: uploadClaimsTable.key }).from(uploadClaimsTable).where(held(key, owner))).length > 0,

    complete: async (key, owner, itemId, fingerprint) =>
      (
        await db
          .update(uploadClaimsTable)
          .set({ itemId, fingerprint })
          .where(held(key, owner))
          .returning({ key: uploadClaimsTable.key })
      ).length > 0,

    release: async (key, owner) => {
      await db.delete(uploadClaimsTable).where(held(key, owner));
    },
  };
}
