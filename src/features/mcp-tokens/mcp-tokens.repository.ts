import type { TokenPermission } from './mcp-tokens.types';

export interface McpTokenRecord {
  id: string;
  ownerEmail: string;
  name: string;
  permission: TokenPermission;
  /** SHA-256 of the raw token; the raw value is never stored. */
  tokenHash: string;
  last4: string;
  createdAt: Date;
}

/** Data-access port for personal MCP API tokens. */
export interface McpTokensRepository {
  /** All tokens, or only `ownerEmail`'s, ordered by owner then creation. */
  findAll: (ownerEmail?: string) => Promise<McpTokenRecord[]>;
  findById: (id: string) => Promise<McpTokenRecord | undefined>;
  insert: (row: McpTokenRecord) => Promise<McpTokenRecord>;
  deleteById: (id: string) => Promise<boolean>;
  findByHash: (tokenHash: string) => Promise<McpTokenRecord | undefined>;
  /** Removes every token of a user; returns how many were removed. */
  deleteByOwner: (ownerEmail: string) => Promise<number>;
}
