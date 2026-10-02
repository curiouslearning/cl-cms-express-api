import type { Role } from '@/shared/auth/auth';

/** An allowlisted CMS user. */
export interface User {
  email: string;
  role: Role;
  note: string | null;
  addedBy: string | null;
  /** Manifest that receives this user's language uploads automatically; null = the default. */
  autoAddManifest: string | null;
  createdAt: string;
}

export interface Me {
  email: string;
  role: Role;
  permissions: { canUpload: boolean; canEdit: boolean; canManageUsers: boolean };
}
