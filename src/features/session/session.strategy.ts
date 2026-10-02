import type { AuthStrategy } from '@/shared/auth/auth';
import { readCookie } from '@/shared/http/cookies';
import type { SessionService } from './session.service';

/** Name of the httpOnly session cookie. */
export const SESSION_COOKIE = 'cl_cms_session';

/** Session cookie → session → allowlisted user, re-checked on every request. */
export function createSessionStrategy(service: Pick<SessionService, 'resolve'>): AuthStrategy {
  return async (headers) => {
    const id = readCookie(headers.get('cookie'), SESSION_COOKIE);
    if (!id) return { kind: 'skip' };
    const user = await service.resolve(id);
    return user ? { kind: 'user', user } : { kind: 'deny' };
  };
}
