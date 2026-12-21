import { eq } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import type { SchemaProposalsRepository } from './apps.proposals.repository';
import { appSchemaProposalsTable as proposals } from './apps.schema';

/** Postgres implementation of SchemaProposalsRepository; behaves like the mock. */
export function createPostgresSchemaProposalsRepository(db: Database): SchemaProposalsRepository {
  return {
    find: async (appId) => {
      const [row] = await db.select().from(proposals).where(eq(proposals.appId, appId));
      return row;
    },

    put: async (row) => {
      const { appId: _appId, ...changes } = row;
      await db.insert(proposals).values(row).onConflictDoUpdate({ target: proposals.appId, set: changes });
    },

    remove: async (appId) => {
      const deleted = await db.delete(proposals).where(eq(proposals.appId, appId)).returning({ appId: proposals.appId });
      return deleted.length > 0;
    },
  };
}
