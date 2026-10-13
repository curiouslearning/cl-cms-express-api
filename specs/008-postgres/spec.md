# Feature Specification: Local PostgreSQL data source

**Feature Branch**: `008-postgres`

**Created**: 2026-10-13

**Status**: Draft

**Input**: Orchestrator, backlog item B-LATER-1: "Replace the mock data source with a real local PostgreSQL database
for local development." The orchestrator's task fixes the stack (Drizzle ORM + drizzle-kit on the pure-JavaScript
`pg` driver, versioned SQL migrations under `drizzle/`), the scripts (`db:migrate`, `db:seed`, `db:reset`), the
environment variables (`DATABASE_URL`, `PG_POOL_MAX`, `PG_POOL_IDLE_MS`, `PG_POOL_CONNECT_TIMEOUT_MS`), the
readiness check, the testing approach and six acceptance criteria (AC1–AC6, quoted under Success Criteria).

## Context

Every CMS read and write goes through a repository interface. Today each interface has only an in-memory mock seeded
from fixtures (`DATA_SOURCE=mock`), so data is lost on every restart and nothing exercises real persistence. A
developer's machine already runs PostgreSQL 16 natively (Laragon on Windows, `localhost:5432`); Docker is not
available and must not be required. Production database connectivity (Cloud SQL) is out of scope: it arrives with a
later backlog item.

## Clarifications

### Session 2026-10-13

Settled from the orchestrator's task, the constitution and the existing code; none of these is a new product decision.

- Q: Which timestamp convention? → A: `timestamptz` holding UTC instants. The task allows either the POC's
  `timestamp` + global `pg` type parsers or `timestamptz`; `timestamptz` needs no process-wide mutable driver
  settings (constitution VII) and round-trips JavaScript `Date` values exactly at millisecond precision. See
  research.md R3.
- Q: Database-generated or application-generated ids? → A: Application-generated, as the mock does
  (`crypto.randomUUID()` and the fixtures' fixed UUID strings), stored as text exactly as given. The API's id formats
  are unchanged. See research.md R4.
- Q: Does `mock` stay the default `DATA_SOURCE`? → A: Yes for the code default, the test suite and CI (no database
  there). The documented local setup (`.env.example`, README, env.README) uses `postgres`.
- Q: May the seed and reset scripts run against any database? → A: No. They load fixture (mock) data or wipe the
  schema, so they refuse any `DATABASE_URL` that is not on the local machine. This protects shared databases; it
  changes no API behaviour.
- Q: What does a migrated but unseeded database report for publishing? → A: The same initial delivery state the mock
  starts from (the publishing fixtures), created on first use. The mock publisher's state is data like any other, and
  this mirrors the mock's default seed.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Run the API on a real local database (Priority: P1)

A developer points the API at the local PostgreSQL database, creates the schema, loads the familiar mock data, and
works against it. Everything they change survives a restart, and every endpoint answers exactly as it does on mocks.

**Why this priority**: it is the whole point of B-LATER-1. Without it nothing else in this feature has value.

**Independent Test**: from an empty `cms` database, run the migrate and seed scripts, start the API with
`DATA_SOURCE=postgres`, read and write through the endpoints, restart, and read the writes back.

**Acceptance Scenarios**:

1. **Given** an empty database, **When** the developer runs the migrate script and then the seed script, **Then** both
   succeed and the database holds every fixture record the mock starts with.
2. **Given** a migrated and seeded database, **When** both scripts run again, **Then** they succeed and change nothing
   (same rows, no duplicates).
3. **Given** `DATA_SOURCE=postgres` and a seeded database, **When** the API starts and any existing endpoint is called,
   **Then** the response has the same status and body shape as with `DATA_SOURCE=mock`.
4. **Given** the API running on Postgres, **When** a client creates or changes data and the server is restarted,
   **Then** the change is still there.
5. **Given** a repository implementation for Postgres, **When** the shared repository contract scenarios run against
   it and against the mock, **Then** both pass the same scenarios.

---

### User Story 2 - Know whether the database is usable (Priority: P2)

Whoever runs the API (a developer, later a platform probe) can tell from readiness whether the database answers, and a
misconfiguration is reported at startup in plain words instead of a stack trace.

**Why this priority**: without it a stopped database looks like random 500s.

**Independent Test**: start the API on Postgres, check readiness, stop the database, check again; start without
`DATABASE_URL`.

**Acceptance Scenarios**:

1. **Given** the API on Postgres with the database up, **When** readiness is checked, **Then** it answers 200 and
   reports the database check as `ok` next to the object store.
2. **Given** the API on Postgres, **When** the database stops and readiness is checked, **Then** it answers 503 with
   the database check `failed`, without error details, and the process keeps running.
3. **Given** `DATA_SOURCE=postgres` and no `DATABASE_URL`, **When** the API starts, **Then** it stops at once with a
   message naming `DATABASE_URL` and saying it is required when `DATA_SOURCE=postgres`.
4. **Given** `DATA_SOURCE=mock`, **When** the API starts with or without any database variable, **Then** it needs no
   database, ignores those variables, and readiness reports only the object store.
5. **Given** `DATA_SOURCE=postgres` and a database that has not been migrated, **When** the API starts, **Then** it
   stops with a message telling the developer to run the migrate script.

---

### User Story 3 - Return the local database to a known state (Priority: P3)

A developer who has experimented with data resets the local database to exactly the freshly seeded state with one
command, without Docker and without superuser rights.

**Why this priority**: convenience; the scripts in US1 already allow a manual reset.

**Independent Test**: change data through the API, run the reset script, and compare the database with a fresh
migrate + seed.

**Acceptance Scenarios**:

1. **Given** a database with changed, added and deleted rows, **When** the reset script runs, **Then** the database
   holds exactly the freshly seeded data and the full migration history.
2. **Given** a `DATABASE_URL` that points to a non-local host, **When** the seed or reset script runs, **Then** it
   refuses and changes nothing.

---

### User Story 4 - Keep the default build database-free (Priority: P1)

CI and any developer without Postgres still run the whole default test suite, lint, typecheck and build. A separate,
opt-in suite proves the Postgres implementations against a throwaway database.

**Why this priority**: CI has no database; breaking it blocks every other change.

**Independent Test**: run the default gates with no database reachable; run the opt-in suite against the local
server.

**Acceptance Scenarios**:

1. **Given** no database, **When** the default test suite, lint, typecheck and build run, **Then** they pass.
2. **Given** the local server, **When** the opt-in database suite runs, **Then** it creates its own throwaway
   database, runs every repository contract scenario and every API scenario against Postgres, and drops the database
   afterwards.

### Edge Cases

- Two requests reserve the same engine slug, core slug, language code or allowlist email at the same moment: exactly
  one succeeds and the other sees "already taken", as with the mock.
- Two uploads of the same tile allocate versions at the same moment: they get consecutive, distinct versions.
- Two requests with the same upload idempotency key race: exactly one claims it; a claim older than 15 minutes that
  never completed can be taken over; a completed claim is never taken over.
- An update with nothing to change returns the record unchanged instead of failing.
- Lists whose sort keys tie keep the mock's order (insertion order, and "replaced moves to the end" for engine cores).
- Text sorts follow the mock's locale-aware comparison, not the database collation (e.g. `all-development` sorts
  before `English`).
