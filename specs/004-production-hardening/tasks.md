---

description: "Task list for 004-production-hardening"
---

# Tasks: Production hardening

**Input**: `specs/004-production-hardening/`.

**Tests**: MANDATORY (Principle III). Scenarios are written first, seen to fail, and committed green.

## Commits (Principle VIII)

- One task = one commit (code + tests + `[X]`).
- typecheck, lint and test (coverage ≥ 80%) pass at every commit.
- Subject: `<type>(<feature>): <TaskID> <summary>`. Body: `Spec: specs/004-production-hardening/tasks.md#<TaskID>`.
- `docs/openapi.yaml` changes ride with the task that mounts the route (the contract test requires
  mounted == documented).

---

## Phase 1: Repository hygiene

- [X] T001 [P] [US5] Add `.gitattributes` (`* text=auto eol=lf`, with binary patterns for `*.png`, `*.zip`, `*.db`).
  CORS (`src/shared/http/cors.ts`):
  - allow `Authorization`, `Content-Type`, `Idempotency-Key` and `X-Request-Id`, plus `X-Mock-User` only when
    `CorsOptions.allowTestHeader`;
  - expose `Location`, `Retry-After`, `X-Request-Id` and the `RateLimit-*` headers;
  - wire `allowTestHeader` from `testIdentity` in `src/app.ts`.

  Scenarios in `src/shared/http/__tests__/cors-and-security.api.feature`: US6 scenarios 1–3, plus "Text files are
  checked out with LF" (reads `.gitattributes`). (FR-010 part, FR-011)

## Phase 2: Configuration (US1)

- [X] T002 [US1] `src/shared/runtime/env-file.ts` (`loadEnvFile(path, target)`). In `src/server.ts`, call it before
  `loadEnv()` with `ENV_FILE ?? '.env'`. Service scenarios in
  `src/shared/runtime/__tests__/env-file.service.feature` + `.steps.ts`: US1 scenarios 1–3, plus "Lines that do not
  parse are ignored". (FR-001)

## Phase 3: Observability (US2)

- [X] T003 [US2] Add `src/shared/http/logging.ts` (`createLogger`, `redact`, `requestLogger`) and the `LOG_LEVEL` env
  var. `createApp` takes a `logger` dep (tests pass a capturing one). The error handler logs through `req.log`. Route
  `server.ts` and the `app.ts` `console.*` calls through the logger, and give the content-items service a `logger`
  dep. Scenarios:
  - `src/shared/http/__tests__/logging.api.feature`: US2 scenarios 1–5, plus "No raw token appears in any captured
    log line" (it creates a token, uses it as a bearer and loads a preview, then scans every line);
  - service: `logging.service.feature` covering `redact` and the level filter.

  (FR-005, FR-006)

## Phase 4: Health (US3)

- [X] T004 [US3] `src/features/health/health.{service,routes}.ts`: `/`, `/live` and `/ready` with checks and draining.
  `createApp` deps take `readiness: { isDraining }` and wire the database and object-store checks. Add `/health/live`
  and `/health/ready` to `docs/openapi.yaml`. Scenarios in `src/features/health/__tests__/health.feature`: US3
  scenarios 1–4. (FR-007)

## Phase 5: Rate limiting (US4)

- [X] T005 [US4] Add `src/shared/http/rate-limit.ts` and a `TooManyRequestsError` (429). Add the env vars
  `RATE_LIMIT_ENABLED`, `RATE_LIMIT_MAX` and `RATE_LIMIT_AUTH_MAX`. Mount the general limiter on `/api` (previews
  exempt) and the auth limiter on `POST /api/session` and `POST /api/mcp-tokens`, in `src/app.ts`. Add the 429
  response to `docs/openapi.yaml` (a component, referenced in the info text). Scenarios in
  `src/shared/http/__tests__/rate-limit.api.feature`, using an injected clock and low limits through `createApp`
  deps: US4 scenarios 1–5. (FR-008)

## Phase 6: Shutdown and container (US5)

