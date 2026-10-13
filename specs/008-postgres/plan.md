# Implementation Plan: Local PostgreSQL data source

**Branch**: `008-postgres` | **Date**: 2026-10-13 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/008-postgres/spec.md`

## Summary

Add `DATA_SOURCE=postgres`: every repository interface gets a Drizzle implementation on the `pg` driver that behaves
exactly like its mock, proven by shared repository contract scenarios that run against both. The schema is declared
per feature, aggregated in `src/shared/db/schema.ts` and shipped as drizzle-kit-generated SQL migrations under
`drizzle/`. Scripts migrate, seed (fixtures, idempotent) and reset the local database without Docker. The server
builds a pool from `DATABASE_URL` and the `PG_POOL_*` variables (read only in postgres mode), readiness adds a
`database` check, and the mock path, the default test suite and CI stay database-free. An opt-in `test:db` suite runs
the contract scenarios and the whole API scenario suite against a throwaway Postgres database.

## Technical Context

**Language/Version**: TypeScript 6 on Node.js ≥ 22 (ES modules)

**Primary Dependencies**: Express 5, Zod 4; new: `drizzle-orm` 0.45.3, `pg` 8.23.0, dev `drizzle-kit` 0.31.11,
`@types/pg` 8.23.1 (research.md R1)

**Storage**: PostgreSQL 16 (local, native; Laragon on Windows); blobs stay in the local object store

**Testing**: Jest + jest-cucumber (Gherkin) + supertest; default config on mocks, `jest.db.config.ts` on Postgres

**Target Platform**: developer machines (Windows, macOS, Linux); production connectivity is out of scope

**Project Type**: web service (REST API)

**Performance Goals**: no new targets; readiness answers within the existing 2 s per-check timeout

**Constraints**: no Docker; no native builds at install; no API contract change; `.circleci/config.yml` untouched;
no global mutable driver state

**Scale/Scope**: 11 repository ports in 9 features, 15 tables, ~1 000 lines of repository code

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Status |
|---|---|---|
| I. Feature-Driven | Each feature owns `<feature>.schema.ts` and `<feature>.repository.postgres.ts`; `src/shared/db/` holds only the client, the aggregator (through public `index.ts` files), migrate/seed/reset plumbing | PASS |
| II. Strict Types | `<X>Record = $inferSelect` of the feature's table; no `any`; tsconfig flags untouched | PASS |
| III. BDD, test-first | Each repository gets a `.feature` of contract scenarios bound to the mock (default) and to Postgres (`test:db`); API scenarios run against a fresh, migrated database in `test:db`; Red observed per task | PASS |
| IV. Validated boundaries | Database variables parsed by Zod in `loadEnv`, fail fast with the variable's name | PASS |
| V. Typed persistence | Drizzle on `pg`; generated, committed migrations (`db:generate`); repositories are the only DB access; raw SQL only through `sql` templates | PASS |
| VI. Green build | Default gates need no database; build unchanged (`pg`, `drizzle-orm` externalised) | PASS |
| VII. Simplicity | The pool is created in `server.ts` and passed down; new dependencies justified below | PASS (see Complexity Tracking) |
| VIII. Atomic commits | 16 tasks, one commit each, every commit green on the default gates and on `test:db` | PASS |

Post-design re-check: PASS. Two deliberate deviations are recorded below.

## Project Structure

### Documentation (this feature)

```text
specs/008-postgres/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/local-database.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
drizzle.config.ts                      # drizzle-kit: dialect postgresql, schema src/shared/db/schema.ts, out drizzle/
drizzle/                               # generated SQL migrations + meta/ (committed, never edited once applied)
jest.config.ts                         # default: ignores *.db.steps.ts; coverage excludes postgres-only files
jest.db.config.ts                      # test:db: *.db.steps.ts + *.api.steps.ts on Postgres, runInBand
scripts/db.ts                          # entry for db:migrate | db:seed | db:reset (thin; logic in src/shared/db)
src/config/env.ts                      # DATA_SOURCE postgres + database config (read only in postgres mode)
src/shared/db/
  client.ts                            # createDatabase(config) → { db, ping, close }; pool error listener
  schema.ts                            # aggregator: every table, via the features' index.ts
  migrate.ts                           # runMigrations(db)
  seed.ts                              # seedDatabase(db): every feature's seeder
  reset.ts                             # resetDatabase(db): drop schemas, migrate, seed
  local.ts                             # assertLocalDatabaseUrl(url)
  startup.ts                           # describeDatabaseError(error, url) → one-line hint
  __tests__/*.db.steps.ts|.feature     # client, migrate, seed, reset, local guard, startup hints
src/shared/data/repositories.ts        # DATA_SOURCES = mock | postgres; createPostgresRepositories(db)
src/app.ts                             # readiness: extra checks (database) next to objectStore
src/server.ts                          # builds the database in postgres mode; clear startup failure
src/features/<feature>/
  <feature>.schema.ts                  # tables
  <feature>.repository.ts              # port + Record types (= $inferSelect) + shared comparators
  <feature>.repository.postgres.ts     # create<Feature>PostgresRepository(db) + seed<Feature>(db)
  __tests__/<feature>.repository.feature        # contract scenarios
  __tests__/<feature>.repository.contract.ts    # step definitions, parameterised by a repository factory
  __tests__/<feature>.repository.steps.ts       # bound to the mock (default suite)
  __tests__/<feature>.repository.db.steps.ts    # bound to Postgres (test:db)
test/support/database.ts               # throwaway DB lifecycle, per-scenario reset, current test database
test/support/test-app.ts               # createTestContext uses Postgres when a test database is active
```

Features with tables: engines, languages, content-items (items, version counters, upload claims), manifests, users,
mcp-tokens, publishing, session, previews. `health` has none.

**Structure Decision**: single project, the existing feature-driven layout; the new files follow the
`<feature>.repository.mock.ts` naming with `.postgres.ts`.

## Design notes

- **Factory wiring**: `createRepositories(source, { db, overrides })`. `postgres` without `db` is a programming error
  (throws). `server.ts` creates the database only in postgres mode and closes nothing else differently.
- **Readiness**: `AppDeps.readiness.checks` (optional) is merged after `objectStore`, so mock mode is byte-identical.
- **Upload claim**: `INSERT ... ON CONFLICT (key) DO UPDATE SET owner, claimed_at, item_id = null, fingerprint =
  null WHERE upload_claims.item_id IS NULL AND upload_claims.claimed_at <= $now - 15 min RETURNING key`; no row →
  read the claim: done → `done`, otherwise `pending`; vanished in between → retry once.
- **Version counter**: `INSERT INTO content_item_versions VALUES (key, max_existing + 1) ON CONFLICT DO UPDATE SET
  last_version = greatest(content_item_versions.last_version, max_existing) + 1 RETURNING last_version`, where
  `max_existing` is a sub-select over `content_items`.
- **Empty patches**: `update(id, {})` reads the row instead of issuing an empty `UPDATE`.
- **Insert semantics**: where the mock's `insert` is `Map.set` (content items, manifests, MCP tokens, sessions,
  previews), the Postgres insert replaces an existing row with the same key and keeps its `seq`.
- **Sessions**: stored like the mock's, with no expiry. In postgres mode they therefore survive restarts and last
  until sign-out; idle and absolute limits are B-LATER-2 (spec Assumptions, research R15).
- **Test database**: global setup creates `cms_test_<hex>` from `DATABASE_URL` (local only), migrates it and exposes
  its URL to workers; each test file opens one pool; each scenario truncates every table (`RESTART IDENTITY`) and
  reseeds. Teardown drops the database (`WITH (FORCE)`).

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| New runtime dependencies `drizzle-orm`, `pg` (VII: each needs a reason) | Constitution V names them for real persistence | Hand-written SQL on `pg` alone loses inferred types (II) and generated migrations (V) |
| Default coverage gate excludes `*.repository.postgres.ts` and `src/shared/db/**`; `test:db` gates them at 80% instead (III: one global gate) | The default suite runs without a database (CI), so it cannot execute that code | Counting it in the default gate would fail it for code that is tested, just elsewhere |
| `seq` columns not present in the mock records | Reproduce the mock's insertion-order tie-breaking exactly (FR-003) | Changing the mocks' ordering changes existing API behaviour |