- An expired preview token is gone after it is looked up, as with the mock.
- Looking up an unknown id, slug, code, email, token or hash returns "not found", never an error.
- The database stops while the API runs: readiness fails, requests that need data fail with the standard 500
  envelope, and the process does not crash; when the database is back, the API recovers without a restart.
- `DATABASE_URL` is a Cloud SQL socket URL (`?host=/cloudsql/...`): the seed and reset scripts treat it as non-local.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The API MUST support `DATA_SOURCE=postgres` next to `mock`. `mock` MUST stay the code default and keep
  working unchanged.
- **FR-002**: In `postgres` mode every repository the API uses MUST be backed by the database: engines (with cores and
  slug reservations), languages, content items, version allocation, upload claims, manifests, the user allowlist,
  MCP tokens, publishing state, sessions and previews. Blob storage (ZIPs, icons) stays on the local object store.
- **FR-003**: Each Postgres repository MUST behave exactly like its mock for every operation of its interface:
  results, "not found" and "already taken" outcomes, ordering (including ties), atomicity under concurrent calls, and
  date values to the millisecond.
- **FR-004**: The schema MUST be created only by versioned SQL migrations generated from the schema code and committed
  under `drizzle/`. A migrate script MUST apply pending migrations; applied migrations are never edited, and the
  schema is never pushed without a migration.
- **FR-005**: The tables MUST hold exactly the data the mock repositories and fixtures hold; no POC table the API does
  not use is added.
- **FR-006**: A seed script MUST load the existing fixtures into the database. Running it again MUST add nothing and
  change nothing. It MUST refuse a non-local `DATABASE_URL`.
- **FR-007**: A reset script MUST return the database to the freshly migrated and seeded state without Docker and
  without superuser rights. It MUST refuse a non-local `DATABASE_URL`.
- **FR-008**: The configuration MUST read `DATABASE_URL` (required), `PG_POOL_MAX` (default 8), `PG_POOL_IDLE_MS`
  (default 30000) and `PG_POOL_CONNECT_TIMEOUT_MS` (default 10000) only when `DATA_SOURCE=postgres`, validate them,
  and stop at startup with a message naming the variable when one is missing or invalid. In `mock` mode they MUST be
  ignored. `CLOUD_SQL_CONNECTION_NAME` stays documented as planned and unread.
