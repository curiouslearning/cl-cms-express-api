import type { Role } from '@/shared/auth/auth';

/** An allowlisted (active) CMS user. */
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
}
