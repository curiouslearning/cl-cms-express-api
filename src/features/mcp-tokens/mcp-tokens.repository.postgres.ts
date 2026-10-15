import { eq, getTableColumns } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing, single } from '@/shared/db/rows';
import { mcpTokensFixtures } from './mcp-tokens.fixtures';
import { byOwnerThenCreation, type McpTokenRecord, type McpTokensRepository } from './mcp-tokens.repository';
import { mcpTokensTable } from './mcp-tokens.schema';

const { seq: _seq, ...columns } = getTableColumns(mcpTokensTable);

/** Postgres implementation of McpTokensRepository; behaves like the mock (mcp-tokens.repository.feature). */
export function createPostgresMcpTokensRepository(db: Database): McpTokensRepository {
  const select = () => db.select(columns).from(mcpTokensTable);

  return {
    findAll: async (ownerEmail) =>
      (
        await select()
          .where(ownerEmail === undefined ? undefined : eq(mcpTokensTable.ownerEmail, ownerEmail))
          .orderBy(mcpTokensTable.seq)
      ).sort(byOwnerThenCreation),

    findById: async (id) => (await select().where(eq(mcpTokensTable.id, id)))[0],

    // Like the mock's Map.set: a token with the same id is replaced and keeps its place.
    insert: async (row) => {
      const { id: _id, ...changes } = row;
      const rows = await db
        .insert(mcpTokensTable)
        .values(row)
        .onConflictDoUpdate({ target: mcpTokensTable.id, set: changes })
        .returning(columns);
      return single(rows, 'MCP token');
    },

    deleteById: async (id) =>
      (await db.delete(mcpTokensTable).where(eq(mcpTokensTable.id, id)).returning({ id: mcpTokensTable.id }))
        .length > 0,

    findByHash: async (tokenHash) =>
      (await select().where(eq(mcpTokensTable.tokenHash, tokenHash)).orderBy(mcpTokensTable.seq).limit(1))[0],

    deleteByOwner: async (ownerEmail) =>
      (
        await db
          .delete(mcpTokensTable)
          .where(eq(mcpTokensTable.ownerEmail, ownerEmail))
          .returning({ id: mcpTokensTable.id })
      ).length,
  };
}

/** Loads the token fixtures; existing rows are left as they are. */
export async function seedMcpTokens(db: Database, seed: McpTokenRecord[] = mcpTokensFixtures()): Promise<void> {
  await insertMissing(db, mcpTokensTable, seed);
}
