# Implementation Plan: Firebase Authentication sign-in

**Branch**: `012-firebase-auth` | **Date**: 2026-10-21 | **Spec**: [spec.md](spec.md)

**Input**: [spec.md](spec.md); the API as implemented for cl-cms-app: [contracts/session-api.md](contracts/session-api.md)

## Summary

The session feature gains a second sign-in: under `AUTH_PROVIDER=firebase`, `POST /api/session` takes a Firebase ID
token, a verifier (`session.firebase.ts`) checks it against Google's securetoken public keys with `jsonwebtoken`
plus the Firebase-specific claim rules, and the session service looks the email up in the allowlist and stores a
session exactly as mock sign-in does (now with the token's name and picture). `Session` carries the public Firebase web
config when the provider is `firebase`. Configuration (`FIREBASE_*`, `CMS_DEPLOYMENT`) is validated at start-up,
documented, and known to the deploy safety check. `CMS_DEPLOYMENT=test` seeds the two M23 admins.

## Technical Context

**Language/Version**: TypeScript 6 on Node.js ≥ 22 (ES modules)

**Primary Dependencies**: Express 5, Zod 4 (existing); **new**: `jsonwebtoken` 9.0.3 (+ `@types/jsonwebtoken`, dev)

**Storage**: `sessions` table gains nullable `name`, `picture` (migration `0013`); mocks unchanged in shape

**Testing**: Jest + jest-cucumber + supertest; tokens signed with RSA keys generated in-process (`node:crypto`);
the key fetcher is injected, so no test reaches Google

**Target Platform**: Node server (Cloud Run when deployed)

**Constraints**: no service-account key; tokens never logged; mock behaviour unchanged

**Scale/Scope**: 1 verifier + key cache, 1 sign-in variant, 1 response field, 5 env vars, 1 start-up seed

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I. Feature-Driven | Verifier and key cache live in `src/features/session/`; the M23 seed in `src/features/users/`; `app.ts` wires the Firebase options and the seed flag; no cross-feature import | PASS |
| II. Strict Types | Token claims parsed as `unknown` and narrowed; body via Zod `firebaseSignInSchema`; `SessionRecord` stays `$inferSelect` | PASS |
| III. BDD, test-first | `session.firebase.service.feature` (every claim rule, key cache), `session.firebase.api.feature` (HTTP), repository contract (name/picture), env, logging and deploy-env scenarios; Red first per task | PASS |
| IV. Validated boundaries | Body, env vars and token claims validated; errors as `ValidationError`/Zod, `UnauthorizedError`, `ForbiddenError`, new `ServiceUnavailableError`, via the central handler | PASS |
| V. Typed persistence | One generated, committed migration; Postgres and mock pass the same contract | PASS |
| VI. Green build | typecheck, lint, test:coverage ≥ 80 %, test:db and build at each task commit | PASS |
| VII. Simplicity | One new runtime dependency, justified below; verifier, key fetcher and clock injected | PASS |
| VIII. Atomic commits | 7 tasks, one commit each | PASS |

Post-design re-check: PASS.

## Project Structure

### Documentation (this feature)

```text
specs/012-firebase-auth/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md  tasks.md
├── contracts/session-api.md        # the session API as implemented (for cl-cms-app)
└── checklists/requirements.md
```

### Source Code (repository root)

```text
src/features/session/
  session.types.ts                  # AUTH_PROVIDERS ['mock','firebase']; Session.firebase; FirebaseWebConfig
  session.firebase.ts               # createGoogleKeyStore (x509 certs, max-age cache), createFirebaseIdTokenVerifier
  session.service.ts                # signInWithIdToken; whoAmI adds firebase config and stored name/picture
  session.routes.ts                 # POST: mock schema or firebase schema by provider; 200 for firebase
  session.validation.ts             # firebaseSignInSchema
  session.schema.ts                 # + name, picture
  session.repository*.ts            # unchanged interface; rows carry name/picture
  index.ts                          # sessionModule({ provider, firebase }) + exports
src/features/users/users.test-seed.ts # M23: ensureTestAllowlist(repository, now)
src/shared/auth/auth.ts             # CurrentUser.profile? (name, picture) for sessions
src/shared/http/errors.ts           # ServiceUnavailableError (503)
src/shared/http/logging.ts          # JWT and idToken redaction
src/config/env.ts, app-options.ts   # FIREBASE_*, CMS_DEPLOYMENT; mock refusal only for mock
src/app.ts                          # AppDeps.firebase; startCms seeds M23 when asked
src/server.ts                       # passes the seed flag
drizzle/0013_*.sql                  # sessions.name, sessions.picture
docs/openapi.yaml, .env.example, env.README.md, docs/deploy.md
scripts/ci/check-deploy-env.sh, deploy/*.env.yaml
test/support/firebase-tokens.ts     # local RSA keys, token signer
```

**Structure Decision**: extend `session` (sign-in belongs there) and `users` (allowlist seed); no new feature folder.

## Complexity Tracking

| Item | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| New runtime dependency `jsonwebtoken` 9.0.3 | RS256 signature and standard claim checks (`exp`, `iss`, `aud`, algorithm allow-list, clock tolerance) by a widely used, maintained library — the one `firebase-admin` itself uses for this check | **jose 6** is ESM-only and cannot be loaded by the project's CommonJS Jest (verified: `createRequireEsmError`); **jose 5** has CJS but is unmaintained since 2025-02; **firebase-admin** pulls in google-auth-library, node-forge, database and storage clients for one call, and its verifier fetches keys from a hard-coded URL, so tests could not use local keys without network interception; hand-written signature checking with `node:crypto` alone is avoidable security-sensitive code |
| Own Google key cache (`createGoogleKeyStore`) | Firebase documents the x509 endpoint and says to cache for `Cache-Control: max-age`; `jsonwebtoken` has no key fetching | `jwks-rsa` adds 5 more packages (and pulls jose 4) for ~60 lines that are fully tested with an injected fetch |
| 503 on key-fetch failure | A Google outage is not the user's fault; 401 would make the SPA show "not signed in" | 500 hides the cause; the brief lists 400/401/403 only, so this addition is flagged in the report |
