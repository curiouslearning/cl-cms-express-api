# Tasks: Firebase Authentication sign-in

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/session-api.md](contracts/session-api.md), [quickstart.md](quickstart.md)

One commit per task (constitution VIII). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80 %),
`npm run test:db` and `npm run build` pass before each commit. Scenarios are written first and seen to fail (Red)
inside each task.

## Phase 1: Groundwork

- [X] T001 [US3] Replace the unimplemented `google` provider with `firebase`.
  - **Red first**: `deploy-env.service.feature`: the "real provider" scenarios use `AUTH_PROVIDER: "firebase"` and
    pass; `AUTH_PROVIDER: "google"` is refused like any unknown value. `session.api.feature`: under the `firebase`
    provider `GET /api/me` reports `provider: "firebase"`.
  - **Change**: `AUTH_PROVIDERS = ['mock', 'firebase']` (`session.types.ts`); `real_providers=(firebase)` and header
    comment in `scripts/ci/check-deploy-env.sh`; the `Session.provider` enum in `docs/openapi.yaml`;
    test support step "the server does not use mock authentication" uses `firebase`.

- [X] T002 [US2] Never log ID tokens: redact JWT-shaped strings and `idToken` fields.
  - **Red first**: `logging.service.feature`: a message or field holding a JWT (`eyJ….….…`, also inside a longer
    string) shows `[redacted-jwt]`; a field named `idToken` is `[redacted]` whatever its value; a UUID and ordinary
    dotted text stay readable.
  - **Change**: a JWT rule in `SECRETS` and an `idToken` rule in `FIELD_RULES` (`src/shared/http/logging.ts`).

- [X] T003 [US1] Store the signed-in user's name and picture with the session.
  - **Red first**: `session.repository.feature` (mock and Postgres): a session stored with a name and picture returns
    them; one stored without returns null for both. `session.service.feature`: a session created with a profile
    reports its name and picture through `whoAmI(resolve(id))`; mock sign-in reports null.
  - **Change**: `name`, `picture` nullable columns (`session.schema.ts`) + `npm run db:generate -- --name
    session-profile`; `CurrentUser.profile?` (`src/shared/auth/auth.ts`); `resolve` returns the stored profile and
    `whoAmI` uses it; mock sign-in stores nulls.

## Phase 2: Verification (US2)

- [X] T004 [US2] Verify Firebase ID tokens against Google's securetoken keys (`jsonwebtoken`, own key cache).
  - **Red first**: `session.firebase.service.feature` with locally generated RSA keys, an injected fetch and clock:
    a valid token → `{ uid, email (lower-cased), name, picture }`; each rejection of spec US2 #2 → `UnauthorizedError`
    (not a JWT, foreign signature, HS256 / `none`, unknown kid, expired beyond 60 s, `exp` within 60 s accepted,
    `iat` / `auth_time` more than 60 s ahead, wrong `iss`, wrong `aud`, empty or missing `sub`, missing email,
    `email_verified` false or missing, provider `password`, tenant mismatch / unexpected tenant / missing tenant);
    the key store caches for `max-age`, refetches after it, shares one in-flight fetch, refetches for an unknown kid
    at most once per 60 s, and a failed fetch (network, non-2xx, bad JSON, bad certificate) →
    `ServiceUnavailableError`.
  - **Add**: `src/features/session/session.firebase.ts` (`createGoogleKeyStore`, `createFirebaseIdTokenVerifier`,
    `FIREBASE_CERTS_URL`, `CLOCK_TOLERANCE_SECONDS`); `ServiceUnavailableError` (503 `SERVICE_UNAVAILABLE`,
    `src/shared/http/errors.ts`); dependency `jsonwebtoken` 9.0.3, dev `@types/jsonwebtoken`;
    `test/support/firebase-tokens.ts` (key pairs, self-signed certificates via the injected fetch, token signer).

## Phase 3: Sign-in over HTTP (US1, US2, US3)

- [X] T005 [US1] Sign in with a Firebase ID token and publish the Firebase web config in `Session`.
  - **Red first**: `session.firebase.api.feature`: spec US1 #1–#6, US2 #1–#3 and #5 (503), US3 #1 (with and without
    a tenant) and #2 (an `{ "idToken" }` body under mock → 400; mock `Session` has no `firebase`); the sign-in is rate
    limited with the auth bucket. `session.service.feature`: `signInWithIdToken` creates a session for an
    allowlisted identity, refuses others with `ForbiddenError`, invalidates the previous session.
  - **Add**: `signInWithIdToken` and the `firebase` field (`session.service.ts`, `session.types.ts`);
    `firebaseSignInSchema` (`session.validation.ts`); provider-aware `POST /` (`session.routes.ts`);
    `sessionModule({ firebase })` (`index.ts`); `AppDeps.firebase` and wiring in `src/app.ts` (a `firebase` provider
    without options throws at construction); `createTestContext({ authProvider: 'firebase', firebaseTenantId })`
    and token steps; `docs/openapi.yaml` (`SignInRequest` variant, 200/401/503, `Session.firebase`).