- [X] T006 [US5] Add `src/shared/runtime/shutdown.ts` (`createShutdown`) and the `SHUTDOWN_TIMEOUT_MS` env var. In
  `server.ts`, wire signals and the draining flag shared with readiness, and set `Connection: close` while draining.
  Service scenarios in `src/shared/runtime/__tests__/shutdown.service.feature`: US5 scenarios 1–3 (fake server, timers
  and exit). (FR-009)
- [X] T007 [US5] Add `Dockerfile` and `.dockerignore`. Static scenario in
  `src/shared/runtime/__tests__/container.service.feature`: "The image builds in one stage and runs slim as a non-root
  user" (US5-4). (FR-010)

## Phase 7: Environment documentation (US1)

- [X] T008 [US1] Fully annotate `.env.example`: every read variable with purpose, required, default, example and
  secret; the planned variables (POC names) commented out. Write `env.README.md` (local defaults; real backends:
  Postgres/Cloud SQL, Google OAuth, GCS, R2, Cloudflare, Secret Manager; planned-but-not-read table). Export
  `ENV_KEYS` from `src/config/env.ts`. Scenario in `src/config/__tests__/env-docs.feature` + `.steps.ts`: "Every
  variable the server reads is documented" (US1-4). (FR-002, FR-003, FR-004)

## Phase 8: Polish

- [X] T009 Run the quickstart against `npm run build && npm start` (with a `.env`), and update `README.md` (env,
  logs, health, rate limits, container) and `CLAUDE.md` commands if needed. (SC-001–SC-005)
  *Done:* checked against `npm run build` + `node dist/server.js` with `ENV_FILE` pointing at a scratch file.
  - The file's `PORT=3458` was honoured.
  - `/health/live` returned 200, and `/health/ready` returned 200 with database + objectStore `ok`.
  - `X-Request-Id: demo-1` was echoed and logged, and the `RateLimit-*` headers were present.
  - The 11th sign-in was a 429.
  - Log lines were JSON.
  - SIGTERM could not be exercised: on Windows `process.kill` terminates the process outright (exit 1, no
    handler), so graceful shutdown is covered by its scenarios only. A Linux/container run is listed for the second
    pass.
  - `CLAUDE.md` was left unchanged: agent instructions are the human's to edit. Its command list is still accurate.

## Dependencies

- T001, T002 and T003 are independent.
- T004 needs T003 (it logs check failures).
- T005 needs T003.
- T006 needs T004 (draining).
- T007 needs T004 (the healthcheck path).
- T008 needs T002–T006 (all env vars exist).
- T009 needs all.

Serial order: T001–T009.

---

## Fixes from the QA pass (2026-10-02; D5: each fix is a new task with its own commit)

- [X] T010 (QA D2) Preview-token redaction could be bypassed: the pattern was case-sensitive (Express routing is
  not), and it only matched raw token characters. Tokens are now matched case-insensitively up to the next
  separator, and request paths are percent-decoded before redaction (`redactPath`; malformed escapes fall back to
  the raw path). Scenarios: a redaction outline (upper case, encoded token, encoded `%2F` separators, malformed
  escape), and "Preview tokens never reach the logs, whatever the request looks like" (upper-case path,
  percent-encoded token).
- [X] T011 Fix the lint error that T010 (`6d6e0d2`) was committed with: a string spread in a test step
  (`@typescript-eslint/no-misused-spread`). T010's commit is therefore not lint-green. History is not rewritten
  (D5); this commit restores the gate.
- [X] T012 (QA D8) Health had no `index.ts` composition root, and `src/app.ts` imported
  `@/features/health/health.routes` (Principle I). Added `healthModule` and switched app.ts to it. New architecture
  scenarios (`src/features/__tests__/architecture.feature`): every feature folder has an `index.ts`, and nothing
  outside a feature imports its internals. Both failed first on exactly this defect.
