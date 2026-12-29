import { usersFixtures } from './users.fixtures';
import { byEmail, isActive, isAsExpected, keepsAdmins, languagesToLock, NO_ADMIN, NO_LANGUAGE, type UserPatch, type UserRecord, type UsersRepository } from './users.repository';

export interface MockUsersOptions {
  /** Whether a language exists (wired in src/shared/data/repositories.ts). Default: every one does. */
  languageExists?: (code: string) => Promise<boolean>;
  /** Serialises work per language with its delete (the mock's stand-in for row locks). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
}

/** In-memory allowlist over a private copy of the seed. */
export function createMockUsersRepository(
  seed: UserRecord[] = usersFixtures(),
  { languageExists = () => Promise.resolve(true), lockLanguage = (_code, run) => run() }: MockUsersOptions = {},
): UsersRepository {
  const rows = new Map(structuredClone(seed).map((row) => [row.email, row]));

  /** Runs a write while holding the languages it gives, one after the other in their order. */
  const withLanguages = <T>(patch: UserPatch, write: () => T): Promise<T | typeof NO_LANGUAGE> => {
    const hold = async ([code, ...rest]: string[]): Promise<T | typeof NO_LANGUAGE> =>
      code === undefined ? write() : lockLanguage(code, async () => ((await languageExists(code)) ? hold(rest) : NO_LANGUAGE));
    return hold(languagesToLock(patch));
  };

  const mayWrite = (by: string | undefined, leaves: string | undefined): boolean =>
    keepsAdmins([...rows.values()].filter((row) => row.role === 'admin' && isActive(row)), by, leaves);

  return {
    findAll: () =>
      Promise.resolve(structuredClone([...rows.values()]).sort(byEmail)),

    findByEmail: (email) => Promise.resolve(structuredClone(rows.get(email.toLowerCase()))),

    findByIds: (ids) => {
      const wanted = new Set(ids);
      return Promise.resolve(structuredClone([...rows.values()].filter((row) => wanted.has(row.id))).sort(byEmail));
    },

    insert: (given, by) => {
      const row = structuredClone(given);
      return withLanguages(row, () => {
        if (!mayWrite(by, undefined)) return NO_ADMIN;
        if (rows.has(row.email) || [...rows.values()].some((other) => other.id === row.id)) return undefined;
        rows.set(row.email, row);
        return structuredClone(row);
      });
    },

    update: (email, given, expected = {}, by) => {
      const patch = structuredClone(given);
      return withLanguages(patch, () => {
        if (!mayWrite(by, (patch.role ?? 'admin') === 'admin' ? undefined : email.toLowerCase())) return NO_ADMIN;
        const row = rows.get(email.toLowerCase());
        if (!row || !isActive(row) || !isAsExpected(row, expected)) return undefined;
        const before = structuredClone(row);
        Object.assign(row, patch);
        return { before, after: structuredClone(row) };
      });
    },

    deactivate: (email, { at, by }) => {
      if (!mayWrite(by, email.toLowerCase())) return Promise.resolve(NO_ADMIN);
      const row = rows.get(email.toLowerCase());
      if (!row || !isActive(row)) return Promise.resolve(undefined);
      Object.assign(row, { deactivatedAt: new Date(at), deactivatedBy: by });
      return Promise.resolve(structuredClone(row));
    },

    reactivate: (email, given, by) => {
      const entry = structuredClone(given);
      return withLanguages(entry, () => {
        if (!mayWrite(by, undefined)) return NO_ADMIN;
        const row = rows.get(email.toLowerCase());
        if (!row || isActive(row)) return undefined;
        Object.assign(row, entry, { deactivatedAt: null, deactivatedBy: null });
        return structuredClone(row);
      });
    },

    removeReviewLanguage: (code) => {
      const covering = [...rows.values()].filter((row) => row.reviewLanguages?.includes(code));
      for (const row of covering) row.reviewLanguages = (row.reviewLanguages ?? []).filter((language) => language !== code);
      return Promise.resolve(covering.filter(isActive).map((row) => row.id).sort());
    },

    reassignAutoAddManifest: (fromId, toId) => {
      for (const row of rows.values()) {
        if (row.autoAddManifest === fromId) row.autoAddManifest = toId;
      }
      return Promise.resolve();
    },
  };
}
