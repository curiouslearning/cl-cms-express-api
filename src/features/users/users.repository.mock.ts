import { usersFixtures } from './users.fixtures';
import { byEmail, isActive, type UserRecord, type UsersRepository } from './users.repository';

/** In-memory allowlist over a private copy of the seed. */
export function createMockUsersRepository(seed: UserRecord[] = usersFixtures()): UsersRepository {
  const rows = new Map(structuredClone(seed).map((row) => [row.email, row]));

  return {
    findAll: () =>
      Promise.resolve(structuredClone([...rows.values()]).sort(byEmail)),

    findByEmail: (email) => Promise.resolve(structuredClone(rows.get(email.toLowerCase()))),

    findByIds: (ids) => {
      const wanted = new Set(ids);
      return Promise.resolve(structuredClone([...rows.values()].filter((row) => wanted.has(row.id))).sort(byEmail));
    },

    insert: (row) => {
      if (rows.has(row.email) || [...rows.values()].some((other) => other.id === row.id)) return Promise.resolve(undefined);
      rows.set(row.email, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },

    update: (email, patch, expectedRole) => {
      const row = rows.get(email.toLowerCase());
      if (!row || !isActive(row) || (expectedRole !== undefined && row.role !== expectedRole)) return Promise.resolve(undefined);
      Object.assign(row, structuredClone(patch));
      return Promise.resolve(structuredClone(row));
    },

    deactivate: (email, { at, by }) => {
      const row = rows.get(email.toLowerCase());
      if (!row || !isActive(row)) return Promise.resolve(undefined);
      Object.assign(row, { deactivatedAt: new Date(at), deactivatedBy: by });
      return Promise.resolve(structuredClone(row));
    },

    reactivate: (email, entry) => {
      const row = rows.get(email.toLowerCase());
      if (!row || isActive(row)) return Promise.resolve(undefined);
      Object.assign(row, structuredClone(entry), { deactivatedAt: null, deactivatedBy: null });
      return Promise.resolve(structuredClone(row));
    },

    removeReviewLanguage: (code) => {
      for (const row of rows.values()) {
        if (row.reviewLanguages) row.reviewLanguages = row.reviewLanguages.filter((language) => language !== code);
      }
      return Promise.resolve();
    },

    reassignAutoAddManifest: (fromId, toId) => {
      for (const row of rows.values()) {
        if (row.autoAddManifest === fromId) row.autoAddManifest = toId;
      }
      return Promise.resolve();
    },
  };
}