- [X] T013 (QA D9 + TRUST_PROXY) `.env.example` no longer has an active `ENV_FILE=.env` line (it is read before the
  file, so it is now commented out and documented as such). The Docker image sets `TRUST_PROXY=1`; without it every
  client behind Cloud Run shares one rate-limit bucket. `.env.example` and `env.README.md` say so. Checks: the env
  docs scenario "Variables read before the schema are documented but commented out", and the container scenario
  "the runtime stage should set TRUST_PROXY=1" (both seen failing first).
- [X] T014 (QA) `NODE_ENV=test` risk: the server entry enabled `X-Mock-User` whenever `NODE_ENV=test`, so a
  mis-set deployment could be impersonated through a header (and the production `ALLOW_MOCK_AUTH` guard does not
  apply in test mode). The server now derives its options through `appOptionsFromEnv` (`src/config/app-options.ts`),
  which never enables the test identity. Only the Jest harness (`test/support/test-app.ts`) turns it on. Scenarios
  in `src/config/__tests__/app-options.feature`: the header is off for development, test and production, and the
  production flags are checked (seen failing first: the module did not exist).
- [X] T015 (re-QA, from T010) Three request shapes still leaked a preview token on 404s:
  - `/api%2Fpreviews%2F<token>/%ZZ` (one malformed escape stopped all decoding);
  - double-encoded `/api%252Fpreviews%252F<token>`;
  - `/api//previews/<token>/`.

  `redactPath` now decodes segment by segment (a malformed segment stays raw), repeats until stable (at most 4
  passes) and collapses repeated slashes before matching. Covered by service rows and an API outline over the three
  shapes (red first).

## Final QA fixes (round 3)

- [X] T016 (QA D2, major) The `URIError` warn logged `err.message`, which quotes the undecodable parameter, so a
  preview token reached the logs (`/api/previews/<token>%E0/`). The warn now logs a fixed `{ reason: 'URIError' }`.
  As defense in depth the logger redacts every run of 32+ base64url characters in every logged string, keeping
  UUIDs readable (ids and request ids are not secrets); the `crmcp_` rule stays. An API outline over `%E0`, `%ZZ`
  and a malformed asset path checks the exact warn fields and that no 8-character piece of the token is in any log
  line; service rows cover the token shape, the 31-character boundary and a UUID (red first: 5 rows failed).
- [X] T017 (QA D4, minor) More path shapes for preview-token redaction: `/api%2Fpreviews%2F<T>%ZZ`,
  `/api%5Cpreviews%5C<T>`, `/api/./previews/<T>`, `/api/x/../previews/<T>`, `/api/previews/%20<T>`,
  `/api/previews/"<T>`, and tokens or whole paths encoded 6, 7 and 40 levels deep (with and without a malformed
  escape). The log checks now also fully decode each line, so a token that is only percent-encoded counts as a
  leak. `redactPath` now decodes every valid escape run wherever it is (a malformed `%ZZ` or lone `%E0` no longer
  keeps its whole segment raw), repeats until stable for up to 64 passes, and fails closed: a path still changing
  after that is logged as a fixed placeholder. Service and API outlines (red first: the deep-encoding rows failed
  with the 4-pass, per-segment decoder).
- [X] T018 (QA M1, major, from T016) The 32+ token-shape rule blanked valid client request ids (W3C trace ids such
  as `4bf92f3577b34da6a3ce929d0e0e4736`), breaking acceptance scenario 2, and long valid slugs in logged paths.
  The logger now applies field rules: `reqId` (already validated by `requestLogger`) gets only the explicit secret
  patterns (`crmcp_`, preview URLs); `path` and `redactPath` keep a 32+ run when it is a UUID or has the content-slug
  shape `^[a-z0-9][a-z0-9-]*$` (a random 43-character base64url token has that shape with probability about 6e-11),
  and still redact anything else token-shaped. Every other field keeps the full rule. API rows: a 32-character and
  a 49-character trace id plus a mixed-case id echoed and logged as sent, and 50-character engine and language slugs
  logged readable; service rows for slug, no-dash slug, UUID, mixed-case and underscore runs in paths, and a logger
  record that keeps the id while hiding a token-shaped note. All D2/D4 leak scenarios still pass (red first: 9 rows
  failed).
