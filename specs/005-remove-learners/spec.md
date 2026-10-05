# Feature Specification: Remove the learners template and SQLite

**Feature Branch**: `005-remove-learners`

**Created**: 2026-10-05

**Status**: Draft

**Input**: Orchestrator, for the user: "`npm ci` fails on Windows: `better-sqlite3@13` has no prebuilt binary, so it
runs `node-gyp rebuild`, which needs the Visual Studio C++ build tools. `learners` is scaffold sample code that
nothing uses (not the POC, not the SPA's 44 `CmsApi` methods; its endpoints have no auth) and the only reason SQLite
is here. Remove the `learners` feature and SQLite completely; the server must start with `DATA_SOURCE=mock` and no
database. Keep `DATABASE_URL` documented as planned for Postgres (B-LATER-1), add local Postgres options to
`env.README.md`, decide on Drizzle per the constitution, and explain the feature structure with a made-up example
instead of the template."

## Context

`src/features/learners/` was the project scaffold's sample feature (Drizzle table, SQLite file, startup migration).
Every CMS feature runs on mock repositories (`DATA_SOURCE=mock`) and no route, test or client depends on learners.
Its native dependency now blocks a clean install on Windows machines without C++ build tools. Postgres arrives later
with B-LATER-1 through the pure-JavaScript `pg` driver.

## Clarifications

### Session 2026-10-05

Settled by the implementing agent, as the orchestrator delegated.

- Q: What does readiness check once there is no database? → A: Only the object store:
  `{ "status": "ready", "checks": { "objectStore": "ok" } }`. Reporting `database: ok` without a database would be
  false. B-LATER-1 adds a `database` check back with the Postgres pool.
- Q: What does the shutdown controller close? → A: Nothing beyond the HTTP server. Its `close` hook only existed for
  the SQLite handle, so it is removed (YAGNI, Principle VII); B-LATER-1 adds a hook for the pool when it exists.
- Q: Keep `drizzle-orm` and `drizzle-kit`? → A: Drizzle stays the chosen ORM (Principle V), but nothing would import
  it, so both packages, `drizzle.config.ts`, the `drizzle/` folder and the `db:*` scripts are removed now and come
  back, configured for Postgres, with the first real table in B-LATER-1. The constitution records this (MINOR
  amendment). See research.md R1.
- Q: Which env vars go? → A: `MIGRATIONS_DIR` is removed everywhere. `DATABASE_URL` is no longer read; it stays in
  `.env.example` as a commented-out planned variable with no value, and in `env.README.md` section 2.
- Q: The error-handling scenarios POST to `/api/learners`. What replaces it? → A: `POST /api/session`, a public JSON
  route. The JSON body parser runs before any router, so the malformed-JSON, 413 and 415 behaviour is unchanged.
- Q: Contract version? → A: `docs/openapi.yaml` 0.3.0 → 0.4.0: four learners operations, the `learners` tag and the
  `Learner` schema are removed, and readiness no longer lists `database`.
- Q: Where does the made-up example live? → A: In documentation only (README "Adding a feature", and the proposed
  `CLAUDE.md` section), using a fictional `widgets` feature. No `widgets` code is added to `src/`.
- Q: May the agent edit `CLAUDE.md`? → A: Not on an agent's word. The agent's rules allow a `CLAUDE.md` change only
  on the user's own instruction, so the agent writes the proposed section into its report for the orchestrator to
  apply or confirm. Task T004 tracks it.

## User Scenarios & Testing

### User Story 1 - A clean install needs no native build (Priority: P1)

A developer on Windows without C++ build tools runs `npm ci` and gets a working install.

**Independent Test**: delete `node_modules`, run `npm ci`: it finishes without running `node-gyp`; then typecheck,
lint, test:coverage and build pass.

**Acceptance Scenarios**:

1. **Given** an empty `node_modules`, **When** `npm ci` runs, **Then** it succeeds and no package runs `node-gyp`.
2. **Given** `package.json`, **Then** it lists no `better-sqlite3`, `@types/better-sqlite3`, `drizzle-orm` or
   `drizzle-kit`.

### User Story 2 - The server runs without a database (Priority: P1)

An operator starts the API with `DATA_SOURCE=mock` and nothing else; it serves the CMS and reports ready.

**Acceptance Scenarios**:

1. **Given** the dev server or the built server with no database configured, **When** it starts, **Then** it listens
   and `GET /health/ready` answers 200 `{ "status": "ready", "checks": { "objectStore": "ok" } }`.
2. **Given** a failing object store, **When** `GET /health/ready`, **Then** 503
   `{ "status": "not-ready", "checks": { "objectStore": "failed" } }` without details.
3. **Given** a running server, **When** SIGTERM arrives and in-flight requests finish, **Then** it exits 0 (no
   database to close).

### User Story 3 - Nothing of learners or SQLite remains (Priority: P1)

**Acceptance Scenarios**:

1. **Given** the app, **When** any `/api/learners` route is requested, **Then** 404 (it is not mounted), and the
   contract (`docs/openapi.yaml`) documents no learners operation, tag or schema.
2. **Given** the repository, **Then** there is no `src/features/learners/`, `src/shared/db/`, `drizzle/`,
   `drizzle.config.ts`, startup migration, or Dockerfile `COPY drizzle`; the architecture check has no exception for
   a schema aggregator.
3. **Given** `.env.example` and `env.README.md`, **Then** `MIGRATIONS_DIR` is gone, `DATABASE_URL` is only a
   commented-out planned variable with no value, and the env-docs test passes.
4. **Given** the repository outside `specs/` history, git internals and generated or git-ignored output, **When**
   searching case-insensitively for "learners", **Then** nothing is found except the regression-guard test
   `src/shared/runtime/__tests__/no-database.service.feature`, which must name what it guards against (T010).

### User Story 4 - The structure is explained with a made-up example (Priority: P2)

**Acceptance Scenarios**:

1. **Given** the README, **Then** "Adding a feature" walks through a fictional `widgets` feature: folder tree, each
   file's role, mounting in `src/app.ts` with an access level, registration in `src/shared/data/repositories.ts`,
   and the `docs/openapi.yaml` + contract-test update. No `widgets` code exists in `src/`.
2. **Given** the constitution, **Then** no principle points at learners or SQLite, and its version and Sync Impact
   Report follow the governance rules.
3. **Given** `env.README.md`, **Then** it notes the local Postgres options for later (Laragon, Docker `postgres:16`,
   portable ZIP) and that the future driver is the pure-JavaScript `pg`.

## Requirements

- **FR-001**: Remove `src/features/learners/` and its mount (`/api/learners`, public) from `src/app.ts`.
- **FR-002**: Remove `better-sqlite3`, `@types/better-sqlite3`, `drizzle-orm` and `drizzle-kit` with `npm uninstall`,
  regenerating `package-lock.json`; remove the `db:*` scripts.
- **FR-003**: Remove `src/shared/db/` (client and schema aggregator), `drizzle/`, `drizzle.config.ts`, the startup
  migration in `src/server.ts`, the `db` dependency of `createApp`/`buildCms`, and the test harness database.
- **FR-004**: Readiness checks only the object store; the shutdown controller closes only the HTTP server.
- **FR-005**: Remove `MIGRATIONS_DIR` and `DATABASE_URL` from `src/config/env.ts`; document `DATABASE_URL` as planned.
- **FR-006**: Dockerfile: no `COPY drizzle`, no SQLite comments; the container test pins this.
- **FR-007**: The architecture check has no allow-list exception for `src/shared/db/schema.ts`.
- **FR-008**: `docs/openapi.yaml` 0.4.0 without learners; readiness description updated.
- **FR-009**: README, constitution and `env.README.md` updated (User Story 4); `CLAUDE.md` text proposed (T004).

## Success Criteria

- **SC-001**: `npm ci` from an empty `node_modules` succeeds with no `node-gyp` invocation.
- **SC-002**: typecheck, lint, test:coverage (≥ 80%) and build pass.
- **SC-003**: the built and the dev server start on a spare port and `/health/ready` answers 200.
- **SC-004**: the "learners" search of User Story 3.4 finds nothing outside the regression-guard test
  `src/shared/runtime/__tests__/no-database.service.feature` (and `CLAUDE.md` until T004 lands).
