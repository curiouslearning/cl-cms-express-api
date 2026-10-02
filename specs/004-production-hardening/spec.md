# Feature Specification: Production hardening

**Feature Branch**: `004-production-hardening`

**Created**: 2026-10-02

**Status**: Draft

**Input**: MIGRATION.md §4: "Env loading (`--env-file`), an annotated `.env.example` + `env.README.md`, structured
request logging with request IDs and token redaction, `/health/live` + `/health/ready`, rate limiting, graceful
shutdown, a Dockerfile, `.gitattributes` (LF), and the CORS method/header lists (PATCH, `Authorization`)." Orchestrator
addition: the `.env.example` annotates every variable (purpose, required, default, example, secret), and
`env.README.md` explains how and where to get each value: local defaults, what real backends will need later (POC
variable names only, never values), and what is planned but not read yet.

## Context

Specs 002–003 made the API complete on mocks. This spec makes the process operable: configurable from a file, observable,
health-checked, protected from floods, shut down cleanly and container-ready. Nothing here changes CMS behaviour.

## Clarifications

### Session 2026-10-02

Settled by the implementing agent, as the orchestrator delegated.

- Q: How is `.env` loaded? → A: `src/server.ts` reads `.env` from the working directory if it exists, using Node's
  own `util.parseEnv`, before `loadEnv()`. Variables already set in the environment win over the file (the
  container/Cloud Run convention). An `ENV_FILE` variable may point elsewhere. No `dotenv` dependency. The
  `--env-file` flag was rejected because it fails when the file is missing and `tsx watch` handles it differently.
- Q: What does a log line look like? → A: One JSON object per line on stdout. Fields: `time`, `level`, `msg`, and for
  requests `reqId`, `method`, `path`, `status`, `ms`, `user` (email or null), `credential`. `LOG_LEVEL` is
  `debug` | `info` | `warn` | `error` | `silent` (default `info`; tests use `silent`).
- Q: What is redacted? → A: Raw personal access tokens (`crmcp_…`) anywhere in a message or field. Preview tokens in
  paths (`/api/previews/[redacted]/…`). Query strings are never logged. Headers are never logged
  (`Authorization`, `Cookie`, `Idempotency-Key`). The POC logged the first ~20 characters of new raw tokens.
- Q: Which requests are rate limited, and how? → A: Fixed one-minute windows per client IP (`req.ip`, honouring
  `TRUST_PROXY`):
  - **general**: every `/api/*` request except previews, 300/min;
  - **auth**: `POST /api/session` and `POST /api/mcp-tokens`, 10/min.

  Over the limit → 429 `TOO_MANY_REQUESTS` with `Retry-After`; every limited response carries `RateLimit-Limit`,
  `RateLimit-Remaining` and `RateLimit-Reset`. `/health*` and `/api/previews/*` are exempt (a game loads many assets
  through an unguessable URL). Counters live in memory: per instance, documented as such.
- Q: What does readiness check? → A: The database answers `select 1` and the object store answers an `exists`
  probe. Each check has a 2 s timeout. When the process is draining, readiness answers 503 `draining` while liveness
  stays 200. `/health` stays as an alias of liveness for existing clients.
- Q: Which container base image? → A: `node:22-bookworm-slim` (glibc, so `better-sqlite3` uses its prebuilt binary).
  Multi-stage: build with dev dependencies, then run with `npm ci --omit=dev`, as the non-root `node` user, port
  3000, a `HEALTHCHECK` on `/health/live`. The Dockerfile is checked statically because no Docker daemon exists in the
  build environment.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Configure the API from a documented env file (Priority: P1)

An operator copies `.env.example` to `.env`, reads `env.README.md` to fill it in, and starts the API. Every variable is
explained: what it does, whether it is required, its default, an example, and whether it is a secret.

**Independent Test**: start with a `.env` that changes `PORT`, and see the server use it. A test fails when a
variable the server reads is missing from `.env.example` or `env.README.md`.

**Acceptance Scenarios**:

