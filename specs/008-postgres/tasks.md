# Tasks: Local PostgreSQL data source

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/local-database.md](contracts/local-database.md), [quickstart.md](quickstart.md)

One commit per task (constitution VIII). `npm run typecheck`, `npm run lint` and `npm run test:coverage` pass before
each commit, and from T001 on `npm run test:db` passes too against the local Postgres. Scenarios are written first and
seen to fail (Red) inside each task. Tasks are ordered by layer: infrastructure, then per feature schema + migration +
repository, then wiring, scripts, API-level verification and docs.

Every repository task (T002–T011) delivers, for its feature:
- `<feature>.schema.ts` (tables per data-model.md), exported from `index.ts` and added to `src/shared/db/schema.ts`;
- a migration generated with `npm run db:generate -- --name <feature>` (never edited afterwards);
- the `<X>Record` types switched to `$inferSelect` (minus `seq`) in `<feature>.repository.ts`, and the mock's sort
  comparators moved there so both implementations share them;
- `<feature>.repository.postgres.ts`: `create<Feature>PostgresRepository(db)` and `seed<Feature>(db)` (registered
  in `src/shared/db/seed.ts`), exported from `index.ts`;
- `__tests__/<feature>.repository.feature` (contract scenarios), its step module, and two bindings: the mock
  (`.repository.steps.ts`, default suite) and Postgres (`.repository.db.steps.ts`, `test:db`).

## Phase 1: Infrastructure

- [X] T001 [US1, US4] Database foundation, test infrastructure and the reworked guard.
  - **Red first**: `src/shared/runtime/__tests__/no-database.service.feature` becomes
    `data-source.service.feature`: no SQLite package; learners stay removed (contract, routes, folder); an app
    built in mock mode with database variables set ignores them and becomes ready with the object store alone.
    `src/shared/db/__tests__/local.service.feature`: local URLs accepted (`localhost`, `127.0.0.1`, `::1`), others
    and Cloud SQL socket URLs refused. `src/shared/db/__tests__/client.db.feature`: `ping` succeeds against the test
    database and fails against a closed port; a dropped connection is logged by the pool's error listener, not
    thrown.
  - **Add**: pinned `drizzle-orm`, `pg`, `drizzle-kit`, `@types/pg`; `drizzle.config.ts`; `src/shared/db/client.ts`,
    `schema.ts` (empty aggregator), `local.ts`; `jest.db.config.ts` + `test/support/database.ts` (create/drop a
    throwaway database; global setup refuses non-local URLs); `jest.config.ts` ignores `*.db.steps.ts` and excludes
    postgres-only files from coverage; scripts `db:generate`, `test:db`.
  - **Done.** Red: `test:db` global setup failed (no `src/shared/db/local.ts`); the renamed guard failed on the
    installed drizzle packages before its rewrite. Green: default 641/641, `test:db` 20/20 (db coverage 96.8/95/100/100).
    The throwaway database is dropped after the run.

## Phase 2: Repositories (one feature per task)

- [X] T002 [US1] engines: `engines`, `cores`, `engine_slugs`, `core_slugs`; the first migration; `src/shared/db/migrate.ts`
  (`runMigrations`); `src/shared/db/seed.ts` (`seedDatabase`); per-scenario truncate + seed in
  `test/support/database.ts`. Contract: list order by slug, find, orientation update, upsert engine/core (replace,
  core moves to the end of its slug ties), reservations (first wins; concurrent reservations of one slug: exactly one
  succeeds), per-engine filters.
  - **Done.** Red: the mock binding failed 3/9 until the contract stopped using `instanceof Date` (the mock's
    `structuredClone` builds Dates in another realm under Jest); the Postgres binding failed to load (no
    repository). Green: 9/9 on both. Shared helpers `src/shared/db/columns.ts` (`instant`) and `rows.ts`
    (`single`, `insertMissing`). Migration `drizzle/0000_engines.sql`.
- [X] T003 [US1] languages: `languages`. Contract: sorted by code, insert refuses a taken code (also concurrently),
  update (patch and empty patch), unknown code, delete.
  - **Done.** Red: Postgres binding failed to load (no repository). Green: 6/6 on both. Migration
    `drizzle/0001_languages.sql`.
- [X] T004 [US1] users: `users`. Contract: sorted by email (locale-aware), lookups are case-insensitive, insert
  refuses a taken email, update, delete, reassign auto-add targets.
  - **Done.** Red: Postgres binding failed to load (no repository). Green: 7/7 on both. Migration
    `drizzle/0002_users.sql` (index on `auto_add_manifest`).
- [X] T005 [US1] mcp-tokens: `mcp_tokens`. Contract: ordered by owner then creation (ties: insertion order), owner
  filter, find by id and by hash, insert replaces the same id, delete, delete by owner returns the count.
  - **Done.** Red: Postgres binding failed to load (no repository). Green: 6/6 on both. Migration
    `drizzle/0003_mcp_tokens.sql` (indexes on `token_hash`, `owner_email`).
