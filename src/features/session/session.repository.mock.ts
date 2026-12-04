import type { SessionRecord, SessionsRepository } from './session.repository';

/** In-memory sessions: they last until sign-out or a restart. */
export function createMockSessionsRepository(): SessionsRepository {
  const rows = new Map<string, SessionRecord>();

  return {
    insert: (row) => {
      rows.set(row.id, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },
    findById: (id) => Promise.resolve(structuredClone(rows.get(id))),
    deleteById: (id) => Promise.resolve(rows.delete(id)),
    deleteByEmail: (email) => {
      const wanted = email.toLowerCase();
      for (const [id, row] of rows) if (row.email.toLowerCase() === wanted) rows.delete(id);
      return Promise.resolve();
    },
  };
}
