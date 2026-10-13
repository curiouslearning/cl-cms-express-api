# Research: Local PostgreSQL data source

Each entry: Decision, Rationale, Alternatives considered.

## R1. Packages and versions

- **Decision**: `drizzle-orm@0.45.3` and `pg@8.23.0` (dependencies); `drizzle-kit@0.31.11` and `@types/pg@8.23.1`
  (devDependencies). All pinned exactly and released at least two weeks before 2026-10-13.
- **Rationale**: the constitution (V) and the task fix Drizzle + drizzle-kit on the pure-JavaScript `pg` driver.
  `pg` has no install script and `pg-native` is an optional peer that is not installed, so `npm ci` still needs no
  C++ tools. The install guard (`install.service.feature`) passes unchanged with these packages, and
  `npm audit --omit=dev` reports 0 vulnerabilities.
- **Alternatives**: `postgres` (porsager) driver: not what the constitution names. The newest patch releases
  (`drizzle-orm@0.45.4`, `pg@8.23.1`): younger than two weeks.

## R2. Where the schema lives, and the aggregator

- **Decision**: each feature declares its tables in `src/features/<feature>/<feature>.schema.ts` and re-exports them
  from its `index.ts`. `src/shared/db/schema.ts` re-exports every table from the features' public `index.ts` files.
  `drizzle.config.ts` points drizzle-kit at that aggregator.
- **Rationale**: constitution I/V ("one shared schema module for the client and drizzle-kit") and the architecture
  test, which rejects a shared file that re-exports a feature's internal file (`../../features/users/users.schema`)
  but allows the public `index.ts`. A spike confirmed drizzle-kit resolves the tsconfig `@/` aliases.
- **Alternatives**: a glob of `*.schema.ts` in `drizzle.config.ts`: works, but leaves the client and drizzle-kit with
  two different lists of tables.

## R3. Timestamps

- **Decision**: `timestamp with time zone`, precision 3, `mode: 'date'` for every date column.
- **Rationale**: the mock stores JavaScript `Date` values (UTC instants, millisecond precision). `timestamptz`
  stores the instant itself; drizzle's node-postgres session installs per-query type parsers, so a `Date` round-trips
  exactly whatever the server or session time zone is. Precision 3 matches JavaScript's milliseconds, so a value
  read back equals the value written. The POC's approach (`timestamp without time zone` plus
  `pg.defaults.parseInputDatesAsUTC = true` and a global `TIMESTAMP` type parser, `Curious-Learning-Deploy/server/db.ts:8-19`)
  mutates process-wide driver state, which constitution VII forbids ("no module-level mutable state"), and is only
  needed because of raw `pool.query` calls this API does not make.
- **Alternatives**: the POC's convention: rejected for the reason above. Default precision 6: values written by the
  app are milliseconds anyway, but precision 3 makes the contract explicit.

## R4. Ids

