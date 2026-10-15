# Contract: local database scripts, configuration and readiness

The HTTP contract (`docs/openapi.yaml`) does not change. `Readiness.checks` already allows any check name
(`additionalProperties`), so a `database` entry is within the documented shape. This file fixes the developer-facing
interfaces this feature adds.

## Configuration (`src/config/env.ts`)

| Variable | Read when | Required | Default | Rule |
|---|---|---|---|---|
| `DATA_SOURCE` | always | no | `mock` | `mock` \| `postgres` |
| `DATABASE_URL` | `DATA_SOURCE=postgres` | yes | — | `postgres://` or `postgresql://` URL |
| `PG_POOL_MAX` | `DATA_SOURCE=postgres` | no | `8` | integer ≥ 1 |
| `PG_POOL_IDLE_MS` | `DATA_SOURCE=postgres` | no | `30000` | integer ≥ 0 |
| `PG_POOL_CONNECT_TIMEOUT_MS` | `DATA_SOURCE=postgres` | no | `10000` | integer ≥ 1 |

- Missing `DATABASE_URL` in postgres mode: `loadEnv` throws `Invalid environment configuration:` followed by a line
  naming `DATABASE_URL` and "required when DATA_SOURCE=postgres".
- In mock mode the database variables are not validated and do not appear in the loaded configuration
  (`env.database === null`).
- `CLOUD_SQL_CONNECTION_NAME` stays a commented-out, planned variable.

## npm scripts

| Script | Does | Exit |
|---|---|---|
| `db:generate` | `drizzle-kit generate`: writes a new SQL migration under `drizzle/` from the schema code | 0 |
| `db:migrate` | applies pending migrations to `DATABASE_URL` | 0, or 1 with one-line reason |
| `db:seed` | inserts the fixtures, "do nothing on conflict"; refuses a non-local URL | 0, or 1 |
| `db:reset` | drops the `public` and `drizzle` schemas, recreates `public`, migrates, seeds; refuses a non-local URL | 0, or 1 |
| `test:db` | runs `*.db.steps.ts` and every `*.api.steps.ts` against a throwaway Postgres database, with coverage | Jest's |

The db scripts read `.env` (or `ENV_FILE`) like the server, need `DATABASE_URL` whatever `DATA_SOURCE` says, and
print one summary line on success (e.g. `db:seed: done (database cms on localhost:5432)`).

"Local" means the URL's host is `localhost`, `127.0.0.1` or `::1` (also `[::1]`) and it has no `host` query parameter.

## Readiness (`GET /health/ready`)

| Mode | 200 body | 503 when |
|---|---|---|
| `mock` | `{"status":"ready","checks":{"objectStore":"ok"}}` (unchanged) | object store fails, or draining |
| `postgres` | `{"status":"ready","checks":{"objectStore":"ok","database":"ok"}}` | either check fails (`"failed"`, no details) within 2 s, or draining |

## Deploy env files

`scripts/ci/check-deploy-env.sh` accepts `PG_POOL_MAX`, `PG_POOL_IDLE_MS`, `PG_POOL_CONNECT_TIMEOUT_MS`; it refuses
`DATABASE_URL` ("is a secret; mount it from Secret Manager, never in a deploy env file").
