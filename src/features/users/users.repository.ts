import type { Role } from '@/shared/auth/auth';
import type { usersTable } from './users.schema';

/** An allowlisted user: the table row (constitution II). */
export type UserRecord = typeof usersTable.$inferSelect;

export type UserPatch = Partial<Pick<UserRecord, 'role' | 'note' | 'autoAddManifest' | 'reviewLanguages'>>;

/** A written change: the row it replaced, as the write itself found it (Git Issue #178), and the row it stored. */
export interface UserUpdate {
  before: UserRecord;
  after: UserRecord;
}

/** What a removal records (spec 037-user-ids): when, and the removing admin's user id. */
export interface Deactivation {
  at: Date;
  by: string;
}

/** The allowlist entry a re-added user gets; their id and email stay. */
export type Reactivation = Pick<UserRecord, 'role' | 'note' | 'autoAddManifest' | 'reviewLanguages' | 'addedBy' | 'createdAt'>;

/** A write named a review language the CMS does not have (Git Issue #61); nothing was written. */
export const NO_LANGUAGE = 'no-language';

/**
 * A write by someone who is no longer an active admin, or one that would leave no active admin (Git Issue #61): two
 * admins demoting or removing each other at the same moment. Nothing was written.
 */
export const NO_ADMIN = 'no-admin';

/** Whether a write by `by` may go ahead, given the active admins: `leaves` is the admin it takes away, if any. */
export const keepsAdmins = (admins: readonly Pick<UserRecord, 'id' | 'email'>[], by: string | undefined, leaves: string | undefined): boolean =>
  (by === undefined || admins.some(({ id }) => id === by)) &&
  (leaves === undefined || admins.every(({ email }) => email !== leaves) || admins.length > 1);

/** The languages a write gives a reviewer, in the one order every write locks them. */
export const languagesToLock = ({ reviewLanguages }: UserPatch): string[] => [...new Set(reviewLanguages ?? [])].sort();

/** What the change was decided on: it is written only while this is still true. What is left out may be anything. */
export interface Expected {
  role?: Role | undefined;
  /** Compared as a set; none is the same as an empty list. */
  reviewLanguages?: readonly string[] | undefined;
}

export const sameLanguages = (a: readonly string[], b: readonly string[]): boolean => new Set(a).size === new Set(b).size && a.every((code) => b.includes(code));

/** Whether the user is still as the change expects. */
export const isAsExpected = (row: Pick<UserRecord, 'role' | 'reviewLanguages'>, { role, reviewLanguages }: Expected): boolean =>
  (role === undefined || row.role === role) && (reviewLanguages === undefined || sameLanguages(row.reviewLanguages ?? [], reviewLanguages));

/** Whether the user is on the allowlist (not removed). */
export const isActive = (row: Pick<UserRecord, 'deactivatedAt'>): boolean => row.deactivatedAt === null;

/** List order shared by every implementation (locale-aware, like the mock always sorted). */
export const byEmail = (a: UserRecord, b: UserRecord): number => a.email.localeCompare(b.email);

/**
 * Data-access port for the CMS users. Emails are stored lower-cased; lookups and writes lower-case the email they are
 * given. Reads answer every row, active or deactivated (`isActive`); users are never deleted (spec 037-user-ids).
 * A write that gives review languages holds each language until it is done, so a language is never deleted between the
 * check that it exists and the write; `no-language` when one is gone. Writes run one at a time, so a check of the
 * admins stays true until the write is done (`no-admin` when it may not go ahead, `keepsAdmins`) and no two writes wait
 * on each other; the mock's are single steps, Postgres takes one lock.
 * Implementations: `users.repository.mock.ts` and `users.repository.postgres.ts`; both pass
 * `__tests__/users.repository.feature`.
 */
export interface UsersRepository {
  /** Every user, active or not, by email. */
  findAll: () => Promise<UserRecord[]>;
  /** Active or not. */
  findByEmail: (email: string) => Promise<UserRecord | undefined>;
  /** The users with these ids, active or not, by email; unknown ids are left out. */
  findByIds: (ids: readonly string[]) => Promise<UserRecord[]>;
  /** Returns undefined when the email or the id is already taken. `by` is the id of the admin adding them; none at start-up. */
  insert: (row: UserRecord, by?: string) => Promise<UserRecord | typeof NO_LANGUAGE | typeof NO_ADMIN | undefined>;
  /**
   * An empty patch returns the user unchanged (`before` and `after` alike); undefined when the email is unknown or deactivated, or when
   * the user is no longer as `expected`. `by` is the id of the admin making the change. The checks and the write are one
   * step.
   */
  update: (email: string, patch: UserPatch, expected?: Expected, by?: string) => Promise<UserUpdate | typeof NO_LANGUAGE | typeof NO_ADMIN | undefined>;
  /** Deactivates an active user, atomically; undefined when the email is unknown or already deactivated. */
  deactivate: (email: string, deactivation: Deactivation) => Promise<UserRecord | typeof NO_ADMIN | undefined>;
  /**
   * Gives a deactivated user a new allowlist entry and makes them active again, on the same row and id, atomically;
   * undefined when the email is unknown or active.
   */
  reactivate: (email: string, entry: Reactivation, by?: string) => Promise<UserRecord | typeof NO_LANGUAGE | typeof NO_ADMIN | undefined>;
  /**
   * Takes a language from every reviewer who covers it (Git Issue #61): it was deleted, and its code may be used again.
   * Answers the ids, in order, of the active users it was taken from: a removed one had no access to lose (Git Issue #178).
   */
  removeReviewLanguage: (code: string) => Promise<string[]>;
  /** Points every user whose auto-add target is `fromId` at `toId`. */
  reassignAutoAddManifest: (fromId: string, toId: string | null) => Promise<void>;
}
