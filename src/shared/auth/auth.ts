import type { Request, RequestHandler } from 'express';
import { ForbiddenError, UnauthorizedError } from '@/shared/http/errors';

/**
 * Three-tier permission model carried over from the CMS:
 * `admin` = everything incl. user management; `user` = everything except user management;
 * `contributor` = upload content, read-only everywhere else.
 */
export const ROLES = ['admin', 'user', 'contributor'] as const;
export type Role = (typeof ROLES)[number];

export interface CurrentUser {
  email: string;
  role: Role;
}

/** Roles allowed to change CMS content (everything except uploads is editor-only). */
export const EDITOR_ROLES: readonly Role[] = ['admin', 'user'];
export const ADMIN_ROLES: readonly Role[] = ['admin'];

/**
 * Resolves the caller of a request. Swappable: the mock provider trusts a header,
 * a real provider will validate a session or bearer token.
 */
export interface AuthProvider {
  authenticate: (headers: { get: (name: string) => string | undefined }) => Promise<CurrentUser | null>;
}

const USER_KEY = Symbol('currentUser');
type RequestWithUser = Request & { [USER_KEY]?: CurrentUser };

/** Resolves the caller and rejects anonymous requests with 401. */
export function requireAuth(provider: AuthProvider): RequestHandler {
  return async (req, _res, next) => {
    const user = await provider.authenticate({ get: (name) => req.header(name) });
    if (!user) throw new UnauthorizedError();
    (req as RequestWithUser)[USER_KEY] = user;
    next();
  };
}

/** Must run after `requireAuth`. */
export function requireRole(allowed: readonly Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!allowed.includes(currentUser(req).role)) throw new ForbiddenError();
    next();
  };
}

export function currentUser(req: Request): CurrentUser {
  const user = (req as RequestWithUser)[USER_KEY];
  if (!user) throw new UnauthorizedError();
  return user;
}

export const hasRole = (user: CurrentUser, allowed: readonly Role[]): boolean =>
  allowed.includes(user.role);
