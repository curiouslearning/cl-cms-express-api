import { randomBytes } from 'node:crypto';
import { ADMIN_ROLES, EDITOR_ROLES, hasRole, type CurrentUser, type Role, type UserProfile } from '@/shared/auth/auth';
import { ForbiddenError } from '@/shared/http/errors';
import type { IdTokenVerifier } from './session.firebase';
import type { SessionsRepository } from './session.repository';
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
  /** The caller behind a session id, re-checked against the allowlist; null when unknown or removed. */
  resolve: (sessionId: string) => Promise<CurrentUser | null>;
}

export interface SessionServiceDeps {
  repository: SessionsRepository;
  provider: AuthProviderName;
  /** Supplied by the users feature: active users only (a removed user cannot sign in or keep a session). */
  findAllowlisted: (email: string) => Promise<AllowlistedUser | undefined>;
  listAllowlisted: () => Promise<AllowlistedUser[]>;
  /** Required when `provider` is `firebase`: the public web config and the ID token verifier. */
  firebase?: { config: FirebaseWebConfig; verifyIdToken: IdTokenVerifier } | undefined;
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
        canUpload: true,
        canEdit: hasRole(user, EDITOR_ROLES),
        canManageUsers: hasRole(user, ADMIN_ROLES),
      },
    },
    ...(firebaseConfig ? { firebase: { ...firebaseConfig } } : {}),
  });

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
    const row = await repository.insert({ id: generateId(), email: user.email, createdAt: now(), expiresAt: null, ...profile });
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
      const row = await repository.findById(sessionId);
      if (!row) return null;
      const user = await findAllowlisted(row.email);
      // A session older than the user's current entry was made before a removal and does not come back with a re-add.
      return user && row.createdAt.getTime() >= user.createdAt.getTime()
        ? { id: user.id, email: user.email, role: user.role, credential: 'session', profile: { name: row.name, picture: row.picture } }
        : null;
    },
  };
}
