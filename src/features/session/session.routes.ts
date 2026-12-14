import { Router, type CookieOptions, type Request } from 'express';
import { headersOf, type AuthProvider } from '@/shared/auth/auth';
import { readCookie } from '@/shared/http/cookies';
import { SESSION_LIFETIME_MS, type SessionService } from './session.service';
import { SESSION_COOKIE } from './session.strategy';
import type { AuthProviderName } from './session.types';
import { firebaseSignInSchema, signInSchema } from './session.validation';

export interface SessionRoutesOptions {
  service: SessionService;
  /** Resolves the caller without requiring one (who-am-I never answers 401). */
  auth: AuthProvider;
  /** Which sign-in POST / offers: mock (email or role) or firebase (idToken); both answer 201 (Git Issue #73). */
  provider: AuthProviderName;
  /** Add `Secure` to the cookie (production). */
  secureCookies: boolean;
}

/** The session cookie: httpOnly, Lax, path-wide, and kept by the browser as long as the session lasts (spec 070). */
export const sessionCookieOptions = (secure: boolean): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
  secure,
  maxAge: SESSION_LIFETIME_MS,
});

const cookieFrom = (req: Request): string | undefined => readCookie(req.header('cookie'), SESSION_COOKIE);

/** Mounted at /api/me. Public. */
export function createMeRouter({ service, auth }: Pick<SessionRoutesOptions, 'service' | 'auth'>): Router {
  const router = Router();
  router.get('/', async (req, res) => {
    res.json(service.whoAmI(await auth.authenticate(headersOf(req))));
  });
  return router;
}

/** Mounted at /api/session. Public: sign-in (mock or Firebase) and sign-out. */
export function createSessionRouter({ service, provider, secureCookies }: Omit<SessionRoutesOptions, 'auth'>): Router {
  const router = Router();
  const cookieOptions = sessionCookieOptions(secureCookies);
  // Clearing ignores Max-Age (Express sets an expiry in the past).
  const { maxAge: _maxAge, ...clearOptions } = cookieOptions;

  router.post('/', async (req, res) => {
    if (provider === 'firebase') {
      const { idToken } = firebaseSignInSchema.parse(req.body);
      const { sessionId, session } = await service.signInWithIdToken(idToken, cookieFrom(req));
      res.cookie(SESSION_COOKIE, sessionId, cookieOptions);
      res.status(201).location('/api/me').json(session);
      return;
    }
    const input = signInSchema.parse(req.body);
    const { sessionId, session } = await service.signIn(input, cookieFrom(req));
    res.cookie(SESSION_COOKIE, sessionId, cookieOptions);
    res.status(201).location('/api/me').json(session);
  });

  router.delete('/', async (req, res) => {
    await service.signOut(cookieFrom(req));
    res.clearCookie(SESSION_COOKIE, clearOptions);
    res.status(204).end();
  });

  return router;
}
