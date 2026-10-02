# Data model: Production hardening (004)

No persisted data changes. New shapes:

## Log record (stdout, one JSON object per line)

| Field | Type | Notes |
|---|---|---|
| time | ISO string | |
| level | `debug` \| `info` \| `warn` \| `error` | |
| msg | string | e.g. `request completed`, `unexpected error`, `server listening` |
| reqId | string | request lines and errors |
| method, path, status, ms | string, string, number, number | `path` has no query string; preview tokens are redacted |
| user, credential | string \| null | email and `session` \| `bearer`, when authenticated |
| err | `{ name, message, stack? }` | errors; `stack` only at `debug` |

Every string is passed through `redact()` (raw `crmcp_…` tokens and preview tokens).

## Health responses

- `GET /health`, `GET /health/live` → 200 `{ status: 'ok', uptime: number }`
- `GET /health/ready` → 200 `{ status: 'ready', checks: { database: 'ok', objectStore: 'ok' } }`, or 503
  `{ status: 'not-ready', checks: { …: 'ok' | 'failed' } }`, or 503 `{ status: 'draining' }`

## Rate limit headers

`RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds until the window resets); on 429, also
`Retry-After` (seconds). Error code: `TOO_MANY_REQUESTS`.

## Environment variables read (after 004)

| Variable | Default | Notes |
|---|---|---|
| NODE_ENV | development | |
| PORT | 3000 | |
| DATABASE_URL | data/app.db | SQLite file (learners); Postgres URL later |
| MIGRATIONS_DIR | drizzle | |
| DATA_SOURCE | mock | |
| OBJECT_STORE_DIR | data/objects | |
| CORS_ORIGINS | "" | |
| TRUST_PROXY | 0 | |
| AUTH_PROVIDER | mock | |
| ALLOW_MOCK_AUTH | false | |
| LOG_LEVEL | info | **new** |
| RATE_LIMIT_ENABLED | true | **new** |
| RATE_LIMIT_MAX | 300 | **new**, per IP per minute (general) |
| RATE_LIMIT_AUTH_MAX | 10 | **new**, per IP per minute (sign-in, token creation) |
| SHUTDOWN_TIMEOUT_MS | 10000 | **new** |
| ENV_FILE | .env | **new**, read before the schema (path of the env file) |
