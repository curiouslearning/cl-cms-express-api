# Feature Specification: Ready for the single-VM test stack

**Feature Branch**: `015-vm-ready` (from `013-cloud-sql-connector` @ `e68a9ad`)
**Created**: 2026-10-21
**Status**: Ready for implementation
**Input**: The test CMS runs on one Compute Engine VM in `cl-cms-test` with Docker Compose: an edge Caddy (TLS for an
`sslip.io` host, `/api/*` → the API container), the SPA container, the API container and a Postgres 16 container on the
VM's persistent disk (not Cloud SQL). Uploads go to a GCS bucket with the VM's service account (ADC from the metadata
server). Sign-in is Firebase in `cl-cms-test`, no tenant. Same origin: the `__session` cookie, no CORS. Change only what
this needs.

## User Scenarios & Testing *(mandatory)*

### US1 - Migrations run from the production image (P1)

1. **Given** the production image and `DATABASE_URL` to the `postgres` service, **When** the operator runs
   `docker compose run --rm api node dist/db.js migrate`, **Then** the pending migrations are applied: the image holds
   the migrations (`drizzle/`) and a built CLI (`dist/db.js`), without dev dependencies (no `tsx`).
2. **Given** the same target, **When** `seed`, `reset` or `seed:ftm` is run, **Then** it is refused (`postgres` is not a
   local host); `migrate` is not.

### US2 - The VM layout's settings validate and load (P1)

1. A committed example env for the layout (`deploy/test-vm.env.example`, `KEY=value` for compose `env_file`, no secrets)
   loads through `loadEnv`: `NODE_ENV=production`, `DATA_SOURCE=postgres` with a `DATABASE_URL` to `postgres:5432`,
   `AUTH_PROVIDER=firebase` with `FIREBASE_*` and no tenant, `CMS_DEPLOYMENT=test`, `OBJECT_STORE_DRIVER=gcs` with
   `GCS_CMS_BUCKET` (ADC, no key file), `TRUST_PROXY=1` (Caddy), `PUBLIC_API_BASE=https://<host>`, `PG_POOL_MAX`, no
   `CORS_ORIGINS`.
2. Same-origin requests need no `CORS_ORIGINS`: a sign-in POST carrying the site's own `Origin` succeeds.

### US3 - The database password never sits in the environment (P1)

1. **Given** `DATABASE_URL=postgres://cms@postgres:5432/cms` (no password) and `DATABASE_PASSWORD_FILE` naming a file
   (a compose secret, e.g. `/run/secrets/postgres_password`), **Then** the password is read from the file (one trailing
   newline dropped), URL-encoded into the connection settings, and never logged; the server and `db:migrate` both use
   it.
2. Refused, naming the variable: a missing or empty file; a `DATABASE_URL` that already has a password; the file with
   the Cloud SQL connector settings.

### US4 - The container suits compose (P2, verify)

The image listens on `PORT` 3000, runs as `node` (uid 1000), exits cleanly on SIGTERM within `SHUTDOWN_TIMEOUT_MS`
(closing the database), and answers `/health/live` (process) and `/health/ready` (database and bucket reachable; 503
while draining).

## Requirements

- **FR-001**: Vite builds `dist/server.js` and `dist/db.js`; the runtime stage copies `dist/` and `drizzle/` only.
- **FR-002**: `DATABASE_PASSWORD_FILE` (optional, URL target only).
- **FR-003**: `deploy/test-vm.env.example` plus a test loading it; the contract for devops in `contracts/`.
- **FR-004**: `check-deploy-env.sh` is not run by the VM stack; it only learns the new variable name (its list must
  equal what the API reads).

## Assumptions

- Only a real `docker build` / `docker run` proves the image layout, file permissions, the healthcheck and signal
  handling end to end; here they are checked statically and by running the built `dist/` on the host.
