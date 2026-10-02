import type { PreviewRecord, PreviewsRepository } from './previews.repository';

/** In-memory preview tokens; expired ones are dropped when looked up. */
export function createMockPreviewsRepository(): PreviewsRepository {
  const rows = new Map<string, PreviewRecord>();

  return {
    insert: (row) => {
      rows.set(row.token, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },
    findByToken: (token, now) => {
      const row = rows.get(token);
      if (row && row.expiresAt.getTime() <= now.getTime()) rows.delete(token);
      return Promise.resolve(row && row.expiresAt.getTime() > now.getTime() ? structuredClone(row) : undefined);
    },
  };
}
