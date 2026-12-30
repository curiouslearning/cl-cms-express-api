import type { Role } from '@/shared/auth/auth';

export const AUTH_PROVIDERS = ['mock', 'firebase'] as const;
/** Which sign-in the server offers; the SPA shows a role picker for `mock`. */
export type AuthProviderName = (typeof AUTH_PROVIDERS)[number];

export interface SessionUser {
  /** The user's stable id (spec 037-user-ids). */
  id: string;
  email: string;
  /** Not known for mock users. */
  name: string | null;
  picture: string | null;
  role: Role;
  permissions: {
    canUpload: boolean;
    canEdit: boolean;
    canManageUsers: boolean;
    /** Whether this caller may give someone a reviewer role (Git Issue #61). */
    canAddReviewers: boolean;
    /** Whether review assignments exist here and this caller may read them (Git Issue #62). */
    canUseReviewAssignments: boolean;
  };
}

/**
 * Public Firebase web settings the SPA passes to the Firebase JS SDK (spec 012), so one SPA build works with any auth
 * project. Not secrets.
 */
export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  /** Identity Platform tenant of the CMS in a shared auth project; null in a dedicated project. */
  tenantId: string | null;
}

/** Answer to "who am I". */
export interface Session {
  authenticated: boolean;
  provider: AuthProviderName;
  user: SessionUser | null;
  /** Present only when `provider` is `firebase`, signed in or not. */
  firebase?: FirebaseWebConfig;
}
