import type { Role } from '@/shared/auth/auth';

/** Whether a user is on the allowlist (`active`) or was removed (`deactivated`, spec 037-user-ids). */
export type UserStatus = 'active' | 'deactivated';

/** A CMS user, active or deactivated (issue #117). A deactivated user keeps the fields of their last entry. */
export interface User {
  /** Stable id (spec 037-user-ids); a removed and re-added user keeps it. */
  id: string;
  email: string;
  role: Role;
  note: string | null;
  addedBy: string | null;
  /** Manifest that receives this user's language uploads automatically; null = the default. */
  autoAddManifest: string | null;
  createdAt: string;
  status: UserStatus;
  /** When the user was removed; null while active. */
  deactivatedAt: string | null;
}
