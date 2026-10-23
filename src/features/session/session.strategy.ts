import type { AuthStrategy } from '@/shared/auth/auth';
import { readCookie } from '@/shared/http/cookies';
import type { SessionService } from './session.service';

/**
 * Name of the httpOnly session cookie. `__session` because Firebase Hosting forwards only a cookie of that name to
 * Cloud Run behind a rewrite (test deploy, runbook F1); it works the same in every other layout.
 */
export const SESSION_COOKIE = '__session';

/** Session cookie → session → allowlisted user, re-checked on every request. */
export function createSessionStrategy(service: Pick<SessionService, 'resolve'>): AuthStrategy {
  return async (headers) => {
    const id = readCookie(headers.get('cookie'), SESSION_COOKIE);
    if (!id) return { kind: 'skip' };
    const user = await service.resolve(id);
    return user ? { kind: 'user', user } : { kind: 'deny' };
  };
}
