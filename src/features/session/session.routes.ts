import { Router, type CookieOptions, type Request } from 'express';
import { headersOf, type AuthProvider } from '@/shared/auth/auth';
import { readCookie } from '@/shared/http/cookies';
import type { SessionService } from './session.service';
import { SESSION_COOKIE } from './session.strategy';
import { signInSchema } from './session.validation';

export interface SessionRoutesOptions {
  service: SessionService;
  /** Resolves the caller without requiring one (who-am-I never answers 401). */
  auth: AuthProvider;
  /** Mount the dev-only sign-in (AUTH_PROVIDER=mock). */
  mockSignIn: boolean;
  /** Add `Secure` to the cookie (production). */
  secureCookies: boolean;
}

const cookieFrom = (req: Request): string | undefined => readCookie(req.header('cookie'), SESSION_COOKIE);

/** Mounted at /api/me. Public. */
export function createMeRouter({ service, auth }: Pick<SessionRoutesOptions, 'service' | 'auth'>): Router {
  const router = Router();
  router.get('/', async (req, res) => {
    res.json(service.whoAmI(await auth.authenticate(headersOf(req))));
  });
  return router;
}

/** Mounted at /api/session. Public: sign-in (mock only) and sign-out. */
export function createSessionRouter({ service, mockSignIn, secureCookies }: Omit<SessionRoutesOptions, 'auth'>): Router {
  const router = Router();
  const cookieOptions: CookieOptions = { httpOnly: true, sameSite: 'lax', path: '/', secure: secureCookies };

  if (mockSignIn) {
    router.post('/', async (req, res) => {
      const input = signInSchema.parse(req.body);
      const { sessionId, session } = await service.signIn(input, cookieFrom(req));
      res.cookie(SESSION_COOKIE, sessionId, cookieOptions);
      res.status(201).location('/api/me').json(session);
    });
  }

  router.delete('/', async (req, res) => {
    await service.signOut(cookieFrom(req));
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(204).end();
  });

  return router;
}
