import type { Router } from 'express';
import type { AuthProvider, AuthStrategy } from '@/shared/auth/auth';
import { createMeRouter, createSessionRouter } from './session.routes';
import { createSessionService, type SessionServiceDeps } from './session.service';
import { createSessionStrategy } from './session.strategy';

export type { SessionRecord, SessionsRepository } from './session.repository';
export { createMockSessionsRepository } from './session.repository.mock';
export { createPostgresSessionsRepository } from './session.repository.postgres';
export { sessionsTable } from './session.schema';
export {
  CLOCK_TOLERANCE_SECONDS,
  createFirebaseIdTokenVerifier,
  createGoogleKeyStore,
  FIREBASE_CERTS_URL,
} from './session.firebase';
export type { FirebaseIdentity, GoogleKeyStore, IdTokenVerifier, KeyFetch } from './session.firebase';
export { createSessionService } from './session.service';
export type { AllowlistedUser, SessionService, SessionServiceDeps } from './session.service';
export { SESSION_COOKIE } from './session.strategy';
export { AUTH_PROVIDERS } from './session.types';
export type { AuthProviderName, Session, SessionUser } from './session.types';

export interface SessionModuleDeps extends SessionServiceDeps {
  secureCookies: boolean;
}

export interface SessionModule {
  /** Cookie strategy for the app's auth provider. */
  strategy: AuthStrategy;
  /** Routers need the composed provider, which includes `strategy`. */
  routers: (auth: AuthProvider) => { me: Router; session: Router };
}

/** Composition root for sessions (who-am-I, mock sign-in, sign-out). */
export function sessionModule({ secureCookies, ...deps }: SessionModuleDeps): SessionModule {
  const service = createSessionService(deps);
  return {
    strategy: createSessionStrategy(service),
    routers: (auth) => ({
      me: createMeRouter({ service, auth }),
      session: createSessionRouter({ service, mockSignIn: deps.provider === 'mock', secureCookies }),
    }),
  };
}
