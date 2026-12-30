import { randomBytes } from 'node:crypto';
import { ADMIN_ROLES, EDITOR_ROLES, hasRole, isReviewer, type CurrentUser, type Role, type UserProfile } from '@/shared/auth/auth';
import { ForbiddenError } from '@/shared/http/errors';
import type { IdTokenVerifier } from './session.firebase';
import type { SessionRecord, SessionsRepository } from './session.repository';
import type { AuthProviderName, FirebaseWebConfig, Session } from './session.types';
import type { SignInInput } from './session.validation';

export interface AllowlistedUser {
  id: string;
  email: string;
  role: Role;
  /** When the current allowlist entry was added; a re-added user gets a new one (spec 037-user-ids). */
  createdAt: Date;
}

export interface SessionService {
  whoAmI: (user: CurrentUser | null) => Session;
  /** Signs in and invalidates `previousId` (the cookie the client already had), if any. */
  signIn: (input: SignInInput, previousId?: string) => Promise<{ sessionId: string; session: Session }>;
  /**
   * Firebase sign-in: verifies the ID token (UnauthorizedError / ServiceUnavailableError), then the allowlist
   * (ForbiddenError), and starts a session like `signIn`.
   */
  signInWithIdToken: (idToken: string, previousId?: string) => Promise<{ sessionId: string; session: Session }>;
  signOut: (sessionId: string | undefined) => Promise<void>;
  /**
   * The caller behind a session id, re-checked against the allowlist; null when unknown, removed or ended. An ended
   * session is deleted (spec 070).
   */
  resolve: (sessionId: string) => Promise<CurrentUser | null>;
  /**
   * Moves a valid session's end to `SESSION_LIFETIME_MS` from now when it was last moved over `RENEW_AFTER_MS` ago;
   * true when it did, so the caller re-sends the cookie (spec 070). Never renews an ended, unknown or removed session.
   */
  renew: (sessionId: string) => Promise<boolean>;
}

/** A sign-in lasts 14 days, renewed on use (decided 11 Dec 2026, Git Issue #70). */
export const SESSION_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;
/** A session is renewed at most once an hour, so a busy page does not write on every request. */
export const RENEW_AFTER_MS = 60 * 60 * 1000;

/** When a session ends: its stored end, or 14 days after creation for a row the previous image wrote (no end). */
const endOf = (row: SessionRecord): number => (row.expiresAt ?? new Date(row.createdAt.getTime() + SESSION_LIFETIME_MS)).getTime();

export interface SessionServiceDeps {
  repository: SessionsRepository;
  provider: AuthProviderName;
  /** Supplied by the users feature: active users only (a removed user cannot sign in or keep a session). */
  findAllowlisted: (email: string) => Promise<AllowlistedUser | undefined>;
  listAllowlisted: () => Promise<AllowlistedUser[]>;
  /** Required when `provider` is `firebase`: the public web config and the ID token verifier. */
  firebase?: { config: FirebaseWebConfig; verifyIdToken: IdTokenVerifier } | undefined;
  /**
   * REVIEWERS_ENABLED: told to admins as `permissions.canAddReviewers` (Git Issue #61) and to staff as
   * `permissions.canUseReviewAssignments` (Git Issue #62). Default: false.
   */
  reviewersEnabled?: boolean;
  now?: () => Date;
  /** At least 128 bits of randomness (FR-007). */
  generateId?: () => string;
}

export function createSessionService({
  repository,
  provider,
  findAllowlisted,
  listAllowlisted,
  firebase,
  reviewersEnabled = false,
  now = () => new Date(),
  generateId = () => randomBytes(32).toString('base64url'),
}: SessionServiceDeps): SessionService {
  if (provider === 'firebase' && !firebase) throw new Error('AUTH_PROVIDER=firebase needs the Firebase settings');
  const firebaseConfig = provider === 'firebase' && firebase ? firebase.config : undefined;
  const whoAmI = (user: CurrentUser | null): Session => ({
    authenticated: user !== null,
    provider,
    user: user && {
      id: user.id,
      email: user.email,
      name: user.profile?.name ?? null,
      picture: user.profile?.picture ?? null,
      role: user.role,
      permissions: {
        canUpload: !isReviewer(user.role),
        canEdit: hasRole(user, EDITOR_ROLES),
        canManageUsers: hasRole(user, ADMIN_ROLES),
        canAddReviewers: reviewersEnabled && hasRole(user, ADMIN_ROLES),
        canUseReviewAssignments: reviewersEnabled && !isReviewer(user.role),
      },
    },
    ...(firebaseConfig ? { firebase: { ...firebaseConfig } } : {}),
  });

  const lifetimeFromNow = (): Date => new Date(now().getTime() + SESSION_LIFETIME_MS);

  /** The live session and its allowlisted user; an ended session is deleted and gives null. */
  const load = async (sessionId: string): Promise<{ row: SessionRecord; user: AllowlistedUser } | null> => {
    const row = await repository.findById(sessionId);
    if (!row) return null;
    if (endOf(row) <= now().getTime()) {
      await repository.deleteById(sessionId);
      return null;
    }
    const user = await findAllowlisted(row.email);
    // A session older than the user's current entry was made before a removal and does not come back with a re-add.
    return user && row.createdAt.getTime() >= user.createdAt.getTime() ? { row, user } : null;
  };

  const pickUser = async (input: SignInInput): Promise<AllowlistedUser> => {
    if ('email' in input) {
      const user = await findAllowlisted(input.email.trim().toLowerCase());
      if (!user) throw new ForbiddenError(`${input.email} is not on the allowlist`);
      return user;
    }
    const user = (await listAllowlisted())
      .filter((candidate) => candidate.role === input.role)
      .sort((a, b) => a.email.localeCompare(b.email))[0];
    if (!user) throw new ForbiddenError(`No allowlisted user has the role "${input.role}"`);
    return user;
  };

  /** Stores a new session for an allowlisted user and invalidates `previousId`. */
  const startSession = async (user: AllowlistedUser, profile: UserProfile, previousId?: string) => {
    if (previousId) await repository.deleteById(previousId);
    const row = await repository.insert({ id: generateId(), email: user.email, createdAt: now(), expiresAt: lifetimeFromNow(), ...profile });
    return { sessionId: row.id, session: whoAmI({ id: user.id, email: user.email, role: user.role, credential: 'session', profile }) };
  };

  return {
    whoAmI,

    signIn: async (input, previousId) => startSession(await pickUser(input), { name: null, picture: null }, previousId),

    signInWithIdToken: async (idToken, previousId) => {
      if (!firebase) throw new Error('Firebase sign-in is not configured');
      const identity = await firebase.verifyIdToken(idToken);
      const user = await findAllowlisted(identity.email);
      if (!user) throw new ForbiddenError(`${identity.email} is not on the allowlist`);
      return startSession(user, { name: identity.name, picture: identity.picture }, previousId);
    },

    signOut: async (sessionId) => {
      if (sessionId) await repository.deleteById(sessionId);
    },

    resolve: async (sessionId) => {
      const found = await load(sessionId);
      if (!found) return null;
      const { row, user } = found;
      return { id: user.id, email: user.email, role: user.role, credential: 'session', profile: { name: row.name, picture: row.picture } };
    },

    renew: async (sessionId) => {
      const found = await load(sessionId);
      if (!found) return false;
      const next = lifetimeFromNow();
      if (next.getTime() - endOf(found.row) < RENEW_AFTER_MS) return false;
      return repository.setExpiresAt(sessionId, next);
    },
  };
}
