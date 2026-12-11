import type { mcpTokensTable } from './mcp-tokens.schema';

/** A stored token: the table row (constitution II), without the Postgres insertion order. */
export type McpTokenRecord = Omit<typeof mcpTokensTable.$inferSelect, 'seq'>;

/** Both implementations refuse a second token with a stored hash with a ConflictError of this message (spec 070). */
export const DUPLICATE_HASH = 'Another token already has this hash';

/** List order shared by every implementation: owner (locale-aware), then creation; ties keep insertion order. */
export const byOwnerThenCreation = (a: McpTokenRecord, b: McpTokenRecord): number =>
  a.ownerEmail.localeCompare(b.ownerEmail) || a.createdAt.getTime() - b.createdAt.getTime();

/**
 * Data-access port for personal MCP API tokens. Implementations: `mcp-tokens.repository.mock.ts` and
 * `mcp-tokens.repository.postgres.ts`; both pass `__tests__/mcp-tokens.repository.feature`.
 */
export interface McpTokensRepository {
  /** All tokens, or only `ownerEmail`'s, ordered by owner then creation. */
  findAll: (ownerEmail?: string) => Promise<McpTokenRecord[]>;
  findById: (id: string) => Promise<McpTokenRecord | undefined>;
  /** Stores the token; an existing token with the same id is replaced. */
  insert: (row: McpTokenRecord) => Promise<McpTokenRecord>;
  deleteById: (id: string) => Promise<boolean>;
  /** The token with this hash (one hash names one token: `insert` refuses a second with ConflictError, spec 070). */
  findByHash: (tokenHash: string) => Promise<McpTokenRecord | undefined>;
  /** Removes every token of a user, by their canonical (lower-cased) email; returns how many were removed. */
  deleteByOwner: (ownerEmail: string) => Promise<number>;
}
