# Research: Firebase Authentication sign-in

## R1 Verification library

- **Decision**: `jsonwebtoken` 9.0.3 (exact pin) for signature and standard claims; own key cache for Google's x509
  certificates; Firebase-specific claims checked in our code.
- **Rationale / alternatives**: see plan, Complexity Tracking. Firebase's guide "Verify ID tokens using a third-party
  JWT library" lists the checks implemented (FR-003). No service-account key is involved: the public certificates
  and the project id are enough.

## R2 Keys and caching

- **Decision**: fetch `https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com`
  (JSON `{ kid: PEM certificate }`), parse every certificate with `crypto.createPublicKey`, keep them until
  `Cache-Control: max-age` expires (1 hour when absent). Concurrent requests share one fetch. A `kid` missing from a
  fresh cache triggers at most one refetch per 60 s (keys are published before use, so an unknown `kid` is almost
  always a forged token and must not let callers hammer Google). Fetch timeout 5 s.
- **Failure**: network error, non-2xx, unparsable JSON or certificate → `ServiceUnavailableError` (503); stale keys
  are not reused past their max-age.

## R3 Clock tolerance

- **Decision**: 60 s for `exp` (via `jsonwebtoken`'s `clockTolerance`), and for `iat` / `auth_time` not being in the
  future. The verifier takes an injected clock (`now`), so scenarios are deterministic.

## R4 Session cookie and record

- **Decision**: reuse `service.signIn`'s session creation (same id generator, cookie name and options, previous-session
  invalidation). Store `name` and `picture` on the session row (nullable columns), so `GET /api/me` shows them after
  a reload. `CurrentUser` gains an optional `profile` set only by the session strategy.

## R5 Multi-instance (Cloud Run)

- `DATA_SOURCE=postgres`: sessions live in the shared `sessions` table; any instance resolves any session. OK.
- `DATA_SOURCE=mock` (the test deploy today): sessions are in memory per instance, so with more than one instance a
  user is randomly signed out. Not changed here; follow-up: run Firebase auth only with `DATA_SOURCE=postgres`, or
  pin `--max-instances=1` while on mock data. The rate limiter is also per instance (already documented).
- Sessions have no lifetime yet (B-LATER-2's 12 h idle / 7 d absolute): follow-up.

## R6 Logging

- Bodies are never logged by the request logger. Defence in depth: a JWT pattern
  (`eyJ…` `.` `…` `.` `…`) is replaced by `[redacted-jwt]` in every logged string, and any field named `idToken`
  is replaced whole.

## R7 Provider name

- `google` was declared in `AUTH_PROVIDERS` and in the deploy check, but no code implemented it (no route, no config
  value accepted). It is replaced by `firebase`. cl-cms-app's `provider === 'google'` handling must follow.

## R8 M23 test seed

- **Decision**: in scope (cheap). `CMS_DEPLOYMENT` is read (optional free text). When it is exactly `test`,
  `startCms` inserts `miguelc@codev.com` and `miguelc@curiouslearning.org` as `admin` if absent (repository
  `insert`, which returns undefined for an existing email, so an existing entry keeps its role). The deploy check
  refuses `CMS_DEPLOYMENT: "test"` for prod; the committed env files set `test` / `production`.
