import { usersFixtures } from './users.fixtures';
import { byEmail, type UserRecord, type UsersRepository } from './users.repository';

/** In-memory allowlist over a private copy of the seed. */
export function createMockUsersRepository(seed: UserRecord[] = usersFixtures()): UsersRepository {
  const rows = new Map(structuredClone(seed).map((row) => [row.email, row]));

  return {
    findAll: () =>
      Promise.resolve(structuredClone([...rows.values()]).sort(byEmail)),

    findByEmail: (email) => Promise.resolve(structuredClone(rows.get(email.toLowerCase()))),

    insert: (row) => {
      if (rows.has(row.email) || [...rows.values()].some((other) => other.id === row.id)) return Promise.resolve(undefined);
      rows.set(row.email, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },

    update: (email, patch) => {
      const row = rows.get(email.toLowerCase());
      if (row) Object.assign(row, patch);
      return Promise.resolve(structuredClone(row));
    },

    deleteByEmail: (email) => Promise.resolve(rows.delete(email.toLowerCase())),

    reassignAutoAddManifest: (fromId, toId) => {
      for (const row of rows.values()) {
        if (row.autoAddManifest === fromId) row.autoAddManifest = toId;
      }
      return Promise.resolve();
    },
  };
}
