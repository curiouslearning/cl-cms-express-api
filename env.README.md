# Environment variables: where each value comes from

`cl-cms-api` reads its configuration from the process environment, optionally filled in from `.env` (or the file named
by `ENV_FILE`). Real environment variables always win over the file. Every value is validated at start-up
(`src/config/env.ts`), and an invalid value stops the server with a message naming the variable.

- **Local development**: `cp .env.example .env`. The defaults run the whole CMS on mock data with mock sign-in. You
  normally change nothing.
- **Production** (Cloud Run): non-secret values are set as Cloud Run environment variables, from the committed
  `deploy/<env>.env.yaml` files (see [`docs/deploy.md`](docs/deploy.md)). Secrets are mounted
  from **Google Secret Manager** (POC project `crparent-cms`; the POC maps them in
  `Curious-Learning-Deploy/scripts/secrets.manifest`). Never put a real secret in `.env`, `.env.example` or the image.

A test (`src/config/__tests__/env-docs.feature`) fails if this file, `.env.example` and the code disagree.

## 1. Variables the server reads today

| Variable | Required | Default | Secret | Local development | Production / where to get it |
|---|---|---|---|---|---|
| `NODE_ENV` | no | `development` | no | leave `development` | `production` (set in the Docker image) |
| `PORT` | no | `3000` | no | `3000` (the SPA's Vite proxy points here, D4) | Cloud Run injects it; don't set it by hand |
| `ENV_FILE` | no | `.env` | no | leave unset (commented out in `.env.example`: it is read before the file) | unset; Cloud Run passes real env vars |
| `TRUST_PROXY` | yes behind a proxy | `0` | no | `0` | **`1` behind Cloud Run** (the Docker image sets it). Otherwise every client shares one rate-limit bucket and logs show the proxy's IP |
| `SHUTDOWN_TIMEOUT_MS` | no | `10000` | no | default | keep below Cloud Run's termination grace (10 s by default; up to 25 000 if raised) |
| `DATA_SOURCE` | no | `mock` | no | `mock` (no database needed) | `mock` until B-LATER-1 adds `postgres` |
| `OBJECT_STORE_DIR` | no | `data/objects` | no | default; delete the folder to reseed | a writable path (the image creates `data/objects`); replaced by GCS/R2 with B-LATER-3 |
| `CORS_ORIGINS` | only for a cross-origin SPA | (empty) | no | empty (same origin via the dev proxy, D4) | depends on M1: empty for same-origin hosting, else the SPA origin(s), comma-separated |
| `RATE_LIMIT_ENABLED` | no | `true` | no | `true` (`false` only for load tests) | `true` |
| `RATE_LIMIT_MAX` | no | `300` | no | default | tune from traffic; counters are per instance |
| `RATE_LIMIT_AUTH_MAX` | no | `10` | no | default | default |
| `AUTH_PROVIDER` | no | `mock` | no | `mock` | `mock` until B-LATER-2 adds Google OAuth |
| `ALLOW_MOCK_AUTH` | to run the production image today | `false` | no | not needed (`development`) | `true` **only** for a staging/demo container; never for real users |
| `LOG_LEVEL` | no | `info` | no | `info` (or `debug`) | `info`; Cloud Logging parses the JSON lines |

Test accounts (mock sign-in, any role): `admin@curiouslearning.org` (admin), `editor@curiouslearning.org` (user),
`contributor@curiouslearning.org` (contributor).

## 2. What the real backends will need (planned, not read yet)

These names come from the POC and stay commented out in `.env.example` until the matching backend exists. Values are
never written anywhere in this repository.

| Variable | Backend | Secret | Where to get it |
|---|---|---|---|
| `DATABASE_URL` | Postgres / Cloud SQL (B-LATER-1, decision M2) | yes | Secret Manager `cms-database-url`; locally a Postgres 16 URL (see "Local Postgres" below) |
| `PG_POOL_MAX` | Postgres pool | no | tuning; POC default pool size |
| `PG_POOL_IDLE_MS` | Postgres pool | no | tuning |
| `PG_POOL_CONNECT_TIMEOUT_MS` | Postgres pool | no | tuning |
| `CLOUD_SQL_CONNECTION_NAME` | Cloud SQL connector | no | GCP console → Cloud SQL → instance → "Connection name" (`project:region:instance`) |
| `GOOGLE_CLIENT_ID` | Google OAuth sign-in (B-LATER-2, M3) | no | GCP console → APIs & Services → Credentials → OAuth 2.0 Client (web). Redirect URI = `<API origin>/api/session/google/callback` (final path set by B-LATER-2) |
| `GOOGLE_CLIENT_SECRET` | Google OAuth | yes | same OAuth client; Secret Manager `cms-google-client-secret` |
| `SESSION_SECRET` | signed/stored sessions | yes | 32+ random bytes (`openssl rand -base64 48`); Secret Manager `cms-session-secret` |
| `GCS_CMS_BUCKET` | CMS (editable) bucket on GCS (B-LATER-3) | no | GCS bucket name; the Cloud Run service account needs `roles/storage.objectAdmin` on it |
| `PUBLIC_OBJECT_STORE_DIR` | local stand-in for the PUBLIC bucket | no | a local directory; POC dev-only |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare R2 PUBLIC bucket | yes (POC treats it as secret) | Cloudflare dashboard → R2 → Account ID; Secret Manager `cms-cloudflare-account-id` |
| `CLOUDFLARE_R2_ACCESS_KEY_ID` | R2 (publish writer) | yes | R2 → Manage API tokens (object read & write on the PUBLIC bucket); Secret Manager `cms-r2-access-key-id` |
| `CLOUDFLARE_R2_SECRET_ACCESS_KEY` | R2 (publish writer) | yes | same token; Secret Manager `cms-r2-secret-access-key` |
| `CLOUDFLARE_R2_ADMIN_ACCESS_KEY_ID` | R2 (admin: CORS, lifecycle) | yes | admin R2 token; Secret Manager `cms-r2-admin-access-key-id` |
| `CLOUDFLARE_R2_ADMIN_SECRET_ACCESS_KEY` | R2 (admin) | yes | Secret Manager `cms-r2-admin-secret-access-key` |
| `PUBLIC_BUCKET_NAME` | R2 PUBLIC bucket | no | R2 bucket name |
| `CLOUDFLARE_ZONE_ID` | CDN purge (B-LATER-4) | yes (POC) | Cloudflare dashboard → domain → Overview → Zone ID; Secret Manager `cms-cloudflare-zone-id` |
| `CLOUDFLARE_CACHE_PURGE_TOKEN` | CDN purge | yes | Cloudflare API token with "Cache Purge" on the zone; Secret Manager `cms-cloudflare-cache-purge-token` |
| `PUBLIC_API_BASE` | absolute URLs the API writes into manifests | no | the public API origin, e.g. `https://cms-api.example.org` |
| `CMS_BUCKET_BASE_URL` | public URL of the CMS bucket (`DeliveryStatus.baseUrl`) | no | GCS public/CDN URL of `GCS_CMS_BUCKET` |
| `CMS_DEPLOYMENT` | deployment name in logs and status | no | e.g. `staging`, `production` |
| `GCP_PROJECT_ID` | GCP project | no | `crparent-cms` (POC) |
| `GCP_REGION` | Cloud Run / Cloud SQL region | no | the region of the service |

**Local Postgres, for later (B-LATER-1).** Nothing needs a database today. When the Postgres work starts, any of
these gives a local Postgres 16 on `localhost:5432`:
- **Laragon**: Menu → Tools → Quick add → PostgreSQL.
- **Docker**: `docker run --name cms-pg -e POSTGRES_USER=cms -e POSTGRES_PASSWORD=<pick a local one> -e POSTGRES_DB=cms -p 5432:5432 -d postgres:16`.
- **Portable ZIP**: the EDB Windows binaries ZIP; run `initdb`, then `pg_ctl start`. No installer needed.

The driver will be the pure-JavaScript `pg`, so no C++ build tools are needed. `DATABASE_URL` then takes the form
`postgres://cms:<password>@localhost:5432/cms`.

**Not this service's variables:**
- `EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL` belongs to the POC's Expo app (devices), not the API.
- `CLOUDFLARE_R2_CORS_API_TOKEN` and `FIREBASE_SERVICE_ACCOUNT` are POC tooling-only secrets. Open question M5
  (coach summaries) decides whether Firebase ever comes here.

## 3. Rules

- `.env` is git-ignored and must not be baked into images (`.dockerignore` excludes it). `.env.example` holds no real
  values.
- Secrets that the POC manifest marks `forbid` (OAuth secret, R2 keys, CDN tokens) must never appear in `.env`, even
  locally. Use the mock implementations instead.
- When you add a variable to `src/config/env.ts`, add it to `.env.example` (annotated) and to table 1 here. The env
  docs test enforces this.
