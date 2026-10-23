# Contract: the API container in the single-VM test stack (for `cl-cms-infra-tofu` `stack/compose.yaml`)

Spec 015. Image: the repository's `Dockerfile` (built by Cloud Build). Everything below is what the API guarantees;
the compose file, Caddy and Secret Manager wiring are devops'.

## Process

| Item | Value |
|---|---|
| Listening port | `3000` in the container (`PORT`, default `3000`; the image sets it). Caddy proxies `/api/*` (and `/health/*` if wanted) to `api:3000`. Don't publish it on the host |
| User | `node` (uid 1000, gid 1000), non-root. Writable: `/app/data` only (unused with `OBJECT_STORE_DRIVER=gcs`) |
| Start command | image default `node dist/server.js` (PID 1, receives signals directly; no init needed) |
| Stop | SIGTERM → readiness turns 503, in-flight requests finish, the database pool closes, exit 0; exit 1 after `SHUTDOWN_TIMEOUT_MS`. Set `SHUTDOWN_TIMEOUT_MS=8000` and compose `stop_grace_period: 15s` (above it) |
| Liveness | `GET /health/live` → 200 `{ "status": "ok", "uptime": … }` while the process runs (the image's `HEALTHCHECK` uses it) |
| Readiness | `GET /health/ready` → 200 `{ "status": "ready", "checks": { "objectStore": "ok", "database": "ok" } }`; 503 `not-ready` when Postgres or the bucket does not answer within 2 s, or `draining` during shutdown. Use it for compose `healthcheck` of `api` if Caddy should wait (`depends_on: condition: service_healthy`): `["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]`. `curl`/`wget` are not in the image |
| Start-up failure | invalid settings or an unreachable/unmigrated database at start → one JSON log line `start-up failed` and exit 1 (compose `restart: unless-stopped` retries) |
| Logs | JSON lines on stdout |

## Migrations (one-off)

```
docker compose run --rm api node dist/db.js migrate
```

(devops's stack runs the same as its `migrate` service: `command: ["node", "dist/db.js", "migrate"]`,
`docker compose --profile migrate run --rm migrate`, with the api's `env_file` and environment.) With `CMS_DEPLOYMENT`
set, migrate also marks the database (`cms_deployment.marker`), so seed and reset refuse it from anywhere, an SSH tunnel
included (T004).

Same environment as the `api` service (needs `DATABASE_URL` and, if used, `DATABASE_PASSWORD_FILE` with the secret
mounted). Idempotent; prints `db:migrate: done (database cms on postgres:5432)`; exit 1 with a one-line reason on
failure. Run it after Postgres is healthy and before (or while) starting `api`: the API refuses to start on a missing
schema. `seed`, `reset` and `seed:ftm` are refused against `postgres` (not a local host) and any Cloud SQL target: test
data stays migrations plus the two admins the API adds at start-up with `CMS_DEPLOYMENT=test`.

Schema rollback (spec 016): `node dist/db.js status` and `node dist/db.js rollback --to <tag> --deployment <name>`,
with the exit codes and what `deploy-vm.sh` should run on a failed smoke test, are in
`specs/016-migration-rollback/contracts/rollback-cli.md`.

## Environment

The full list with comments: `deploy/test-vm.env.example` (validated by a test). None of these values is a secret.

| Variable | Value for the VM |
|---|---|
| `NODE_ENV` | `production` (image default) |
| `TRUST_PROXY` | `1`: exactly one proxy hop (Caddy). Image default |
| `SHUTDOWN_TIMEOUT_MS` | `8000` |
| `LOG_LEVEL` | `info` |
| `DATA_SOURCE` | `postgres` |
| `DATABASE_URL` | `postgres://cms@postgres:5432/cms`: no password in it |
| `DATABASE_PASSWORD_FILE` | `/run/secrets/postgres_password`: a file holding only the password (one trailing newline allowed). Mount it as a compose secret written from Secret Manager at stack start. Same value as the Postgres container's `POSTGRES_PASSWORD_FILE` |
| `PG_POOL_MAX` | `5` (the stack sets Postgres `max_connections=30`; one API container plus the one-off migrate) |
| `AUTH_PROVIDER` | `firebase` |
| `FIREBASE_PROJECT_ID` | `cl-cms-test` |
| `FIREBASE_WEB_API_KEY` | the web API key of `cl-cms-test` (public) |
| `FIREBASE_AUTH_DOMAIN` | `cl-cms-test.firebaseapp.com` |
| `FIREBASE_TENANT_ID` | unset (no tenant) |
| `CMS_DEPLOYMENT` | `test` (exactly; adds `miguelc@codev.com` and `miguelc@curiouslearning.org` as admins if absent) |
| `OBJECT_STORE_DRIVER` | `gcs` |
| `GCS_CMS_BUCKET` | the bucket name. Credentials: ADC from the metadata server (the VM's service account), no key file. The VM needs the `cloud-platform` access scope (the default GCE scopes make Storage read-only) and the SA **`roles/storage.objectUser`** on the bucket: the store only makes object calls (`save`/`createWriteStream` = create, overwrite included; `getMetadata`, `download`, `exists` = get; `delete`), no bucket, ACL or IAM call |
| `PUBLIC_API_BASE` | `https://<the sslip.io host>` (no trailing slash) |
| `CORS_ORIGINS` | unset: same origin |
| `ALLOW_MOCK_AUTH` | unset |
| not used | `CLOUD_SQL_*`, `DB_IAM_USER`, `DB_NAME`, `ENV_FILE` |

Outbound internet from the API container: `www.googleapis.com` (Firebase signing keys, cached) and `storage.googleapis.com`.

## What only a real `docker build` / `docker run` proves

The image builds (`npm ci` in both stages, Vite output in `dist/`), `drizzle/` and `dist/db.js` land in `/app`, the
`node` user can read them, `docker compose run --rm api node dist/db.js migrate` reaches the `postgres` service, the
healthcheck command works inside the image, ADC from the metadata server reaches the bucket, and `docker compose stop`
delivers SIGTERM to PID 1 and the container exits 0 within the grace period.

## Alignment with `cl-cms-infra-tofu` `003-test-vm` @ b6de44f (`stack/api.env`, `stack/compose.yaml`, `stack/Caddyfile`)

Matches: `dist/db.js migrate`, port 3000, `/health/ready` healthcheck by node `fetch`, `DATABASE_URL` without a password
plus `DATABASE_PASSWORD_FILE=/run/secrets/postgres_password`, `TRUST_PROXY=1`, `SHUTDOWN_TIMEOUT_MS=8000` under
`stop_grace_period: 15s`, `PG_POOL_MAX=5` (Postgres `max_connections=30`), `CMS_DEPLOYMENT=test`, the per-environment
values from the VM metadata, no `CORS_ORIGINS`, no `FIREBASE_TENANT_ID`, `roles/storage.objectUser`. `PORT` is left to the
image default (3000). No mismatch in either direction.

Notes: in production the API also sends `Strict-Transport-Security` itself; Caddy's `header` sets the same header, so
the response carries one value. `/health/*` is public through Caddy and names its checks (`database`, `objectStore`),
nothing more.