1. **Given** a `.env` file with `PORT=4123`, **When** the server's configuration is loaded, **Then** the port is 4123.
2. **Given** `PORT=5000` in the environment and `PORT=4123` in `.env`, **When** it is loaded, **Then** the port is 5000.
3. **Given** no `.env` file, **When** it is loaded, **Then** the defaults apply and nothing fails.
4. **Given** the env schema, **When** it is compared with `.env.example` and `env.README.md`, **Then** every variable
   the server reads appears in both, and every variable in `.env.example` is either read by the server or marked
   planned.

---

### User Story 2 - Trace requests in structured logs without leaking secrets (Priority: P1)

An operator follows one request through the logs by its ID, which the client also sees in a response header. Tokens
never appear in logs.

**Independent Test**: send a request with `X-Request-Id: abc-123`, then see the header echoed and one JSON log line
with `reqId: "abc-123"`. Create a token, and see that no log line contains the raw token.

**Acceptance Scenarios**:

1. **Given** any request, **When** it completes, **Then** exactly one JSON line is logged with time, level, request
   id, method, path (without query string), status, duration, user and credential.
2. **Given** a valid incoming `X-Request-Id` (1–64 of `A–Z a–z 0–9 . _ -`), **When** the request runs, **Then** it is
   reused and echoed; otherwise a new UUID is generated and echoed.
3. **Given** a token is created, or a bearer token is used, or a preview is loaded, **When** the logs are read, **Then**
   no raw `crmcp_` token and no preview token appear.
4. **Given** an unexpected error, **When** it is handled, **Then** it is logged at `error` with the request id, and
   the client gets the 500 envelope only.
5. **Given** `LOG_LEVEL=warn`, **When** requests succeed, **Then** no request lines are written; 5xx lines still are.

---

### User Story 3 - Health checks for the platform (Priority: P1)

The platform (Cloud Run, Docker, load balancers) probes liveness and readiness.

**Acceptance Scenarios**:

1. **Given** the process is up, **When** `/health/live` (or `/health`) is called, **Then** 200 `{ status: "ok",
   uptime }`.
2. **Given** the database and object store answer, **When** `/health/ready` is called, **Then** 200
   `{ status: "ready", checks: { database: "ok", objectStore: "ok" } }`.
3. **Given** a failing check, **When** `/health/ready` is called, **Then** 503 with that check reported as `"failed"`
   (no error detail).
4. **Given** the process is draining, **When** `/health/ready` is called, **Then** 503 `{ status: "draining" }`, while
   `/health/live` stays 200.

---

### User Story 4 - Survive floods and brute force (Priority: P2)

**Acceptance Scenarios**:

1. **Given** 10 sign-in or token-creation requests from one IP within a minute, **When** an 11th is sent, **Then** 429
   `TOO_MANY_REQUESTS` with `Retry-After`.
2. **Given** a client within its limits, **When** it calls `/api/*`, **Then** responses carry `RateLimit-Limit`,
   `RateLimit-Remaining` and `RateLimit-Reset`.
3. **Given** a new window, **When** the client calls again, **Then** it is allowed again.
4. **Given** `/health*` and `/api/previews/*`, **When** called any number of times, **Then** they are never limited.
5. **Given** `RATE_LIMIT_ENABLED=false`, **When** requests flood, **Then** none are limited.

---

### User Story 5 - Shut down and deploy cleanly (Priority: P2)

**Acceptance Scenarios**:

1. **Given** SIGTERM, **When** shutdown starts, **Then** readiness turns 503, new connections are refused, in-flight
   requests finish, the database closes, and the process exits 0.
2. **Given** in-flight requests that do not finish within `SHUTDOWN_TIMEOUT_MS` (default 10 000), **When** the
   timeout passes, **Then** the process exits 1.
3. **Given** a second SIGTERM/SIGINT during shutdown, **When** it arrives, **Then** the process exits 1 at once.
4. **Given** the Dockerfile, **When** it is read, **Then** it builds in one stage and runs in a slim stage as a
   non-root user, with production dependencies only, the migrations copied, port 3000 exposed and a liveness
   `HEALTHCHECK`.
5. **Given** a fresh checkout on any OS, **When** files are checked out, **Then** text files use LF (`.gitattributes`).

