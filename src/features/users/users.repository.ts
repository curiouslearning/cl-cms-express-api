import type { Role } from '@/shared/auth/auth';
import type { usersTable } from './users.schema';

/** An allowlisted user: the table row (constitution II). */
export type UserRecord = typeof usersTable.$inferSelect;

export type UserPatch = Partial<Pick<UserRecord, 'role' | 'note' | 'autoAddManifest' | 'reviewLanguages'>>;

/** What a removal records (spec 037-user-ids): when, and the removing admin's user id. */
export interface Deactivation {
  at: Date;
  by: string;
}

/** The allowlist entry a re-added user gets; their id and email stay. */
export type Reactivation = Pick<UserRecord, 'role' | 'note' | 'autoAddManifest' | 'reviewLanguages' | 'addedBy' | 'createdAt'>;

/** A write named a review language the CMS does not have (Git Issue #61); nothing was written. */
export const NO_LANGUAGE = 'no-language';

/** The languages a write gives a reviewer, in the one order every write locks them. */
export const languagesToLock = ({ reviewLanguages }: UserPatch): string[] => [...new Set(reviewLanguages ?? [])].sort();

/** Whether the user is on the allowlist (not removed). */
export const isActive = (row: Pick<UserRecord, 'deactivatedAt'>): boolean => row.deactivatedAt === null;

/** List order shared by every implementation (locale-aware, like the mock always sorted). */
export const byEmail = (a: UserRecord, b: UserRecord): number => a.email.localeCompare(b.email);

/**
 * Data-access port for the CMS users. Emails are stored lower-cased; lookups and writes lower-case the email they are
 * given. Reads answer every row, active or deactivated (`isActive`); users are never deleted (spec 037-user-ids).
 * A write that gives review languages holds each language until it is done, so a language is never deleted between the
 * check that it exists and the write; `no-language` when one is gone.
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
  /** Returns undefined when the email or the id is already taken. */
  insert: (row: UserRecord) => Promise<UserRecord | typeof NO_LANGUAGE | undefined>;
  /**
   * An empty patch returns the user unchanged; undefined when the email is unknown or deactivated, or when
   * `expectedRole` is given and is no longer the user's role. The check and the write are one step.
   */
  update: (email: string, patch: UserPatch, expectedRole?: Role) => Promise<UserRecord | typeof NO_LANGUAGE | undefined>;
  /** Deactivates an active user, atomically; undefined when the email is unknown or already deactivated. */
  deactivate: (email: string, deactivation: Deactivation) => Promise<UserRecord | undefined>;
  /**
   * Gives a deactivated user a new allowlist entry and makes them active again, on the same row and id, atomically;
   * undefined when the email is unknown or active.
   */
  reactivate: (email: string, entry: Reactivation) => Promise<UserRecord | typeof NO_LANGUAGE | undefined>;
  /** Takes a language from every reviewer who covers it (Git Issue #61): it was deleted, and its code may be used again. */
  removeReviewLanguage: (code: string) => Promise<void>;
  /** Points every user whose auto-add target is `fromId` at `toId`. */
  reassignAutoAddManifest: (fromId: string, toId: string | null) => Promise<void>;
}
