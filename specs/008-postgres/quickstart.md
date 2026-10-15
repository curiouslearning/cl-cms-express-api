# Quickstart: Local PostgreSQL data source

## Prerequisites

- PostgreSQL 16 on `localhost:5432` (Laragon: Menu → PostgreSQL → Start; binaries under
  `<laragon>\bin\postgresql\pgsql-16.*\bin`). No Docker.
- A role and database `cms` (password `cms`); the role may create databases (for `npm run test:db`):

  ```sh
  psql -U postgres -c "CREATE ROLE cms LOGIN PASSWORD 'cms' CREATEDB" -c "CREATE DATABASE cms OWNER cms"
  ```

## Run the API on Postgres

```sh
cp .env.example .env          # DATA_SOURCE=postgres, DATABASE_URL=postgres://cms:cms@localhost:5432/cms
npm run db:migrate
npm run db:seed
npm run dev
curl http://localhost:3000/health/ready   # {"status":"ready","checks":{"objectStore":"ok","database":"ok"}}
```

`npm run db:reset` returns the database to the freshly seeded state. Set `DATA_SOURCE=mock` to run without a database.

## Verify (acceptance criteria)

| AC | Check |
|---|---|
| AC1 | Empty `cms` database → `db:migrate && db:seed` succeed; run both again → row counts and a full dump are unchanged |
| AC2 | `DATA_SOURCE=postgres` → server starts, `/health/ready` 200 with `database: ok`; `test:db` runs every API scenario on Postgres; a write survives a restart |
| AC3 | Edit data, `db:reset` → dump equals the fresh-seed dump |
| AC4 | Postgres unreachable → `typecheck`, `lint`, `test:coverage`, `build` pass; `test:db` passes against the local server |
| AC5 | Stop Postgres → `/health/ready` 503 with `database: failed`; no `DATABASE_URL` in postgres mode → start-up fails naming it |
| AC6 | No Docker reference in local setup; `git diff` shows `docs/openapi.yaml` unchanged |

## Results (T017, 2026-10-13, Windows 11, Laragon PostgreSQL 16.15 on localhost:5432, Node 22.23.2)

| AC | Result | Evidence |
|---|---|---|
| AC1 | PASS | `cms` had 0 tables. `db:migrate && db:seed`: 14 tables, 10 migrations, fixture rows (engines 2, cores 2, engine_slugs 3, core_slugs 2, languages 5, users 3, mcp_tokens 2, manifests 4, content_items 13, publishing_state 1; the rest 0). Running both again: per-table checksums (md5 of every row's JSON, ordered) identical. |
| AC2 | PASS | `DATA_SOURCE=postgres` in `.env`: `GET /health/ready` → 200 `{"status":"ready","checks":{"objectStore":"ok","database":"ok"}}`. A mock server and a Postgres server side by side, signed in as admin: 25/25 GET endpoints (users, engines, cores, slugs, languages, content items incl. filter/superseded/detail/icon bytes, manifests, publishing, changes, MCP tokens, a 404) return identical status and body. `test:db` runs every API scenario on Postgres: 422/422. A reserved engine slug and an orientation change made through the API were still there after the server was stopped and started again, and so was the session (same cookie still signed in). |
| AC3 | PASS | After those writes (engine_slugs 4 rows, engines and sessions changed), `npm run db:reset` (with the server still running) → checksums identical to the fresh AC1 seed; readiness stays 200. |
| AC4 | PASS | With no `.env` and `DATABASE_URL`, `PGHOST`, `PGPORT` pointing at a closed port: `jest --coverage` 742/742 (57 suites; 97.0% statements, 89.3% branches); `typecheck`, `lint`, `build` pass. The default config ignores `*.db.steps.ts`. `npm run test:db` against the local server: 422/422, Postgres-only code 99.4 / 96.9 / 100 / 99.7 % coverage. |
| AC5 | PASS | On a throwaway Postgres instance (initdb in a scratch folder, port 5499; the user's server was not touched): API ready 200 → `pg_ctl stop` → `/health/ready` 503 `{"status":"not-ready","checks":{"objectStore":"ok","database":"failed"}}`, `/health/live` 200, a data request 500 (standard envelope), the process kept running and logged "idle database connection failed" → `pg_ctl start` → ready 200 again without a restart. `DATA_SOURCE=postgres` with no `DATABASE_URL` → exit 1 with "Invalid environment configuration: ✖ required when DATA_SOURCE=postgres, and by the db:* scripts → at DATABASE_URL". |
| AC6 | PASS | No Compose file; every Docker mention added by this branch says "no Docker"; `git diff 441ad40 HEAD -- docs/openapi.yaml` and `-- .circleci` are empty. |

After the run the local `cms` database is migrated and freshly seeded, and the local `.env` (not committed) has
`DATA_SOURCE=postgres` and `DATABASE_URL=postgres://cms:cms@localhost:5432/cms`.