## Phase 4: Configuration (US3)

- [X] T006 [US3] Configure Firebase auth from the environment and document the three modes.
  - **Red first**: `env.feature`: `AUTH_PROVIDER=firebase` with the three required variables loads them (tenant
    null; set when given; empty tenant = unset); each missing or invalid one fails naming it; `firebase` in
    production needs no `ALLOW_MOCK_AUTH`; mock in production still does. `app-options.feature`: the Firebase options
    are passed through (and absent under mock). `env-docs.feature` (existing) covers the docs; `deploy-env` lists
    stay in step (new variables allowed, not secrets).
  - **Change**: `CONFIG_AUTH_PROVIDERS = ['mock', 'firebase']`, a `firebaseShape` read only under `firebase`, the
    mock refusal only under mock (`src/config/env.ts`); `appOptionsFromEnv` (`app-options.ts`); `.env.example`,
    `env.README.md` (table 1 + "Auth modes"), `docs/deploy.md`; `allowed_keys` in `check-deploy-env.sh`.

## Phase 5: Test environment seed (US4)

- [X] T007 [US4] Seed the M23 test admins when `CMS_DEPLOYMENT=test`.
  - **Red first**: `users.service.feature` (or a new `users.test-seed.service.feature`): the seed adds both emails
    as admin when absent, leaves an existing entry unchanged, and a second run changes nothing; `app-options.feature`:
    `CMS_DEPLOYMENT=test` turns the seed on, anything else off; an API scenario: after `startCms` with the seed on,
    `miguelc@codev.com` is an admin on `GET /api/users`. `deploy-env.service.feature`: the committed files pass;
    `CMS_DEPLOYMENT: "test"` in a prod deploy is refused.
  - **Add**: `CMS_DEPLOYMENT` in `env.ts`; `ensureTestAllowlist` in `src/features/users/`; `startCms({ seedTestAllowlist
    })` and `server.ts`; `deploy/test.env.yaml` `CMS_DEPLOYMENT: "test"`, `deploy/prod.env.yaml`
    `CMS_DEPLOYMENT: "production"`; the prod rule and `allowed_keys` in `check-deploy-env.sh`; docs.

## Phase 6: Contract alignment with cl-cms-app 010-firebase-auth

- [X] T008 [US1, US3] Pin the session contract the SPA relies on (tests only).
  - **Add** scenarios (`session.firebase.api.feature`): the `firebase` object has exactly the four keys
    `apiKey`, `authDomain`, `projectId`, `tenantId` (null when unset) on `GET /api/me` signed out and signed in and on
    the `POST /api/session` 200 answer; a credentialed cross-origin sign-in from the allowed SPA origin (preflight for
    the JSON POST, then the POST) gets `Access-Control-Allow-Origin: <origin>` and `Access-Control-Allow-Credentials:
    true`, and the cookie; the 429 on sign-in uses the error envelope with a message.

## QA round 1

- [X] T009 [US4] Fail closed on `CMS_DEPLOYMENT` in prod; the API refuses padded values.
  - **Red first**: `deploy-env.service.feature`: a prod deploy whose `CMS_DEPLOYMENT` is `" test"`, `"test "`, `"TEST"`,
    `"Test"`, `"staging"` or `""` is refused; exactly `"production"`, or no line, passes. `env.feature`: a
    `CMS_DEPLOYMENT` with surrounding whitespace stops start-up, naming the variable.
  - **Change**: `check-deploy-env.sh` (prod: only `production` or unset); `CMS_DEPLOYMENT` no longer trimmed but
    refused when padded (`src/config/env.ts`); `docs/deploy.md` safety rules.

- [X] T010 [US2] Ride out a Google key outage: keep the last keys for a bounded grace period and back off fetches.
  - **Red first**: `session.firebase.service.feature`: after the keys expire and a refresh fails, a token signed by a
    known key is still accepted for up to 6 hours past expiry, fetches back off for 60 s after a failure, and past the
    grace period the answer is `ServiceUnavailableError`; a first load that fails is not retried within 60 s.
  - **Change**: `createGoogleKeyStore` (`session.firebase.ts`), `KEY_GRACE_MS`.

- [X] T011 [US2] Harden the verifier: `aud` must be a string; a non-JWT library error is rethrown.
  - **Red first**: `session.firebase.service.feature`: a token whose `aud` is `["<project>"]` is rejected; a key of the
    wrong type (EC) for an RS256 token raises a plain error (500), not `UnauthorizedError`.
  - **Change**: `session.firebase.ts`.

- [ ] T012 [US1, US2] Cover `Secure` cookies in production and redaction on rejected sign-ins (tests only).
  - **Add**: `session.firebase.api.feature`: with production cookies the sign-in cookie is `Secure`; after a 401 and
    a 400 sign-in no log line holds the ID token.
