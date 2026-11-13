import { bigserial, index, json, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

/** OAuth clients registered dynamically (RFC 7591) by MCP clients such as Claude; all are public clients. */
export const mcpOAuthClientsTable = pgTable('mcp_oauth_clients', {
  id: text('id').primaryKey(),
  clientName: text('client_name'),
  redirectUris: json('redirect_uris').$type<string[]>().notNull(),
  createdAt: instant('created_at').notNull(),
  /** When a code of this client was first exchanged for tokens; null for a registration never used. Never pruned once set. */
  firstGrantedAt: instant('first_granted_at'),
  /** Insertion order (internal). */
  seq: bigserial('seq', { mode: 'number' }).notNull(),
});

/** Authorization codes: single use, short-lived; only the SHA-256 of the raw code is stored. */
export const mcpOAuthCodesTable = pgTable(
  'mcp_oauth_codes',
  {
    codeHash: text('code_hash').primaryKey(),
    clientId: text('client_id').notNull(),
    /** The MCP token the member pasted on the authorize page. */
    mcpTokenId: text('mcp_token_id').notNull(),
    redirectUri: text('redirect_uri').notNull(),
    codeChallenge: text('code_challenge').notNull(),
    resource: text('resource').notNull(),
    scope: text('scope').notNull(),
    expiresAt: instant('expires_at').notNull(),
    createdAt: instant('created_at').notNull(),
  },
  (table) => [
    index('mcp_oauth_codes_expires_at_idx').on(table.expiresAt),
    // Pruning clients asks whether any code names the client.
    index('mcp_oauth_codes_client_id_idx').on(table.clientId),
  ],
);

/** Access/refresh token pairs bound to an MCP token; only SHA-256 hashes of the raw tokens are stored. */
export const mcpOAuthGrantsTable = pgTable(
  'mcp_oauth_grants',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id').notNull(),
    mcpTokenId: text('mcp_token_id').notNull(),
    accessTokenHash: text('access_token_hash').notNull(),
    accessExpiresAt: instant('access_expires_at').notNull(),
    refreshTokenHash: text('refresh_token_hash').notNull(),
    refreshExpiresAt: instant('refresh_expires_at').notNull(),
    resource: text('resource').notNull(),
    scope: text('scope').notNull(),
    createdAt: instant('created_at').notNull(),
    /** The last rotation (the creation time until the first refresh). */
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    // Every MCP request with an OAuth access token looks its grant up by hash; every refresh by the refresh hash.
    uniqueIndex('mcp_oauth_grants_access_token_hash_idx').on(table.accessTokenHash),
    uniqueIndex('mcp_oauth_grants_refresh_token_hash_idx').on(table.refreshTokenHash),
    index('mcp_oauth_grants_mcp_token_id_idx').on(table.mcpTokenId),
    index('mcp_oauth_grants_client_id_idx').on(table.clientId),
    index('mcp_oauth_grants_refresh_expires_at_idx').on(table.refreshExpiresAt),
  ],
);