---

### User Story 6 - Browsers can use every header the contract defines (Priority: P3)

**Acceptance Scenarios**:

1. **Given** an allowed origin, **When** it preflights a `PATCH` with `Authorization`, `Content-Type`,
   `Idempotency-Key` and `X-Request-Id`, **Then** all are allowed.
2. **Given** an allowed origin, **When** it reads a response, **Then** `Location`, `Retry-After`, `X-Request-Id` and
   the `RateLimit-*` headers are exposed.
3. **Given** the server is not in test mode, **When** a preflight asks for `X-Mock-User`, **Then** it is not listed.

### Edge Cases

- A `.env` line that does not parse is ignored by `parseEnv` (Node behaviour). An invalid *value* still fails fast in
  `loadEnv()`.
- An `X-Request-Id` longer than 64 characters or with other characters is replaced, never logged as is.
- Rate-limit counters reset on restart and are per instance (documented; a shared store comes with B-LATER-1/2).
- During draining, keep-alive connections are closed after their current response.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The server MUST load `.env` (or `ENV_FILE`) when present, without overriding variables already set.
- **FR-002**: `.env.example` MUST list every variable the server reads, each annotated with purpose, required or
  optional, default, example and secret yes/no. Planned variables MUST be listed separately, commented out.
- **FR-003**: `env.README.md` MUST explain where to get each value: local development defaults; what the real
  backends will need (Postgres/Cloud SQL, Google OAuth client, GCS, R2, Cloudflare CDN, Secret Manager), using the POC
  variable names only; and which variables are planned but not read yet.
- **FR-004**: An automated check MUST fail when the env schema, `.env.example` and `env.README.md` disagree.
- **FR-005**: Requests MUST be logged as structured JSON with a request id, which is also echoed as `X-Request-Id`.
- **FR-006**: Logs MUST NOT contain raw personal access tokens, preview tokens, query strings or request headers.
- **FR-007**: `/health/live`, `/health/ready` (database + object store, draining-aware) and the `/health` alias MUST
  exist and be documented in `docs/openapi.yaml`.
- **FR-008**: Rate limiting MUST apply the general and auth limits above, with standard headers and a 429 envelope,
  and be configurable (`RATE_LIMIT_ENABLED`, `RATE_LIMIT_MAX`, `RATE_LIMIT_AUTH_MAX`).
- **FR-009**: SIGTERM/SIGINT MUST drain and shut down within `SHUTDOWN_TIMEOUT_MS`; a second signal forces exit.
- **FR-010**: The repository MUST contain a Dockerfile (multi-stage, non-root, production dependencies only,
  migrations, `HEALTHCHECK`), a `.dockerignore` and a `.gitattributes` forcing LF.
- **FR-011**: CORS MUST allow `GET POST PUT PATCH DELETE OPTIONS` and the headers `Authorization`, `Content-Type`,
  `Idempotency-Key`, `X-Request-Id` (plus `X-Mock-User` only when the test identity is enabled), and expose
  `Location`, `Retry-After`, `X-Request-Id`, `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`.

### Key Entities

- **Log record**: time, level, msg, and request fields; JSON, one per line.
- **Rate-limit window**: key (rule + IP), count, reset time.
- **Readiness**: per-check status and draining flag.

## Success Criteria *(mandatory)*

- **SC-001**: 100% of the variables the server reads are documented in both `.env.example` and `env.README.md` (the
  check enforces it).
- **SC-002**: 0 raw tokens in the logs across the scenario suite (a scenario scans all captured lines).
- **SC-003**: Readiness turns 503 within one request of draining starting.
- **SC-004**: An 11th auth request within a minute is refused 100% of the time.
- **SC-005**: Typecheck, lint, tests (coverage ≥ 80%) and build pass at every task commit.

## Assumptions

- Cloud Run supplies `PORT` and terminates TLS (`TRUST_PROXY=1`); M1 (same vs separate origins) stays open.
- No CHANGELOG exists in this repository, so none is added (the orchestrator asked for entries only if one exists).
- Secrets come from Google Secret Manager in production (POC project `crparent-cms`); none is read today.