- [X] T006 [US1] manifests: `manifests`. Contract: ordered by type then name (locale-aware, e.g. `all-development`
  before `English`; ties: insertion order), entries round-trip exactly, insert, update (partial, entries, empty),
  delete.
  - **Done.** Red: Postgres binding failed to load (no repository). Green: 7/7 on both, including the key order
    of `entries` (`json` column). Migration `drizzle/0004_manifests.sql`.
- [X] T007 [US1] content-items: `content_items`, `content_item_versions`. Contract: newest first (ties: insertion
  order), each filter, find, update (patch, empty), delete by ids (unknown and duplicate ids), insert (replace keeps
  position), `nextVersion` (existing rows, remembered allocations, concurrent calls distinct).
  - **Done.** Red: Postgres binding failed to load (no repository). Green: 12/12 on both. `nextVersion` is one
    `INSERT ... ON CONFLICT DO UPDATE` on `content_item_versions`. Migration `drizzle/0005_content_items.sql`
    (index on the logical key; data-model.md updated to match).
- [X] T008 [US1] upload claims (content-items): `upload_claims`. Contract: claim/pending/done, stale takeover after
  15 minutes, never over a done claim, `holds`, `complete` only by the holder, `release` only by the holder, two
  concurrent claims: exactly one `claimed`.
  - **Done.** Red: Postgres binding failed to load (no repository). Green: 6/6 on both. `STALE_CLAIM_MS` moved
    to the port (`content-items.claims.repository.ts`). Migration `drizzle/0006_upload_claims.sql`.
- [X] T009 [US1] publishing: `publishing_state`; the mock's transition rules move to `publishing.transitions.ts`
  (shared). Contract: delivery state, rebuild while idle/running (coalesced), publish while idle/running, a missing
  state row is created from the default.
  - **Done.** Red: Postgres binding failed to load (no repository). Green: 9/9 on both; every publishing scenario
    still passes after the rules moved to `publishing.transitions.ts`. Migration `drizzle/0007_publishing.sql`
    (single row, `check (id = 1)`).
- [X] T010 [US1] session: `sessions`. Contract: insert, find, delete, unknown id.
  - **Done.** Red: Postgres binding failed to load (no repository). Green: 2/2 on both (plus replace on insert).
    Migration `drizzle/0008_sessions.sql`. Sessions start empty; nothing is seeded.
- [X] T011 [US1] previews: `previews`. Contract: insert, find before expiry, expired token not found and removed,
  zips round-trip.
  - **Done.** Red: Postgres binding failed to load (no repository). Green: 3/3 on both. Migration
    `drizzle/0009_previews.sql`. Previews start empty; nothing is seeded.

## Phase 3: Wiring

- [X] T012 [US1, US2] Select Postgres at startup.
  - **Red first**: `env.feature`: postgres mode reads the database variables with their defaults; a missing or
    non-postgres `DATABASE_URL` fails naming `DATABASE_URL` and `DATA_SOURCE=postgres`; invalid pool values fail
    naming the variable; mock mode ignores all of them. `env-docs.feature`: database variables are read and
    documented; `CLOUD_SQL_CONNECTION_NAME` stays planned. `deploy-env.service.feature`: pool variables allowed,
    `DATABASE_URL` refused as a secret. `src/shared/db/__tests__/startup.db.feature`: an unmigrated database and a
    closed port produce one-line hints.
  - **Change**: `DATA_SOURCES` gets `postgres`; `createPostgresRepositories(db)`; `createRepositories(source, { db,
    overrides })`; `server.ts` builds the database and logs startup failures with the hint; `.env.example`,
    `env.README.md` tables; `scripts/ci/check-deploy-env.sh`.
  - **Done.** Red: 18 scenarios failed (env, env-docs, deploy-env, registry, start-up hints). Green: default
    739/739, `test:db` 104/104. Also: `.env.example` uses `DATA_SOURCE=postgres` (the documented local setup); the
    env.README "Local Postgres" section replaces the Docker option with Laragon / portable binaries and already
    names the `db:*` scripts T014 adds; env-docs guards against Docker instructions and a Compose file. Checked by
    hand: `node dist/server.js` with `DATA_SOURCE=postgres` on the unmigrated `cms` database logs one line,
    "the database schema is missing; run \"npm run db:migrate\"", and exits 1.
- [X] T013 [US2] Readiness reports the database.
  - **Red first**: `health.feature`: with an extra `database` check, ready lists both, and a failing database check
    gives 503 without details while the object store stays `ok`; mock mode unchanged. `client.db.feature`: the
    readiness check against a stopped server fails within the timeout.
  - **Change**: `AppDeps.readiness.checks`; `server.ts` passes `database: ping`.
  - **Done.** Red: 2 health scenarios and the closed-port readiness scenario failed (extra checks were ignored).
    Green: default 741/741, `test:db` 105/105; mock-mode readiness is unchanged (`objectStore` only).

## Phase 4: Scripts and verification

