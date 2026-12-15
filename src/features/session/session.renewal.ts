import type { RequestHandler } from 'express';
import { readCookie } from '@/shared/http/cookies';
import { sessionCookieOptions } from './session.routes';
import type { SessionService } from './session.service';
import { SESSION_COOKIE } from './session.strategy';

/**
 * Renews the session a request carries (spec 070): when `renew` moved its end, the cookie is sent again with a fresh
 * 14-day `Max-Age`. Mounted before the API's own routes, so `/api/me` (a public mount) renews too. The caller decides
 * which requests are session requests (`app.ts` skips bearer, test-header and sign-in/out requests, and every other
 * public mount).
 */
export function createSessionRenewal({
  service,
  secureCookies,
}: {
  service: Pick<SessionService, 'renew'>;
  secureCookies: boolean;
}): RequestHandler {
  return async (req, res, next) => {
    const id = readCookie(req.header('cookie'), SESSION_COOKIE);
    if (id && (await service.renew(id))) res.cookie(SESSION_COOKIE, id, sessionCookieOptions(secureCookies));
    next();
  };
}
