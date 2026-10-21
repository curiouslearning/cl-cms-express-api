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

- [ ] T003 [US4] Run the db scripts through the same path.
  - **Red first**: `cli.service.feature`: `db:migrate` with Cloud SQL settings opens the database through the connector
    and reports "database cms on Cloud SQL instance …"; `db:seed`, `db:reset`, `db:seed:ftm` refuse a Cloud SQL target.
  - **Change**: `runDbCommand` uses `loadDatabaseConfig` (both targets) and `openDatabase` (connector injectable);
    `env.README.md` "Migrating the test database" (connector, or Auth Proxy with `--auto-iam-authn`).
