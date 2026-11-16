import type { mcpOAuthClientsTable, mcpOAuthCodesTable, mcpOAuthGrantsTable } from './mcp-oauth.schema';

/** A registered client: the table row (constitution II), without the Postgres insertion order. */
export type McpOAuthClientRecord = Omit<typeof mcpOAuthClientsTable.$inferSelect, 'seq'>;
export type McpOAuthCodeRecord = typeof mcpOAuthCodesTable.$inferSelect;
export type McpOAuthGrantRecord = typeof mcpOAuthGrantsTable.$inferSelect;

/** What a refresh replaces in a grant. */
export type McpOAuthGrantRotation = Pick<
  McpOAuthGrantRecord,
  'accessTokenHash' | 'accessExpiresAt' | 'refreshTokenHash' | 'refreshExpiresAt' | 'updatedAt'
>;

/**
 * Data-access port for the Claude connector's OAuth state. Implementations: `mcp-oauth.repository.mock.ts` and
 * `mcp-oauth.repository.postgres.ts`; both pass `__tests__/mcp-oauth.repository.feature`.
 */
export interface McpOAuthRepository {
  insertClient: (row: McpOAuthClientRecord) => Promise<McpOAuthClientRecord>;
  findClient: (id: string) => Promise<McpOAuthClientRecord | undefined>;
  insertCode: (row: McpOAuthCodeRecord) => Promise<void>;
  /** Removes the code and returns it; undefined when there is none (never issued, or already taken). Atomic. */
  takeCode: (codeHash: string) => Promise<McpOAuthCodeRecord | undefined>;
  insertGrant: (row: McpOAuthGrantRecord) => Promise<McpOAuthGrantRecord>;
  findGrantByAccessHash: (accessTokenHash: string) => Promise<McpOAuthGrantRecord | undefined>;
  findGrantByRefreshHash: (refreshTokenHash: string) => Promise<McpOAuthGrantRecord | undefined>;
  /**
   * Atomically replaces the tokens of the grant whose refresh hash is `refreshTokenHash`; undefined when no grant has
   * it (unknown, or already rotated by a concurrent refresh).
   */
  rotateGrant: (refreshTokenHash: string, next: McpOAuthGrantRotation) => Promise<McpOAuthGrantRecord | undefined>;
  deleteGrant: (id: string) => Promise<boolean>;
  /** Records the client's first grant (`firstGrantedAt`); a later call keeps the first time. */
  markGranted: (clientId: string, at: Date) => Promise<void>;
  /**
   * Removes abandoned registrations: clients registered before `createdBefore` that never got a grant and that no code
   * or grant names. Returns how many went.
   */
  pruneClients: (createdBefore: Date) => Promise<number>;
  /** Removes codes past their expiry and grants whose refresh token expired; returns how many rows went. */
  purgeExpired: (now: Date) => Promise<number>;
}
