import type { PreviewRecord, PreviewsRepository } from './previews.repository';

/** In-memory preview tokens; expired ones are dropped when looked up and when a preview is stored. */
export function createMockPreviewsRepository(): PreviewsRepository {
  const rows = new Map<string, PreviewRecord>();

  return {
    insert: (row) => {
      for (const [token, { expiresAt }] of rows) if (expiresAt.getTime() <= row.createdAt.getTime()) rows.delete(token);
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
