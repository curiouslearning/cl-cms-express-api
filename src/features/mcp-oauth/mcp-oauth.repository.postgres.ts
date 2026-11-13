import { and, eq, getTableColumns, isNull, lt, lte, notExists, sql } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing, single } from '@/shared/db/rows';
import { mcpOAuthClientFixtures } from './mcp-oauth.fixtures';
import type { McpOAuthClientRecord, McpOAuthRepository } from './mcp-oauth.repository';
import { mcpOAuthClientsTable, mcpOAuthCodesTable, mcpOAuthGrantsTable } from './mcp-oauth.schema';

const { seq: _seq, ...clientColumns } = getTableColumns(mcpOAuthClientsTable);

/** Postgres implementation of McpOAuthRepository; behaves like the mock (mcp-oauth.repository.feature). */
export function createPostgresMcpOAuthRepository(db: Database): McpOAuthRepository {
  const grants = () => db.select().from(mcpOAuthGrantsTable);

  return {
    insertClient: async (row) => single(await db.insert(mcpOAuthClientsTable).values(row).returning(clientColumns), 'OAuth client'),
    findClient: async (id) => (await db.select(clientColumns).from(mcpOAuthClientsTable).where(eq(mcpOAuthClientsTable.id, id)))[0],

    insertCode: async (row) => {
      await db.insert(mcpOAuthCodesTable).values(row);
    },
    // DELETE ... RETURNING: of two concurrent takes, only one gets the row.
    takeCode: async (codeHash) => (await db.delete(mcpOAuthCodesTable).where(eq(mcpOAuthCodesTable.codeHash, codeHash)).returning())[0],

    insertGrant: async (row) => single(await db.insert(mcpOAuthGrantsTable).values(row).returning(), 'OAuth grant'),
    findGrantByAccessHash: async (hash) => (await grants().where(eq(mcpOAuthGrantsTable.accessTokenHash, hash)))[0],
    findGrantByRefreshHash: async (hash) => (await grants().where(eq(mcpOAuthGrantsTable.refreshTokenHash, hash)))[0],
    // One UPDATE keyed by the old hash: a second, concurrent refresh with the same token finds nothing.
    rotateGrant: async (refreshTokenHash, next) =>
      (await db.update(mcpOAuthGrantsTable).set(next).where(eq(mcpOAuthGrantsTable.refreshTokenHash, refreshTokenHash)).returning())[0],
    deleteGrant: async (id) =>
      (await db.delete(mcpOAuthGrantsTable).where(eq(mcpOAuthGrantsTable.id, id)).returning({ id: mcpOAuthGrantsTable.id })).length > 0,

    markGranted: async (clientId, at) => {
      await db
        .update(mcpOAuthClientsTable)
        .set({ firstGrantedAt: at })
        .where(and(eq(mcpOAuthClientsTable.id, clientId), isNull(mcpOAuthClientsTable.firstGrantedAt)));
    },

    // Only registrations that never got a grant, and that no code or grant names when the statement runs. It is not
    // serialised with a concurrent authorization of the same client: the code is inserted later, so an abandoned
    // registration older than the retention could still be deleted between its authorize page and the member's Connect
    // (the member then connects again). Clients that ever got a grant are never deleted.
    pruneClients: async (createdBefore) =>
      (
        await db
          .delete(mcpOAuthClientsTable)
          .where(
            and(
              lt(mcpOAuthClientsTable.createdAt, createdBefore),
              isNull(mcpOAuthClientsTable.firstGrantedAt),
              notExists(db.select({ one: sql`1` }).from(mcpOAuthCodesTable).where(eq(mcpOAuthCodesTable.clientId, mcpOAuthClientsTable.id))),
              notExists(db.select({ one: sql`1` }).from(mcpOAuthGrantsTable).where(eq(mcpOAuthGrantsTable.clientId, mcpOAuthClientsTable.id))),
            ),
          )
          .returning({ id: mcpOAuthClientsTable.id })
      ).length,

    purgeExpired: async (now) => {
      const codes = await db.delete(mcpOAuthCodesTable).where(lte(mcpOAuthCodesTable.expiresAt, now)).returning({ hash: mcpOAuthCodesTable.codeHash });
      const expired = await db
        .delete(mcpOAuthGrantsTable)
        .where(lte(mcpOAuthGrantsTable.refreshExpiresAt, now))
        .returning({ id: mcpOAuthGrantsTable.id });
      return codes.length + expired.length;
    },
  };
}

/** Loads the client fixtures (none today); existing rows are left as they are. */
export async function seedMcpOAuth(db: Database, seed: McpOAuthClientRecord[] = mcpOAuthClientFixtures()): Promise<void> {
  await insertMissing(db, mcpOAuthClientsTable, seed);
}