- **FR-009**: In `postgres` mode readiness MUST include a `database` check that runs `select 1` within the readiness
  timeout; in `mock` mode readiness MUST stay exactly as today (object store only).
- **FR-010**: A database that becomes unreachable MUST NOT crash the process; readiness reports it and the API
  recovers by itself when the database returns.
- **FR-011**: Starting in `postgres` mode against an unreachable or unmigrated database MUST stop with a plain message
  (what failed, and the migrate script for a missing schema) instead of a stack trace.
- **FR-012**: The default test suite, lint, typecheck and build MUST pass with no database. An opt-in database suite
  (`npm run test:db`) MUST run the shared repository contract scenarios and the API scenarios against Postgres in a
  throwaway database it creates and drops.
- **FR-013**: The local setup MUST NOT depend on Docker. `.env.example`, `env.README.md`, README, `CLAUDE.md` and the
  constitution's Technology Stack MUST describe the native local Postgres setup.
- **FR-014**: The deploy safety check MUST accept the pool variables and MUST refuse `DATABASE_URL` in a committed
  deploy env file (it is a secret).
- **FR-015**: No HTTP endpoint, request or response shape changes (`docs/openapi.yaml` is unchanged).
- **FR-016**: The guard tests that forbid a database (`no-database.service.feature`, `env-docs.feature`) MUST be
  updated in this feature so they guard the new rules instead (mock needs no database; database variables are read
  only in postgres mode; SQLite stays out; learners stay removed).

### Key Entities

- **Engine, Core, Engine slug reservation, Core slug reservation**: game runtimes, their optional mid tier (books) and
  the permanent slug reservations made before a first upload.
- **Language**: a content language keyed by its code.
- **Content item**: one uploaded ZIP version of an engine, core or language pack, with its channel and promotion
  history.
- **Version counter**: the highest version handed out per logical item (kind, engine, book, language), so concurrent
  uploads get distinct versions.
- **Upload claim**: an idempotency key held by one upload attempt, pending or done.
- **Manifest**: a curated list of tiles (entries) for a language or another purpose.
- **Allowlisted user**: an email with a role, a note and an auto-add manifest target.
- **MCP token**: a personal API token, stored only as a hash.
- **Publishing state**: the mock publisher's bucket, rebuild and publish state (one record).
- **Session**: a signed-in browser session.
- **Preview**: a short-lived capability to load an item's packages.

## Success Criteria *(mandatory)*

The orchestrator's acceptance criteria, verbatim in substance:

- **SC-001 (AC1)**: Starting from an empty `cms` database, migrate then seed succeeds, and running both again changes
  nothing.
- **SC-002 (AC2)**: With `DATA_SOURCE=postgres` in the local `.env`, the API starts, readiness reports the database as
  healthy, every existing endpoint returns the same shapes as with `mock`, and writes persist across a server restart.
- **SC-003 (AC3)**: The reset script returns the local database to its freshly seeded state.
- **SC-004 (AC4)**: The default test suite, lint, typecheck and build pass with no database present; the database
  suite passes against the local Postgres.
- **SC-005 (AC5)**: Stopping Postgres makes readiness fail; a missing `DATABASE_URL` in postgres mode fails at startup
  with a clear message.
- **SC-006 (AC6)**: Nothing depends on Docker, and the API contract is unchanged.

## Assumptions

- PostgreSQL 16 runs natively on `localhost:5432`; the role and database `cms`/`cms` (password `cms`) exist, and the
  role may create databases so the database suite can make its throwaway database.
- The local object store (`OBJECT_STORE_DIR`) keeps holding uploaded blobs in both modes; only records move to the
  database.
- Cross-feature references (an upload's engine slug, a user's auto-add manifest, a token's owner) are kept consistent
  by the services, exactly as with the mock; the database adds no foreign keys that the mock does not enforce.
- Production connectivity (Cloud SQL connector, migrations in CI, secrets) is out of scope; `.circleci/config.yml` is
  not changed.
- **Known, accepted limitation: session lifetime.** With the mock, sessions live in memory, so a server restart signs
  everyone out (spec 002). In `postgres` mode a session is a row, so it survives restarts and never expires on the
  server: it ends only on sign-out (or `db:reset`). Neither mode has an idle or absolute timeout, and nothing deletes
  abandoned session rows. The cookie itself has no `Max-Age`, so a browser normally drops it when it closes, but the
  row stays valid for anyone who holds the id. Real lifetimes (12 h idle / 7 d absolute, spec 002) and cleanup of
  expired rows are deferred to B-LATER-2 (Google sign-in). See research R15.
