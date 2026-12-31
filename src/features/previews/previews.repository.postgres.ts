import { and, eq, gt, lte } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { single } from '@/shared/db/rows';
import type { PreviewsRepository } from './previews.repository';
import { previewsTable } from './previews.schema';

/** Postgres implementation of PreviewsRepository; behaves like the mock (previews.repository.feature). */
export function createPostgresPreviewsRepository(db: Database): PreviewsRepository {
  return {
    insert: async (row) => {
      const { token: _token, ...changes } = row;
      await db.delete(previewsTable).where(lte(previewsTable.expiresAt, row.createdAt));
      const rows = await db
        .insert(previewsTable)
        .values(row)
        .onConflictDoUpdate({ target: previewsTable.token, set: changes })
        .returning();
      return single(rows, 'preview');
    },

    findByToken: async (token, now) => {
      // Like the mock: looking up an expired preview removes it.
      await db.delete(previewsTable).where(and(eq(previewsTable.token, token), lte(previewsTable.expiresAt, now)));
      return (
        await db
          .select()
          .from(previewsTable)
          .where(and(eq(previewsTable.token, token), gt(previewsTable.expiresAt, now)))
      )[0];
    },
  };
}
