import type { Request, RequestHandler } from 'express';
import { ForbiddenError, UnauthorizedError } from '@/shared/http/errors';

/**
 * Three-tier permission model carried over from the CMS:
 * `admin` = everything incl. user management; `user` = everything except user management;
 * `contributor` = reserve slugs and create previews, read-only everywhere else. Signed in to the CMS, a contributor does
 * not upload (Git Issue #83); an `upload` token does.
 */
export const STAFF_ROLES = ['admin', 'user', 'contributor'] as const;
/**
 * Outside reviewers (Git Issue #61): off the staff ladder. They are refused on every mount that is not opened to them
 * (`requireStaff`, `Mount.reviewers` in `src/app.ts`), and no token of theirs works.
 */
export const REVIEWER_ROLES = ['asset-reviewer', 'game-reviewer'] as const;
export const ROLES = [...STAFF_ROLES, ...REVIEWER_ROLES] as const;
export type ReviewerRole = (typeof REVIEWER_ROLES)[number];
export type Role = (typeof ROLES)[number];

/** How the caller proved who they are. Session-only routes refuse `bearer`. */
export type Credential = 'session' | 'bearer';

/** What the identity provider says about a signed-in user (spec 012); unknown values are null. */
export interface UserProfile {
  name: string | null;
  picture: string | null;
}

export interface CurrentUser {
  /** The user's stable id (`users.id`, spec 037-user-ids); for a token, its owner's id. */
  id: string;
  email: string;
  role: Role;
  credential: Credential;
  /** A bearer token's id (never its value), for the audit log (#118); sessions and the test header have none. */
  tokenId?: string;
  /** Set by the session strategy; bearer tokens and the test header have none. */
  profile?: UserProfile;
}

/** A user as other features see them by id (spec 037-user-ids); `active` is false once they are removed. */
export interface UserRef {
  id: string;
  email: string;
  active: boolean;
}

/**
 * The port for features that store user ids and must show who they are, without importing the users feature: one
 * entry per known distinct id, removed users included, by email; unknown ids are left out.
 */
export type UsersById = (ids: readonly string[]) => Promise<UserRef[]>;

/** Roles allowed to change CMS content (everything except uploads is editor-only). */
export const EDITOR_ROLES: readonly Role[] = ['admin', 'user'];
export const ADMIN_ROLES: readonly Role[] = ['admin'];

export const isReviewer = (role: Role): role is ReviewerRole => (REVIEWER_ROLES as readonly Role[]).includes(role);

/**
 * Rank used when a credential must not exceed another role (e.g. a token capped by its owner). Reviewers rank below
 * every staff role, so a cap never raises one to staff.
 */
const ROLE_RANK: Record<Role, number> = { 'asset-reviewer': -1, 'game-reviewer': -1, contributor: 0, user: 1, admin: 2 };
export const lowerRole = (a: Role, b: Role): Role => (ROLE_RANK[a] <= ROLE_RANK[b] ? a : b);

export interface RequestHeaders {
  get: (name: string) => string | undefined;
}

/**
 * One way of recognising a caller. `skip` = this credential type is not present;
 * `deny` = it is present but invalid (the request is anonymous, never retried elsewhere).
 */
export type AuthOutcome = { kind: 'skip' } | { kind: 'deny' } | { kind: 'user'; user: CurrentUser };
export type AuthStrategy = (headers: RequestHeaders) => Promise<AuthOutcome>;

/** Resolves the caller of a request; null means anonymous. */
export interface AuthProvider {
  authenticate: (headers: RequestHeaders) => Promise<CurrentUser | null>;
}

/** Tries strategies in order; the first that does not skip decides. */
export function createAuthProvider(strategies: readonly AuthStrategy[]): AuthProvider {
  return {
    authenticate: async (headers) => {
      for (const strategy of strategies) {
        const outcome = await strategy(headers);
        if (outcome.kind === 'deny') return null;
        if (outcome.kind === 'user') return outcome.user;
      }
      return null;
    },
  };
}

export const headersOf = (req: Request): RequestHeaders => ({ get: (name) => req.header(name) });

const USER_KEY = Symbol('currentUser');
type RequestWithUser = Request & { [USER_KEY]?: CurrentUser };

/** Resolves the caller and rejects anonymous requests with 401. */
export function requireAuth(provider: AuthProvider): RequestHandler {
  return async (req, _res, next) => {
    const user = await provider.authenticate(headersOf(req));
    if (!user) throw new UnauthorizedError();
    (req as RequestWithUser)[USER_KEY] = user;
    next();
  };
}

/** A session guard, tagged so the contract test can document its route as `cookieAuth` only (spec 024). */
export type SessionGuard = RequestHandler & { readonly sessionOnly: true };

/** What a session-only route answers a bearer credential (403 `FORBIDDEN`). */
export const SESSION_ONLY_MESSAGE = 'This action requires a signed-in session';

/**
 * Must run after `requireAuth`. Refuses bearer credentials with 403 `FORBIDDEN` (token and user management; publish,
 * and a manifest's promotion and demotion, spec 024).
 */
export function requireSession(): SessionGuard {
  const guard: RequestHandler = (req, _res, next) => {
    if (currentUser(req).credential !== 'session') {
      throw new ForbiddenError(SESSION_ONLY_MESSAGE);
    }
    next();
  };
  return Object.assign(guard, { sessionOnly: true as const });
}

/** What a reviewer is answered wherever the CMS is not opened to them (403 `FORBIDDEN`). */
export const STAFF_ONLY_MESSAGE = 'Reviewers can only use their review pages';

/** Must run after `requireAuth`. Refuses the reviewer roles; on every mount that is not opened to them (Git Issue #61). */
export function requireStaff(): RequestHandler {
  return (req, _res, next) => {
    if (isReviewer(currentUser(req).role)) throw new ForbiddenError(STAFF_ONLY_MESSAGE);
    next();
  };
}

/** A role guard, tagged with the roles it lets through so the contract test can compare them with `x-roles`. */
export type RoleGuard = RequestHandler & { readonly allowedRoles: readonly Role[] };

/** Must run after `requireAuth`. */
export function requireRole(allowed: readonly Role[]): RoleGuard {
  const guard: RequestHandler = (req, _res, next) => {
    if (!allowed.includes(currentUser(req).role)) throw new ForbiddenError();
    next();
  };
  return Object.assign(guard, { allowedRoles: allowed });
}

/** The resolved caller, or undefined before (or without) `requireAuth`. */
export const findCurrentUser = (req: Request): CurrentUser | undefined => (req as RequestWithUser)[USER_KEY];

export function currentUser(req: Request): CurrentUser {
  const user = (req as RequestWithUser)[USER_KEY];
  if (!user) throw new UnauthorizedError();
  return user;
}

export const hasRole = (user: Pick<CurrentUser, 'role'>, allowed: readonly Role[]): boolean =>
  allowed.includes(user.role);
