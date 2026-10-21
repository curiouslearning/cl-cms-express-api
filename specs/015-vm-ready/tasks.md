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

- [ ] T004 [US1] Mark deployed databases and refuse seed, reset and FTM content on a marked one.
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

- [ ] T005 Describe the VM container target in the database docs; keep Cloud SQL as a parked option.
  - **Change**: `docs/deploy.md` "Database", `env.README.md` "Migrating …", the `PG_POOL_MAX` comment in
    `deploy/test.env.yaml`.

- [ ] T006 [US4] Test that the server wires the database close into shutdown.
  - **Red first**: `client.service.feature`: `closeDatabase(handle)` closes the handle, and `null` resolves;
    `container.service.feature` (static): `src/server.ts` passes `close: closeDatabase(database)` to `createShutdown`.

- [ ] T007 [US1] Do not retry pool exhaustion; log it distinctly.
  - **Red first**: `client.db.feature`: with a pool of 1 held by a slow query, a second query fails with pg-pool's
    "timeout exceeded when trying to connect" after one socket, logging `database pool exhausted`, not a retry.

- [ ] T008 Surface a connect timeout's reason in the one-line start-up hint.
  - **Red first**: `startup.service.feature`: a query error wrapping "timeout exceeded when trying to connect" or
    "Connection terminated due to connection timeout" explains a timeout and quotes pg's message.