- **Decision**: ids stay application-generated (`crypto.randomUUID()`, and the fixtures' fixed UUID strings) and are
  stored in `text` primary keys, unchanged. No database default.
- **Rationale**: the task says to keep app-generated ids when the mock does. The mock compares ids as exact strings,
  and so does a `text` column; a `uuid` column would accept and normalise forms the mock treats as unknown (upper
  case, braces) and reject non-UUID strings the mock accepts. The POC also keys its tables with `varchar` ids. The API
  contract's id formats are unchanged.
- **Alternatives**: `uuid` columns with `gen_random_uuid()`: changes behaviour at the edges for no gain today.

## R5. Ordering identical to the mock

- **Decision**: Postgres repositories read rows in insertion order (a hidden `seq` column where ties are possible)
  and then sort with the same comparator functions the mocks use, moved next to each repository interface so both
  implementations share them. Tables whose sort keys are unique (engines, slug reservations, languages, users) need
  no `seq`.
- **Rationale**: the mocks sort with `String.prototype.localeCompare` (case-insensitive at the first level: e.g.
  `all-development` < `English`), which no Postgres collation reproduces exactly (C collation puts `E` before `a`;
  ICU and libc collations differ between machines). Ties (content items with the same `createdAt`, tokens of one
  owner created in the same millisecond, cores with the same slug in two engines, manifests with the same type and
  name) keep the mock's Map insertion order because JavaScript's sort is stable. `upsertCore` in the mock moves a
  replaced core to the end, which the Postgres version mirrors by giving it a new `seq`.
- **Alternatives**: `ORDER BY ... COLLATE`: platform-dependent, not identical. Adding a tie-breaker to the mocks:
  changes existing behaviour.

## R6. JSON columns

- **Decision**: `json` (not `jsonb`) for manifest entries, preview zips, publishing bucket info, pending reasons and
  last results.
- **Rationale**: `json` stores the text as given, so objects come back with the same key order the mock returns, and
  responses built from them are byte-for-byte the same. Nothing queries inside these values.
- **Alternatives**: `jsonb`: reorders keys; no indexing need justifies it.

## R7. Atomicity

- **Decision**: every "only if absent" write is one statement: `INSERT ... ON CONFLICT DO NOTHING RETURNING`
  (slug, language, allowlist reservations); version allocation is one `INSERT ... ON CONFLICT DO UPDATE` on a counter
  table that also considers existing rows; an upload claim is one `INSERT ... ON CONFLICT DO UPDATE ... WHERE` (stale
  and not done) followed by a read of the existing claim; publishing transitions run in a transaction with
  `SELECT ... FOR UPDATE` on the single state row.
- **Rationale**: the mocks are atomic because each call is synchronous; with a pool, two requests run concurrently,
  so each operation must be atomic in the database.
- **Alternatives**: advisory locks or serializable transactions everywhere: heavier, and retries would be needed.

## R8. Publishing state

- **Decision**: one row (`id = 1`) in `publishing_state`, with flat columns for scalars and dates and `json` for the
  bucket info, pending reasons and last results. The mock's transition rules (`requestRebuild`, `requestPublish`)
  move into `publishing.transitions.ts`, a pure module both repositories call. A missing row is created from the
  same default the mock uses (`publishingFixtures()`).
- **Rationale**: one source of truth for the transition rules guarantees identical behaviour; flat date columns keep
  `Date` values exact (dates inside JSON would come back as strings).
- **Alternatives**: the whole `DeliveryRecord` in one `json` column: loses `Date` types.

## R9. Seeding and reset

- **Decision**: each feature exports `seed<Feature>(db)` from its Postgres repository module, which inserts its
  fixtures with `ON CONFLICT DO NOTHING`. `src/shared/db/seed.ts` runs them all. `db:reset` drops the `public` and
  `drizzle` schemas, recreates `public`, migrates and seeds. Both refuse a `DATABASE_URL` whose host is not
  `localhost`, `127.0.0.1` or `::1`, or that carries a `host` query parameter (Cloud SQL socket form).
- **Rationale**: "do nothing on conflict" makes a second run a no-op and never overwrites a developer's edits.
  Dropping the schemas works for the database owner without superuser rights (Postgres 15+ makes the owner the
  owner of `public`) and removes anything the migrations created, including the migration journal.
- **Alternatives**: `TRUNCATE` + seed: leaves schema drift in place; `DROP DATABASE`: needs a connection to another
  database and fails while the API holds connections.

## R10. Testing against a real database

- **Decision**: a default Jest config that ignores `*.db.steps.ts` and keeps the mock everywhere, and
  `jest.db.config.ts` (`npm run test:db`) that runs `*.db.steps.ts` and every `*.api.steps.ts` against Postgres. Its
  global setup reads `DATABASE_URL` (environment or `.env`), refuses a non-local host, creates
  `cms_test_<random>`, migrates it, and its teardown drops it. Each scenario truncates every table and reseeds, so
  scenarios stay isolated. Repository contract scenarios live in `<feature>.repository.feature`; the mock binding is
  `<feature>.repository.steps.ts` (default suite), the Postgres binding `<feature>.repository.db.steps.ts`, and both
  share one step module.
- **Rationale**: constitution III wants API scenarios to run against a fresh, migrated test database once features
  have tables; running the existing API features against Postgres is also the strongest evidence for "same shapes as
  mock" (AC2). Gating by a separate config keeps CI database-free (AC4).
- **Alternatives**: `pg-mem`: another dependency, and not real Postgres. A schema per run instead of a database:
  the migrator records its journal in the fixed `drizzle` schema and the tables live in `public`, so two runs would
  share one journal; a database per run isolates everything.

## R11. Coverage

- **Decision**: the default coverage gate excludes `src/**/*.repository.postgres.ts` and `src/shared/db/**`, which
  need a database; `test:db` measures those files with the same 80% thresholds.
- **Rationale**: the default suite cannot execute database code, and counting it would push the global gate under 80%
  for code that is in fact tested. Each gate measures what its suite exercises.
- **Alternatives**: one combined gate: CI cannot run it.

## R12. Readiness and failures

- **Decision**: in postgres mode `buildCms` adds a `database` readiness check (`select 1` through the pool) next to
  `objectStore`; the existing 2-second per-check timeout applies. The pool has an `error` listener that logs, so an
  idle connection dropped by a stopped server never crashes the process. Startup errors in postgres mode are logged
  as one line with a hint (missing relation, code `42P01` → "run `npm run db:migrate`"; connection refused →
  "is Postgres running at <host>:<port>?") and the process exits 1.
- **Rationale**: FR-009 to FR-011. `pg.Pool` reconnects by itself once the server is back.

## R13. Deploy safety check

- **Decision**: `scripts/ci/check-deploy-env.sh` allows the three `PG_POOL_*` variables, and refuses `DATABASE_URL`
  with "is a secret; mount it from Secret Manager". The deploy-env test compares `allowed_keys` with `ENV_KEYS`
  minus `PORT`, `ENV_FILE` and `DATABASE_URL`.
- **Rationale**: the test forces the script to know every variable the API reads; `DATABASE_URL` holds a password and
  must never be committed in `deploy/*.env.yaml`. `.circleci/config.yml` is not touched.

## R14. Docker

- **Decision**: no Docker anything for local development; env.README drops the Docker option and describes Laragon
  (and the portable EDB binaries) only.
- **Rationale**: task constraint; AC6.

## R15. Session lifetime (known limitation)

- **Decision**: the Postgres sessions repository stores exactly what the mock stores (FR-003, FR-005) and adds no
  expiry column, timeout or cleanup job. The resulting behaviour change is accepted: in `postgres` mode sessions
  survive server restarts (with the mock a restart signs everyone out) and never expire on the server; a session ends
  only on sign-out or `db:reset`. Abandoned rows stay in `sessions`.
- **Rationale**: spec 002 already left mock sessions without idle or absolute timeouts and assigned real lifetimes
  (12 h idle / 7 d absolute) to B-LATER-2. Adding expiry here would change API behaviour (FR-015) and the mock in
  the same feature that only swaps storage. Only mock sign-in exists, and production stays inert until B-LATER-2
  (`docs/deploy.md`), so no deployed environment is exposed.
- **Follow-up (B-LATER-2)**: add `created_at` / `last_seen_at` checks for the idle and absolute limits to both
  repositories, delete expired rows, and set the cookie lifetime to match.
