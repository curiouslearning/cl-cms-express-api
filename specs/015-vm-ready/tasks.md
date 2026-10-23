# Tasks: Ready for the single-VM test stack

**Input**: [spec.md](spec.md), [plan.md](plan.md), [contracts/vm-stack.md](contracts/vm-stack.md)

One commit per task; typecheck, lint, test:coverage, build and test:db pass before each.

- [X] T001 [US1] Ship the migrations and a built db CLI in the production image.
  - **Red first**: `container.service.feature`: Vite builds `server` and `db` entries; the runtime stage copies `dist`
    and `drizzle` from the build stage and only the package manifests from the repository; the build stage copies
    `scripts/db.ts` and `drizzle`. `local.service.feature`: `postgres://cms:pw@postgres:5432/cms` is not local.
  - **Change**: `vite.config.ts`, `Dockerfile`; README / `docs/deploy.md` name the command. Verified by running the
    built `node dist/db.js migrate` against a scratch local database, and `node dist/db.js seed` against host
    `postgres` being refused.

- [X] T002 [US3] Read the database password from `DATABASE_PASSWORD_FILE`.
  - **Red first**: `env.feature`: the file's password (trailing newline dropped, special characters kept) reaches the
    URL settings; a missing or empty file, a URL that already has a password, and the file with
    `CLOUD_SQL_CONNECTION_NAME` are refused, naming the variable and never the password; `loadDatabaseConfig` (db
    scripts) reads it too. `env-docs`, `deploy-env` lists stay in step.
  - **Change**: `src/config/env.ts`, `.env.example`, `env.README.md`, `check-deploy-env.sh` `allowed_keys`.

- [X] T003 [US2] A committed example env for the VM layout, validated.
  - **Red first**: `vm-env.service.feature`: `deploy/test-vm.env.example` has only `KEY=value` lines and comments, only
    variables the API reads, no secret values, and loads through `loadEnv` with the values of the layout.
    `cors-and-security.api.feature`: without `CORS_ORIGINS`, a same-origin sign-in POST (its own `Origin`) succeeds.
  - **Add**: `deploy/test-vm.env.example`; `docs/deploy.md` "Single VM (test)".

## QA round 2 (on 013 @ e68a9ad, folded into 015)

- [X] T004 [US1] Mark deployed databases and refuse seed, reset and FTM content on a marked one.
  - **Why**: an SSH tunnel (`ssh -L 5433:localhost:5432 vm`, `DATABASE_URL=postgres://cms:<pw>@127.0.0.1:5433/cms`)
    looks local, has no IAM-shaped user and no `cloudsqlsuperuser`, so `db:reset` would drop the test database.
  - **Marker**: a one-row table `cms_deployment.marker (deployment)` in its own schema, written by `db:migrate` and at
    start-up when `CMS_DEPLOYMENT` is set. Not `ALTER DATABASE … SET cms.deployment`: Postgres 15+ lets only superusers
    set a custom setting that way (checked on the local PG16: "permission denied to set parameter"), and neither Cloud SQL
    nor local roles are superusers. The table needs only the database owner's rights, sits outside the `public` and
    `drizzle` schemas that `db:reset` drops, is not managed by drizzle-kit, and survives a dump and restore.
  - **Red first**: `cli.service.feature`: a local-only command on a database whose marker is set (stubbed) is refused
    before it runs; `db:migrate` under `CMS_DEPLOYMENT=test` marks the database (stubbed). `startup.service.feature`:
    start-up marks the database when `CMS_DEPLOYMENT` is set, not otherwise, and a failed mark is a warning.
    `scripts.db.feature` (Postgres): an unmarked scratch database → `db:seed` runs; marked → `db:seed` and `db:reset`
    refused through a tunnel-shaped `127.0.0.1` URL, the data untouched; `db:migrate` with `CMS_DEPLOYMENT=test` marks
    it. The `cloudsqlsuperuser` check stays.
  - **Change**: `src/shared/db/deployment.ts` (`markDeployment`, `deploymentOf`), `cli.ts`, `startup.ts`, `server.ts`,
    `env.README.md`.

- [X] T005 Describe the VM container target in the database docs; keep Cloud SQL as a parked option.
  - **Change**: `docs/deploy.md` "Database", `env.README.md` "Migrating …", the `PG_POOL_MAX` comment in
    `deploy/test.env.yaml`.

