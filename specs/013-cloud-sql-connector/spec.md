# Feature Specification: Cloud SQL connector with IAM database authentication

**Feature Branch**: `013-cloud-sql-connector` (from `012-firebase-auth` tip `7edd61e`)
**Created**: 2026-10-21
**Status**: Ready for implementation
**Input**: The test environment's shared Cloud SQL Postgres 16 instance has IAM database authentication on,
`connector_enforcement=REQUIRED`, `ENCRYPTED_ONLY` and no authorized networks. The API must reach it through
`@google-cloud/cloud-sql-connector` with `authType: 'IAM'`, as its runtime service account, opt-in by environment.
Local development with `DATABASE_URL` (Laragon Postgres) keeps working unchanged. Names from the infra repo
(`cl-cms-infra-tofu`, `envs/test` output `cloud_run_env`): `CLOUD_SQL_CONNECTION_NAME`, `DB_IAM_USER`, `DB_NAME`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The deployed API uses Cloud SQL through the connector (Priority: P1)

**Acceptance Scenarios**:

1. **Given** `DATA_SOURCE=postgres`, `CLOUD_SQL_CONNECTION_NAME=project:region:instance`, `DB_IAM_USER` and `DB_NAME`,
   **When** the server starts, **Then** it asks the connector for connection options with that instance,
   `authType: 'IAM'` and `ipType` `PUBLIC` (or `CLOUD_SQL_IP_TYPE`), and opens its pool with those options, the IAM
   user and the database; no password, no `DATABASE_URL`.
2. Readiness (`select 1`) and every repository work through that pool; shutdown closes the pool and the connector.
3. **Given** the connector cannot get the instance (permissions, wrong name), **Then** start-up logs one
   `start-up failed` line naming the instance (no stack trace) and exits 1.

### User Story 2 - Local development is unchanged (Priority: P1)

1. **Given** `DATABASE_URL` and no `CLOUD_SQL_CONNECTION_NAME`, **Then** the pool connects with the URL exactly as before
   and the connector is never loaded.

### User Story 3 - Configuration fails fast (Priority: P1)

1. `CLOUD_SQL_CONNECTION_NAME` set → `DB_IAM_USER` and `DB_NAME` required; `DATABASE_URL` must be unset or empty (one
   way to connect, never two).
2. Invalid values are refused naming the variable: a connection name not shaped `project:region:instance`; an IAM user
   ending in `.gserviceaccount.com` (Cloud SQL's IAM user drops that suffix); a database name with other than
   letters, digits, `_` or `-`; an unknown `CLOUD_SQL_IP_TYPE` (`PUBLIC`, `PRIVATE`, `PSC`).
3. With `DATA_SOURCE=mock` none of them is read.
4. The variables are documented (`.env.example`, `env.README.md`) and allowed by the deploy safety check (none is a
   secret).

### User Story 4 - Migrations reach the test database (Priority: P2)

1. `npm run db:migrate` works through the connector with the same variables (Application Default Credentials of the
   operator, e.g. impersonating the runtime service account), or through the Cloud SQL Auth Proxy with
   `--auto-iam-authn` and a `DATABASE_URL` to `127.0.0.1` (documented).
2. `db:seed`, `db:reset` and `db:seed:ftm` refuse a Cloud SQL target (they only run against a local database).

## Requirements *(mandatory)*

- **FR-001**: `DatabaseConfig` is either a URL target or a Cloud SQL target, plus the pool settings.
- **FR-002**: `openDatabase(config, { connector? })` opens either; the connector is injected (tests use a fake, so no
  test reaches Google) and otherwise imported lazily.
- **FR-003**: The server and the db scripts use `openDatabase`.
- **FR-004**: Start-up and script error lines describe the target without credentials ("database cms on Cloud SQL
  instance p:r:i as user …").
- **FR-005**: The deploy check allows `CLOUD_SQL_CONNECTION_NAME`, `DB_IAM_USER`, `DB_NAME`, `CLOUD_SQL_IP_TYPE`.
- **FR-006**: No `DATABASE_URL` secret is needed in a deployed environment that uses the connector.

## Success Criteria

- **SC-001**: Every scenario passes in `npm test` with a fake connector; in `npm run test:db` the fake connector's
  stream reaches the local Postgres, proving the pool uses the connector's stream, user and database.
- **SC-002**: Gates green at every commit.

## Assumptions

- The runtime service account has `roles/cloudsql.client` and `roles/cloudsql.instanceUser` and is a Cloud SQL IAM
  user (infra's job). Schema privileges for that user are granted by infra / the migration operator.
- Migrations are not run automatically at start-up (unchanged).
