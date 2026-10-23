# Tasks: Cloud SQL connector with IAM database authentication

**Input**: [spec.md](spec.md), [plan.md](plan.md)

One commit per task (constitution VIII). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80 %),
`npm run test:db` and `npm run build` pass before each commit. Red first inside each task.

- [X] T001 [US1, US2] Open the database through the Cloud SQL connector (IAM) or a URL.
  - **Red first**: `client.service.feature`: a Cloud SQL target asks the fake connector for the instance with
    `authType: 'IAM'` and the IP type, once; closing closes the pool and the connector; a failing `getOptions` rejects
    with a message naming the instance; a URL target never creates a connector. `client.db.feature`: through a fake
    connector whose stream reaches the local Postgres, `select current_user, current_database()` answers the IAM user
    and the database given.
  - **Add**: `DatabaseConfig` union, `CloudSqlConnector` port, `openDatabase` (`src/shared/db/client.ts`), lazy import
    of `Connector`; dependency `@google-cloud/cloud-sql-connector` 1.12.0; `protobufjs` on the install allow-list.

- [X] T002 [US1, US3] Configure the Cloud SQL target from the environment and use it in the server.
  - **Red first**: `env.feature`: the Cloud SQL settings are read (IP type default `PUBLIC`), each missing or invalid
    one fails naming it, `DATABASE_URL` together with `CLOUD_SQL_CONNECTION_NAME` is refused, mock mode reads none.
    `startup.service.feature`: errors on a Cloud SQL target name the instance and user, never a URL. `env-docs`: the
    variables are read and documented; `deploy-env`: allowed in a deploy env file.
  - **Change**: `src/config/env.ts`, `src/server.ts` (`await openDatabase`), `describeDatabaseError` takes the config,
    `.env.example`, `env.README.md`, `docs/deploy.md`, `check-deploy-env.sh` `allowed_keys`.

- [X] T003 [US4] Run the db scripts through the same path.
  - **Red first**: `cli.service.feature`: `db:migrate` with Cloud SQL settings opens the database through the connector
    and reports "database cms on Cloud SQL instance …"; `db:seed`, `db:reset`, `db:seed:ftm` refuse a Cloud SQL target.
  - **Change**: `runDbCommand` uses `loadDatabaseConfig` (both targets) and `openDatabase` (connector injectable);
    `env.README.md` "Migrating the test database" (connector, or Auth Proxy with `--auto-iam-authn`).

## QA round 1

Policy (orchestrator): deployed and shared databases get migrations only (`db:migrate`) plus the M23 admin seed the API
runs at start-up under `CMS_DEPLOYMENT=test`. `db:seed`, `db:reset` and `db:seed:ftm` are refused against any Cloud SQL
target, through the connector or a proxy, on any port.

- [X] T004 [US1] Shutdown closes the database pool and the Cloud SQL connector.
  - **Red first**: `shutdown.service.feature`: after the server closes, the close step runs and is awaited before the
    exit; a close that fails exits 1; a close that hangs is cut by the shutdown timeout (exit 1).
  - **Change**: `createShutdown({ close })` in `src/shared/runtime/shutdown.ts`; `src/server.ts` passes
    `database.close`.

- [X] T005 [US4] Refuse fixtures, reset and FTM content on Cloud SQL, however it is reached.
  - **Red first**: `cli.service.feature`: before connecting, a URL whose user contains `@` or ends in `.iam` (e.g.
    `postgresql://cl-cms-api-runtime%40cl-cms-test.iam@127.0.0.1:5434/cms`) is refused for `db:seed`, `db:reset`,
    `db:seed:ftm` and `db:migrate` still runs; after connecting and before any write, a database that has the role
    `cloudsqlsuperuser` (stubbed detection; e.g. `postgres@127.0.0.1:5434` through a proxy) is refused and the command
    does not run. `client.db.feature`: the local test database is not detected as Cloud SQL.
  - **Change**: `isCloudSqlDatabase(db)` (`client.ts`), pre- and post-connect guards in `runDbCommand`
    (`cli.ts`, detection injectable), `local.ts`; `env.README.md`.

- [X] T006 [US4] A real-environment choice of how to connect wins over `.env`; non-destructive credentials for migrating.
  - **Red first**: `env-file.service.feature`: with `CLOUD_SQL_CONNECTION_NAME` in the real environment, the file's
    `DATABASE_URL` is not loaded (and the other way round, the file's Cloud SQL settings yield to a real
    `DATABASE_URL`); other file values still load.
  - **Change**: `loadEnvFile` (`src/shared/runtime/env-file.ts`); `env.README.md` PowerShell and bash commands, and
    credentials in a separate gcloud config (`CLOUDSDK_CONFIG` + `GOOGLE_APPLICATION_CREDENTIALS`) so the operator's
    ADC (OpenTofu) is untouched, plus how to restore it.

- [X] T007 [US1] A small pool for the shared test instance.
  - **Red first**: `deploy-env.service.feature`: the test settings read `PG_POOL_MAX` 3.
  - **Change**: `deploy/test.env.yaml` `PG_POOL_MAX: "3"`; the connection arithmetic in `docs/deploy.md` and
    `env.README.md`.

- [X] T008 [US1] Retry a failed Cloud SQL connection once.
  - **Red first**: `client.service.feature`: when every socket fails, a query tries exactly twice and then fails;
    a URL target tries once. `client.db.feature`: a first failing socket and a working second one answer the query.
  - **Change**: `openDatabase` wraps the Cloud SQL pool's `connect` with one retry (logged); `docs/deploy.md` on CPU
    throttling and `--no-cpu-throttling`.

- [X] T009 Restore the formatting of `install.service.steps.ts` (`'unrs-resolver':` entry).

## Deploy runbook F1 (ai-workspaces/cms-test-deploy-runbook.md §F1)

Test deploys put the SPA on Firebase Hosting with a rewrite `/api/** → Cloud Run cl-cms-api` (same origin). Hosting
forwards only a cookie named `__session` to Cloud Run.

- [X] T010 Name the session cookie `__session` and never let a cache keep session-dependent `/api` answers.
  - **Red first**: `session.api.feature`: the cookie set on sign-in is `__session` (httpOnly, SameSite=Lax, path `/`)
    and a request carrying `__session` is signed in, while one carrying only the old `cl_cms_session` is anonymous.
    `cors-and-security.api.feature`: `GET /api/me` (signed in and out), sign-in, sign-out, a signed-in read, a 401 and
    an unknown `/api` path answer `Cache-Control: private, no-store`; the public audio path keeps `no-cache`, a public
    content its own header, and `/health` gets none of it.
  - **Change**: `SESSION_COOKIE = '__session'` (`session.strategy.ts`); a default `Cache-Control: private, no-store`
    for `/api` responses outside `anyOrigin` and `cacheControl` mounts (`src/app.ts`; routes that set their own header
    keep it); `docs/openapi.yaml`, `env.README.md`. Spec 012's cookie name is updated in its own docs commit.
