import { bigserial, index, pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { TokenPermission } from './mcp-tokens.types';

/** Personal MCP API tokens; only the SHA-256 of the raw token is stored. */
export const mcpTokensTable = pgTable(
  'mcp_tokens',
  {
    id: text('id').primaryKey(),
    ownerEmail: text('owner_email').notNull(),
    name: text('name').notNull(),
    permission: text('permission').$type<TokenPermission>().notNull(),
    tokenHash: text('token_hash').notNull(),
    last4: text('last4').notNull(),
    createdAt: instant('created_at').notNull(),
    /** Insertion order: ties keep the mock's order, and a hash shared by two tokens finds the first. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => [
    // Every bearer request looks a token up by its hash.
    index('mcp_tokens_token_hash_idx').on(table.tokenHash),
    index('mcp_tokens_owner_email_idx').on(table.ownerEmail),
  ],
);
