import { mcpOAuthClientFixtures } from './mcp-oauth.fixtures';
import type { McpOAuthClientRecord, McpOAuthCodeRecord, McpOAuthGrantRecord, McpOAuthRepository } from './mcp-oauth.repository';

/** In-memory OAuth store over private copies; every write is a single synchronous step, so each is atomic. */
export function createMockMcpOAuthRepository(seed: McpOAuthClientRecord[] = mcpOAuthClientFixtures()): McpOAuthRepository {
  const clients = new Map(structuredClone(seed).map((row) => [row.id, row]));
  const codes = new Map<string, McpOAuthCodeRecord>();
  const grants = new Map<string, McpOAuthGrantRecord>();
  const grantWhere = (match: (row: McpOAuthGrantRecord) => boolean) => [...grants.values()].find(match);

  return {
    insertClient: (row) => {
      clients.set(row.id, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },
    findClient: (id) => Promise.resolve(structuredClone(clients.get(id))),

    insertCode: (row) => {
      codes.set(row.codeHash, structuredClone(row));
      return Promise.resolve();
    },
    takeCode: (codeHash) => {
      const row = codes.get(codeHash);
      codes.delete(codeHash);
      return Promise.resolve(row);
    },

    insertGrant: (row) => {
      grants.set(row.id, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },
    findGrantByAccessHash: (hash) => Promise.resolve(structuredClone(grantWhere((row) => row.accessTokenHash === hash))),
    findGrantByRefreshHash: (hash) => Promise.resolve(structuredClone(grantWhere((row) => row.refreshTokenHash === hash))),
    rotateGrant: (refreshTokenHash, next) => {
      const row = grantWhere((grant) => grant.refreshTokenHash === refreshTokenHash);
      if (!row) return Promise.resolve(undefined);
      const rotated = { ...row, ...structuredClone(next) };
      grants.set(row.id, rotated);
      return Promise.resolve(structuredClone(rotated));
    },
    deleteGrant: (id) => Promise.resolve(grants.delete(id)),

    markGranted: (clientId, at) => {
      const row = clients.get(clientId);
      if (row && row.firstGrantedAt === null) row.firstGrantedAt = new Date(at.getTime());
      return Promise.resolve();
    },

    pruneClients: (createdBefore) => {
      const used = new Set([...[...codes.values()].map((row) => row.clientId), ...[...grants.values()].map((row) => row.clientId)]);
      let removed = 0;
      for (const [id, row] of clients) {
        if (row.firstGrantedAt === null && row.createdAt.getTime() < createdBefore.getTime() && !used.has(id) && clients.delete(id)) removed += 1;
      }
      return Promise.resolve(removed);
    },

    purgeExpired: (now) => {
      let removed = 0;
      for (const [hash, row] of codes) if (row.expiresAt.getTime() <= now.getTime() && codes.delete(hash)) removed += 1;
      for (const [id, row] of grants) if (row.refreshExpiresAt.getTime() <= now.getTime() && grants.delete(id)) removed += 1;
      return Promise.resolve(removed);
    },
  };
}