- [X] T006 [US4] Test that the server wires the database close into shutdown.
  - **Red first**: `client.service.feature`: `closeDatabase(handle)` closes the handle, and `null` resolves;
    `container.service.feature` (static): `src/server.ts` passes `close: closeDatabase(database)` to `createShutdown`.

- [X] T007 [US1] Do not retry pool exhaustion; log it distinctly.
  - **Red first**: `client.db.feature`: with a pool of 1 held by a slow query, a second query fails with pg-pool's
    "timeout exceeded when trying to connect" after one socket, logging `database pool exhausted`, not a retry.

- [X] T008 Surface a connect timeout's reason in the one-line start-up hint.
  - **Red first**: `startup.service.feature`: a query error wrapping "timeout exceeded when trying to connect" or
    "Connection terminated due to connection timeout" explains a timeout and quotes pg's message.

## QA round 1 on 015 (@ 183ba6d)

- [X] T009 [US3] A malformed `DATABASE_URL` next to `DATABASE_PASSWORD_FILE` is a configuration issue naming `DATABASE_URL`.
  - **Red first**: `env.feature`: `postgres://cms@ho st:5432/cms` with the password file fails naming `DATABASE_URL`
    (not a bare "Invalid URL"), and never the password.
  - **Change**: `src/config/env.ts` (`withPasswordFile`).

- [X] T010 [US3] The wrong-password hint names `DATABASE_PASSWORD_FILE` when the password came from the file.
  - **Red first**: `startup.service.feature`: 28P01 on a URL target whose password came from the file names
    `DATABASE_PASSWORD_FILE`, not `DATABASE_URL`; without the file it still names `DATABASE_URL`.
  - **Change**: the URL config carries `passwordFile`; `src/shared/db/startup.ts`.

- [X] T011 Docs: the stack's Postgres allows 30 connections, not the default 100.
  - **Change**: `contracts/vm-stack.md` (`PG_POOL_MAX` row), `deploy/test-vm.env.example`, `plan.md` gates line.

- [X] T012 [US1] Cover the marker's remaining paths.
  - **Red first**: `scripts.db.feature`: `seed:ftm` on a marked database through a tunnel-shaped URL is refused, the
    database and the object store untouched. `cli.service.feature` (stubbed): `migrate` under `CMS_DEPLOYMENT=test` runs
    the migrations, then marks with "test"; under `" test"` it is refused naming `CMS_DEPLOYMENT` before any migration
    runs (as the API refuses it at start-up). `container.service.feature` (static): `src/server.ts` calls
    `markDatabaseDeployment` with `deployment: env.CMS_DEPLOYMENT`.
  - **Change**: `src/shared/db/cli.ts` (`migrateCommand({ migrate, mark })`, the whitespace check).

- [X] T013 [US1] Marking tolerates a concurrent mark (migrate and API start-up at once).
  - **Red first**: `scripts.db.feature` (Postgres): on a database without the marker schema, several concurrent
    `markDeployment` calls from separate pools all succeed and leave one row.
  - **Change**: `src/shared/db/deployment.ts`: the create-if-not-exists and upsert run in one transaction behind a
    transaction-scoped advisory lock, so concurrent `create … if not exists` cannot hit a duplicate-key error.

- [X] T014 Investigate the `test:db` flake in `cors-and-security.api` and `session.firebase.api` (42–48 s suites,
  6 failures once, pass on rerun). Fix the cause if it is a real timeout or ordering issue; no blanket timeouts or
  retries.
  - **Found** (no code change): the failing run kept only the summary (`6 failed`), not the failure blocks, so the
    cause is not proven. It ran 16:35:23–16:40:19 UTC on 2026-10-21; the `cl-cms-local` compose stack (Postgres
    initdb, API, web, Caddy) was created and started on the same Docker host at 16:36:06–16:36:25, inside that window.
    Not reproduced in 8 runs: the full `test:db` alone, two `test:db` runs plus the unit suite at once, and the two
    suites (and the full run) under 48 busy CPU threads and under fsync-heavy disk writes. Under the CPU load the
    suites slowed to the failing run's durations (`session.firebase` 45–46 s) and still passed, with the slowest
    scenario at 2.8 s against Jest's 5 s default. No shared state was found between them and earlier files: each run
    has its own throwaway database, the rate limiter takes the test clock, the Firebase verifier the fixed
    `FIREBASE_TEST_NOW`, and no write is fire-and-forget. Most likely a scenario passed Jest's 5 s timeout while
    the stack started; raising timeouts would hide that, so nothing was changed. If it recurs, keep the full log
    (the `●` blocks) to see which step timed out.
