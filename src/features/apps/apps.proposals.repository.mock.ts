import type { SchemaProposalRecord, SchemaProposalsRepository } from './apps.proposals.repository';

/** In-memory schema proposals over a private copy of the seed (none by default). */
export function createMockSchemaProposalsRepository(seed: SchemaProposalRecord[] = []): SchemaProposalsRepository {
  const rows = new Map<string, SchemaProposalRecord>(seed.map((row) => [row.appId, structuredClone(row)]));

  return {
    find: (appId) => {
      const row = rows.get(appId);
      return Promise.resolve(row === undefined ? undefined : structuredClone(row));
    },

    put: (row) => {
      rows.set(row.appId, structuredClone(row));
      return Promise.resolve();
    },

    remove: (appId, contentItemId) => {
      const row = rows.get(appId);
      if (row === undefined || (contentItemId !== undefined && row.contentItemId !== contentItemId)) return Promise.resolve(false);
      return Promise.resolve(rows.delete(appId));
    },
  };
}
