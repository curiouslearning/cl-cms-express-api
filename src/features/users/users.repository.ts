import type { Role } from '@/shared/auth/auth';

export interface UserRecord {
  email: string;
  role: Role;
  note: string | null;
  addedBy: string | null;
  autoAddManifest: string | null;
  createdAt: Date;
}

export type UserPatch = Partial<Pick<UserRecord, 'role' | 'note' | 'autoAddManifest'>>;

/** Data-access port for the CMS allowlist. Emails are stored lower-cased. */
export interface UsersRepository {
  findAll: () => Promise<UserRecord[]>;
  findByEmail: (email: string) => Promise<UserRecord | undefined>;
  /** Returns undefined when the email is already allowlisted. */
  insert: (row: UserRecord) => Promise<UserRecord | undefined>;
  update: (email: string, patch: UserPatch) => Promise<UserRecord | undefined>;
  deleteByEmail: (email: string) => Promise<boolean>;
  /** Points every user whose auto-add target is `fromId` at `toId`. */
  reassignAutoAddManifest: (fromId: string, toId: string | null) => Promise<void>;
}
