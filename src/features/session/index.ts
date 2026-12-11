import type { RequestHandler, Router } from 'express';
import type { AuthProvider, AuthStrategy } from '@/shared/auth/auth';
import { createMeRouter, createSessionRouter } from './session.routes';
import { createFirebaseIdTokenVerifier, createGoogleKeyStore, type GoogleKeyStore } from './session.firebase';
import { createSessionService, type SessionServiceDeps } from './session.service';
import type { FirebaseWebConfig } from './session.types';
import { createSessionStrategy } from './session.strategy';
import { createSessionRenewal } from './session.renewal';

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
export { createSessionService, RENEW_AFTER_MS, SESSION_LIFETIME_MS } from './session.service';
export type { AllowlistedUser, SessionService, SessionServiceDeps } from './session.service';
export { SESSION_COOKIE } from './session.strategy';
export { AUTH_PROVIDERS } from './session.types';
export type { AuthProviderName, FirebaseWebConfig, Session, SessionUser } from './session.types';

/** Firebase auth settings (spec 012). `keys` and `now` default to Google's live keys and the real clock. */
export interface FirebaseAuthOptions {
  config: FirebaseWebConfig;
  keys?: GoogleKeyStore;
  now?: () => Date;
}

export interface SessionModuleDeps extends Omit<SessionServiceDeps, 'firebase'> {
  secureCookies: boolean;
  /** Required when `provider` is `firebase`. */
  firebase?: FirebaseAuthOptions | undefined;
}

export interface SessionModule {
  /** Cookie strategy for the app's auth provider. */
  strategy: AuthStrategy;
  /** Routers need the composed provider, which includes `strategy`. */
  routers: (auth: AuthProvider) => { me: Router; session: Router };
  /** Renews the session a request carries and re-sends its cookie (spec 070); mount it before the API routes. */
  renewal: RequestHandler;
  /** Signs the user out everywhere: deletes every session of the email (a removed user, spec 037-user-ids). */
  deleteSessionsOf: (email: string) => Promise<void>;
}

/** Composition root for sessions (who-am-I, mock sign-in, sign-out). */
export function sessionModule({ secureCookies, firebase, ...deps }: SessionModuleDeps): SessionModule {
  const verifier =
    deps.provider === 'firebase' && firebase
      ? {
          config: firebase.config,
          verifyIdToken: createFirebaseIdTokenVerifier({
            projectId: firebase.config.projectId,
            tenantId: firebase.config.tenantId,
            keys: firebase.keys ?? createGoogleKeyStore(),
            ...(firebase.now ? { now: firebase.now } : {}),
          }),
        }
      : undefined;
  const service = createSessionService({ ...deps, firebase: verifier });
  return {
    strategy: createSessionStrategy(service),
    routers: (auth) => ({
      me: createMeRouter({ service, auth }),
      session: createSessionRouter({ service, provider: deps.provider, secureCookies }),
    }),
    renewal: createSessionRenewal({ service, secureCookies }),
    deleteSessionsOf: (email) => deps.repository.deleteByEmail(email),
  };
}