- [X] T014 [US1, US3] `db:migrate`, `db:seed`, `db:reset`.
  - **Red first**: `src/shared/db/__tests__/scripts.db.feature`: migrate + seed on an empty database, a second
    run changes nothing (row counts and contents), reset after edits equals a fresh seed, seed and reset refuse a
    non-local URL, a missing `DATABASE_URL` is named.
  - **Add**: `src/shared/db/reset.ts`, `src/shared/db/cli.ts` (`runDbCommand`), `scripts/db.ts`; `tsconfig.json`
    includes `scripts`.
  - **Done.** Red: the suite failed to load (no `src/shared/db/cli.ts`). Green: `test:db` 113/113 (each scenario
    on its own scratch database); default 741/741. Smoke-tested the npm entries on a temporary database: migrate,
    seed, seed again, reset all exit 0; a non-local URL, a missing URL and a closed port exit 1 with one line.
- [X] T015 [US1, US4] The API scenarios run against Postgres in `test:db`.
  - `createTestContext` uses Postgres repositories (fresh truncate + seed per scenario) when a test database is
    active; `jest.db.config.ts` adds `*.api.steps.ts`. Every API scenario passes on both data sources.
  - **Done.** Red: 10 upload scenarios failed on Postgres with "invalid byte sequence for encoding UTF8: 0x00": the
    upload service scopes claim keys as `<uploader>\u0000<key>`, which Postgres text cannot store. Fix inside the
    Postgres claims repository (escape `\` then NUL, one-to-one), with a new contract scenario for NUL keys and
    for a literal `\0` not colliding. Green: `test:db` 422/422 (every API scenario on Postgres), default 742/742.

## Phase 5: Documentation and acceptance

- [X] T016 [US1–US4] Docs: README (local setup, scripts), `env.README.md` (local Postgres on Laragon / portable
  binaries, no Docker), `CLAUDE.md` (database commands, the Postgres files of a feature), constitution 1.3.0
  (Technology Stack row, Principle V present tense, Sync Impact Report).
  - **Done.** README (getting started on Postgres, scripts table, health, data sources, schema changes, layout),
    CLAUDE.md (commands, data, the Postgres files of a feature), constitution 1.2.1 → 1.3.0 (I, II, III, V, stack row).
    env.README was updated in T012. Also replaces a NUL byte that T015 wrote into this file by mistake with the
    text `\u0000`. Gates: default 742/742, `test:db` 422/422.
  - Note: commit 2395541 ("replace a stray NUL byte in the T016 note") also belongs to T016.
- [X] T017 [US1–US4] Acceptance run: AC1–AC6 from a clean `cms` database, recorded in `quickstart.md`.
  - **Done.** AC1–AC6 all PASS; results in `quickstart.md`.

## Phase 6: QA follow-ups

- [X] T018 [US2] Invalid configuration at server start-up: one line, no stack trace, exit 1.
  - **Red first**: `env.feature`: for a missing `DATABASE_URL` in Postgres mode, an invalid `PORT`, `LOG_LEVEL`,
    `DATA_SOURCE` and production without `ALLOW_MOCK_AUTH`, the server logs one `start-up failed` line naming the
    variable (only an `err` field, no stack) and exits 1; a valid configuration logs nothing and does not exit.
  - **Change**: `loadEnvOrExit` in `src/config/env.ts`; `server.ts` uses it with an error-level logger (LOG_LEVEL
    itself may be the invalid variable).
  - **Done.** Red: the 6 new scenarios failed (`loadEnvOrExit` did not exist). Green: default 748/748, `test:db`
    422/422. By hand: `env -u DATABASE_URL ENV_FILE=<nonexistent> DATA_SOURCE=postgres node dist/server.js` printed
    `Error: Invalid environment configuration` and a Node stack trace; now one JSON `start-up failed` line, exit 1.
- [X] T019 [US1] Record the session lifetime change as a known, accepted limitation.
  - In `postgres` mode sessions survive restarts and never expire on the server (they end on sign-out or
    `db:reset`); idle and absolute expiry are deferred to B-LATER-2. Recorded in `spec.md` (Assumptions),
    `research.md` (R15) and `plan.md` (Design notes). Docs only; no code change.
- [X] T020 [US1] Contract: a replaced manifest or MCP token keeps its list position on ties.
  - `manifests.repository.feature` and `mcp-tokens.repository.feature`: the tie scenarios now re-insert the first
    record (same sort keys) and expect the order unchanged and the record replaced. Content items already had this
    ("also when one is replaced"). Test-only; both implementations already pass (mock in the default suite,
    Postgres in `test:db`).
- [X] T021 [US2] Readiness recovers by itself when the database comes back (FR-010), automated.
  - **Red first**: `client.db.feature`: an app whose readiness pings the test database through a local TCP proxy is
    ready; the proxy drops every connection and refuses new ones → 503 with `database: failed`, `objectStore: ok`;
    the proxy forwards again → 200, both `ok`, with no restart. The proxy stands in for a stopped server, so the
    shared local Postgres keeps running.
  - **Done.** Red: the suite failed to load (no step definitions). Green: `client.db` 6/6 (three runs), `test:db`
    423/423, default 748/748. Test-only; no product code changed.
