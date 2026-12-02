import type { usersTable } from './users.schema';

/** An allowlisted user: the table row (constitution II). */
export type UserRecord = typeof usersTable.$inferSelect;

export type UserPatch = Partial<Pick<UserRecord, 'role' | 'note' | 'autoAddManifest'>>;

/** List order shared by every implementation (locale-aware, like the mock always sorted). */
export const byEmail = (a: UserRecord, b: UserRecord): number => a.email.localeCompare(b.email);

/**
 * Data-access port for the CMS allowlist. Emails are stored lower-cased; lookups, updates and deletes lower-case
 * the email they are given. Implementations: `users.repository.mock.ts` and `users.repository.postgres.ts`; both pass
 * `__tests__/users.repository.feature`.
 */
export interface UsersRepository {
  /** By email. */
  findAll: () => Promise<UserRecord[]>;
  findByEmail: (email: string) => Promise<UserRecord | undefined>;
  /** Returns undefined when the email or the id is already taken. */
  insert: (row: UserRecord) => Promise<UserRecord | undefined>;
  /** An empty patch returns the user unchanged; undefined when the email is unknown. */
  update: (email: string, patch: UserPatch) => Promise<UserRecord | undefined>;
  deleteByEmail: (email: string) => Promise<boolean>;
  /** Points every user whose auto-add target is `fromId` at `toId`. */
  reassignAutoAddManifest: (fromId: string, toId: string | null) => Promise<void>;
}
