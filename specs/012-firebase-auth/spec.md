# Feature Specification: Firebase Authentication sign-in

**Feature Branch**: `012-firebase-auth`
**Created**: 2026-10-21
**Status**: Ready for implementation
**Input**: Add a Firebase Authentication (Google provider) sign-in to the API, next to the mock provider, so the CMS can
switch between mock auth, a dedicated Firebase / Identity Platform project and a common (shared, tenant-per-app)
project by configuration alone. Firebase only proves identity; the CMS allowlist and roles still authorise, and the
API keeps issuing its own session cookie. Replaces the planned hand-rolled Google OAuth flow (MIGRATION.md M3,
B-LATER-2 identity part).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Sign in with a Google account through Firebase (Priority: P1)

A CMS user opens the SPA, signs in with their Google account (gmail.com or Google Workspace) through the Firebase JS
SDK, and the SPA hands the Firebase ID token to the API. The API verifies the token, finds the email on the
allowlist and starts the same CMS session the mock provider starts.

**Why this priority**: without it no real user can sign in to a deployed CMS.

**Independent Test**: with `AUTH_PROVIDER=firebase` and a locally generated signing key standing in for Google's,
`POST /api/session {"idToken": …}` with a valid token for an allowlisted email answers 200 and a session cookie that
authenticates `GET /api/engines`.

**Acceptance Scenarios**:

1. **Given** the server uses Firebase auth, **When** an allowlisted user posts a valid ID token, **Then** 200, the
   `__session` cookie (named `cl_cms_session` until spec 013 T010, runbook F1) is set (httpOnly, SameSite=Lax, path `/`, `Secure` in production) and the body is the
   `Session` with the user's allowlist role and the token's `name` and `picture`.
2. **Given** that session, **When** the user calls `GET /api/me`, **Then** it reports them signed in with the same
   name and picture; protected routes accept the cookie.
3. **Given** the token's email differs in case from the allowlist entry, **When** it is posted, **Then** sign-in
   succeeds (lookup is case-insensitive) and the session email is the allowlist's lower-case email.
4. **Given** a signed-in user, **When** they sign in again, **Then** the previous session is invalidated (as mock).
5. **Given** a signed-in user, **When** they `DELETE /api/session`, **Then** 204 and the cookie is cleared (unchanged).
6. **Given** a signed-in user is removed from the allowlist or their role changes, **Then** the next request reflects
   it (unchanged: the allowlist is re-checked on every request).

### User Story 2 - Reject anything that is not a valid, verified Google identity (Priority: P1)

**Why this priority**: the token is the only proof of identity; accepting a bad one is a security hole.

**Acceptance Scenarios** (all under `AUTH_PROVIDER=firebase`, error envelope `{ error: { code, message } }`, no
session cookie set):

1. Body not `{ "idToken": "<non-empty string>" }` (missing, empty, not a string, extra keys, a mock-shaped body
   `{ "email" }` / `{ "role" }`, longer than 16 384 characters) → 400 `VALIDATION_ERROR`.
2. A token that is not a JWT, is signed by another key, uses another algorithm than RS256, names an unknown key id,
   is expired, was issued in the future, has an `auth_time` in the future, has another issuer or audience (another
   project), an empty `sub`, no `email`, `email_verified` not `true`, a `firebase.sign_in_provider` other than
   `google.com`, a `firebase.tenant` other than `FIREBASE_TENANT_ID`, or a tenant when none is configured →
   401 `UNAUTHENTICATED`.
3. A valid token whose email is not on the allowlist → 403 `FORBIDDEN`.
4. Clock skew of up to 60 seconds between Google and the API is tolerated for `exp`, `iat` and `auth_time`.
5. If Google's public keys cannot be fetched, the answer is 503 `SERVICE_UNAVAILABLE` (not 401: the token may be fine).
6. The ID token never appears in a log line.

### User Story 3 - Switch auth mode by configuration alone (Priority: P1)

The SPA learns how to initialise the Firebase SDK from the API, so one SPA build works against mock, a dedicated
project and a common project.

**Acceptance Scenarios**:

1. **Given** `AUTH_PROVIDER=firebase`, **When** anyone calls `GET /api/me` (signed in or not), **Then** the
   `Session` carries `provider: "firebase"` and
   `firebase: { apiKey, authDomain, projectId, tenantId }` (`tenantId` `null` without `FIREBASE_TENANT_ID`).
2. **Given** `AUTH_PROVIDER=mock`, **Then** `Session` has `provider: "mock"` and no `firebase` field; mock sign-in is
   unchanged (`POST /api/session {"email"} | {"role"}` → 201); an `{ "idToken" }` body is a 400.
3. **Given** `AUTH_PROVIDER=firebase` without `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY` or
   `FIREBASE_AUTH_DOMAIN`, **When** the server starts, **Then** it stops with a message naming the variable.
4. **Given** `NODE_ENV=production`, **Then** mock auth is still refused unless `ALLOW_MOCK_AUTH=true`; Firebase auth
   needs no opt-in.
5. The three modes are documented with examples (`.env.example`, `env.README.md`).

