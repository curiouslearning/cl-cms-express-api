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

## Results

Recorded by T017.
