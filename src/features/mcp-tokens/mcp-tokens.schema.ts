import { bigserial, index, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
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
    /** When the token ends (spec 070): 90 days after creation; null = `created_at` + 90 days (rows the previous image
     *  wrote). */
    expiresAt: instant('expires_at'),
    /** Insertion order: tokens created at the same moment keep the mock's order. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => [
    // Every bearer request looks a token up by its hash, and one hash names one token (spec 070).
    uniqueIndex('mcp_tokens_token_hash_key').on(table.tokenHash),
    index('mcp_tokens_owner_email_idx').on(table.ownerEmail),
  ],
);
