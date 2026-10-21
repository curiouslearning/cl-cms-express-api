import type { Role } from '@/shared/auth/auth';

export const AUTH_PROVIDERS = ['mock', 'firebase'] as const;
/** Which sign-in the server offers; the SPA shows a role picker for `mock`. */
export type AuthProviderName = (typeof AUTH_PROVIDERS)[number];

export interface SessionUser {
  email: string;
  /** Not known for mock users. */
  name: string | null;
  picture: string | null;
  role: Role;
  permissions: { canUpload: boolean; canEdit: boolean; canManageUsers: boolean };
}

/** Answer to "who am I". */
export interface Session {
  authenticated: boolean;
  provider: AuthProviderName;
  user: SessionUser | null;
}