### User Story 4 - Test environment admins are seeded (Priority: P2, MIGRATION.md M23)

**Acceptance Scenarios**:

1. **Given** `CMS_DEPLOYMENT=test`, **When** the server starts, **Then** `miguelc@codev.com` and
   `miguelc@curiouslearning.org` are on the allowlist as `admin` (added if absent; an existing entry is left as is).
2. **Given** any other `CMS_DEPLOYMENT` (or none), **Then** nothing is added.
3. The deploy safety check refuses a prod deploy whose env file sets `CMS_DEPLOYMENT` to `test`.

### Edge Cases

- `AUTH_PROVIDER=google` no longer exists: nothing implemented it; `firebase` replaces it everywhere (session types,
  deploy check, OpenAPI).
- `ALLOW_MOCK_AUTH=true` with `AUTH_PROVIDER=firebase` has no effect in the API (mock sign-in is not mounted); the
  deploy safety check still treats it as "mock sign-in on" (fail closed, unchanged).
- Sign-in requests share the strict `RATE_LIMIT_AUTH_MAX` bucket (unchanged mount).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `AUTH_PROVIDERS` is `['mock', 'firebase']`; `AUTH_PROVIDER` accepts `mock` (default) and `firebase`.
- **FR-002**: Under `firebase`, `POST /api/session` takes exactly `{ "idToken": string }` (1–16 384 characters).
- **FR-003**: The token is verified without a service-account key, as Firebase documents for third-party JWT
  libraries: header `alg` `RS256` and a `kid` among Google's securetoken public keys (fetched from
  `https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com`, cached for the
  response's `Cache-Control: max-age`), a valid signature, `iss` =
  `https://securetoken.google.com/<FIREBASE_PROJECT_ID>`, `aud` = `FIREBASE_PROJECT_ID`, `exp` in the future,
  `iat` and `auth_time` not in the future (60 s tolerance each), non-empty `sub`, a non-empty string `email`,
  `email_verified === true`, `firebase.sign_in_provider === 'google.com'`, and `firebase.tenant` equal to
  `FIREBASE_TENANT_ID` when set, absent when not.
- **FR-004**: The verified email (trimmed, lower-cased) is looked up in the allowlist; absent → 403.
- **FR-005**: Success issues the same `__session` cookie (renamed from `cl_cms_session` by spec 013 T010: Firebase Hosting forwards only `__session`) and session record as mock sign-in, invalidates any
  previous session from the cookie, stores the token's `name` and `picture` with the session, and answers 200
  `Session`.
- **FR-006**: `Session` gains `firebase: { apiKey, authDomain, projectId, tenantId: string | null }` only when
  `provider === 'firebase'` (every `Session` response: `GET /api/me` and the sign-in answer). `SessionUser.name` and
  `.picture` come from the session (null for mock sign-in, bearer tokens and the test header).
- **FR-007**: Errors: 400 malformed body, 401 rejected token, 403 not allowlisted, 503 keys unavailable; standard
  envelope; no cookie on failure.
- **FR-008**: Logs never contain an ID token: JWT-shaped strings and `idToken` fields are redacted.
- **FR-009**: Config `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN` (required under
  `firebase`), `FIREBASE_TENANT_ID` (optional); read and validated only when `AUTH_PROVIDER=firebase`; start-up fails
  fast naming a missing or invalid one. None is a secret.
- **FR-010**: The mock-in-production refusal applies only when `AUTH_PROVIDER=mock`.
- **FR-011**: `CMS_DEPLOYMENT` (optional free text, e.g. `test`, `production`); `test` seeds the M23 admins at
  start-up, insert-if-absent.
- **FR-012**: `scripts/ci/check-deploy-env.sh` knows `firebase` as a real provider, allows the new variables and
  refuses `CMS_DEPLOYMENT: "test"` for a prod deploy. `deploy/test.env.yaml` sets `CMS_DEPLOYMENT: "test"`,
  `deploy/prod.env.yaml` `CMS_DEPLOYMENT: "production"`; both stay on mock auth until the Firebase projects exist.

### Key Entities

- **Session record**: gains nullable `name` and `picture` (from the ID token).
- **Firebase web config**: public values the SPA passes to `initializeApp` / `auth.tenantId`.

## Success Criteria *(mandatory)*

- **SC-001**: Every acceptance scenario above is a passing Gherkin scenario; no test reaches Google (keys generated
  locally, fetch injected).
- **SC-002**: Switching between mock, dedicated and common modes needs only environment changes.
- **SC-003**: Gates green at every commit; coverage ≥ 80 %.

## Assumptions

- The who-am-I endpoint is `GET /api/me` (as today; there is no `GET /api/session`). The brief's "`GET /api/session`
  as today" is read as `GET /api/me`.
- Firebase sign-in answers 200 (brief); mock sign-in keeps 201.
- Session lifetimes (12 h idle / 7 d absolute, B-LATER-2) and a shared session store for `DATA_SOURCE=mock` are out
  of scope (follow-ups); with `DATA_SOURCE=postgres` sessions are already in the shared `sessions` table.
- Authorization (roles, allowlist management) is unchanged.
