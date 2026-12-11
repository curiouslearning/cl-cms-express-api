import { eq, getTableColumns } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing, isUniqueViolation, single } from '@/shared/db/rows';
import { ConflictError } from '@/shared/http/errors';
import { mcpTokensFixtures } from './mcp-tokens.fixtures';
import { byOwnerThenCreation, DUPLICATE_HASH, type McpTokenRecord, type McpTokensRepository } from './mcp-tokens.repository';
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
      try {
        const rows = await db
          .insert(mcpTokensTable)
          .values(row)
          .onConflictDoUpdate({ target: mcpTokensTable.id, set: changes })
          .returning(columns);
        return single(rows, 'MCP token');
      } catch (error) {
        // The unique hash index (spec 070); the id conflict is handled by the upsert above.
        if (isUniqueViolation(error)) throw new ConflictError(DUPLICATE_HASH);
        throw error;
      }
    },

    deleteById: async (id) =>
      (await db.delete(mcpTokensTable).where(eq(mcpTokensTable.id, id)).returning({ id: mcpTokensTable.id }))
        .length > 0,

    findByHash: async (tokenHash) =>
      (await select().where(eq(mcpTokensTable.tokenHash, tokenHash)))[0],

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
