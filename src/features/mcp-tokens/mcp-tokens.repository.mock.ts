import { mcpTokensFixtures } from './mcp-tokens.fixtures';
import type { McpTokenRecord, McpTokensRepository } from './mcp-tokens.repository';

/** In-memory token store over a private copy of the seed. */
export function createMockMcpTokensRepository(
  seed: McpTokenRecord[] = mcpTokensFixtures(),
): McpTokensRepository {
  const rows = new Map(structuredClone(seed).map((row) => [row.id, row]));

  return {
    findAll: (ownerEmail) =>
      Promise.resolve(
        structuredClone([...rows.values()].filter((r) => ownerEmail === undefined || r.ownerEmail === ownerEmail)).sort(
          (a, b) => a.ownerEmail.localeCompare(b.ownerEmail) || a.createdAt.getTime() - b.createdAt.getTime(),
        ),
      ),

    findById: (id) => Promise.resolve(structuredClone(rows.get(id))),

    insert: (row) => {
      rows.set(row.id, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },

    deleteById: (id) => Promise.resolve(rows.delete(id)),

    findByHash: (tokenHash) =>
      Promise.resolve(structuredClone([...rows.values()].find((row) => row.tokenHash === tokenHash))),

    deleteByOwner: (ownerEmail) => {
      let removed = 0;
      for (const [id, row] of rows) {
        if (row.ownerEmail === ownerEmail && rows.delete(id)) removed += 1;
      }
      return Promise.resolve(removed);
    },
  };
}
