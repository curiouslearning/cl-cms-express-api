# Environment variables: where each value comes from

`cl-cms-api` reads its configuration from the process environment, optionally filled in from `.env` (or the file named
by `ENV_FILE`). Real environment variables always win over the file. Every value is validated at start-up
(`src/config/env.ts`), and an invalid value stops the server with a message naming the variable.

- **Local development**: `cp .env.example .env`. It runs the CMS on the local Postgres database (see "Local Postgres"
  below) with mock sign-in. Set `DATA_SOURCE=mock` to run without any database.
- **Test VM** (the only deployed environment): the API container's settings follow `deploy/test-vm.env.example`
  (`KEY=value`, for compose's `env_file:`; see [`docs/deploy.md`](docs/deploy.md)). Secrets come
  from **Google Secret Manager** (POC project `crparent-cms`; the POC maps them in
  `Curious-Learning-Deploy/scripts/secrets.manifest`). Never put a real secret in `.env`, `.env.example` or the image.

A test (`src/config/__tests__/env-docs.feature`) fails if this file, `.env.example` and the code disagree.

## 1. Variables the server reads today

| Variable | Required | Default | Secret | Local development | Production / where to get it |
|---|---|---|---|---|---|
| `NODE_ENV` | no | `development` | no | leave `development` | `production` (set in the Docker image) |
| `PORT` | no | `5713` | no | `5713` (the SPA's Vite dev server on 5712 proxies here) | containers listen on `3000` (the image sets it); Cloud Run injects its own; don't set it by hand |
| `ENV_FILE` | no | `.env` | no | leave unset (commented out in `.env.example`: it is read before the file) | unset; Cloud Run passes real env vars |
| `TRUST_PROXY` | yes behind a proxy | `0` | no | `0` | **`1` behind Cloud Run** (the Docker image sets it). Otherwise every client shares one rate-limit bucket and logs show the proxy's IP. The `Origin` check relies on it too: behind a TLS-terminating proxy with `TRUST_PROXY=0` and neither `PUBLIC_API_BASE` nor `CORS_ORIGINS` naming the site, signed-in browser writes answer 403 |
| `SHUTDOWN_TIMEOUT_MS` | no | `10000` | no | default | keep below Cloud Run's termination grace (10 s by default; up to 25 000 if raised) |
| `DATA_SOURCE` | no | `mock` | no | `postgres` (local database, below); `mock` needs no database | `mock` until the production database is set up (`postgres` needs `DATABASE_URL`) |
| `DATABASE_URL` | when `DATA_SOURCE=postgres` without `CLOUD_SQL_CONNECTION_NAME` | (none) | yes, outside local development | `postgres://cms:cms@localhost:5432/cms` (below). Read only in postgres mode; the `db:*` scripts read it (or the Cloud SQL settings) | not needed where the Cloud SQL connector is used; otherwise Secret Manager, never in a committed env file. Must be empty when `CLOUD_SQL_CONNECTION_NAME` is set |
| `DATABASE_PASSWORD_FILE` | no | (empty) | no (the file's content is) | leave empty | a file with only the password (a compose secret file, e.g. `/run/secrets/postgres_password`); `DATABASE_URL` must then have no password. Keeps the password out of the environment and the container's settings, and needs no URL-encoding (spec 015) |
| `CLOUD_SQL_CONNECTION_NAME` | for Cloud SQL (spec 013) | (empty: use `DATABASE_URL`) | no | leave empty | `project:region:instance` (GCP console → Cloud SQL → instance → "Connection name"). The API connects through Google's Cloud SQL connector with IAM database authentication as its runtime service account: no password. Needs `roles/cloudsql.client` and `roles/cloudsql.instanceUser` and a Cloud SQL IAM user for the service account (infra) |
| `DB_IAM_USER` | when `CLOUD_SQL_CONNECTION_NAME` is set | (none) | no | leave empty | the runtime service account email **without** `.gserviceaccount.com`, e.g. `cl-cms-api-runtime@cl-cms-test.iam` (infra output `cloud_run_env`) |
| `DB_NAME` | when `CLOUD_SQL_CONNECTION_NAME` is set | (none) | no | leave empty | the database, e.g. `cms` |
| `CLOUD_SQL_IP_TYPE` | no | `PUBLIC` | no | default | `PUBLIC` (instance public IP; no authorized networks needed with the connector), `PRIVATE` (VPC) or `PSC` |
| `PG_POOL_MAX` | no | `8` | no | default | per instance; `5` on the test VM (`docs/deploy.md`, "Database on the VM"). Must be above 2 x `MCP_UPSERT_CONCURRENCY` (start-up fails otherwise). Below 2 x `MCP_UPSERT_CONCURRENCY` + 2 (`3` at the default concurrency 1) the API starts but logs one warning naming both values, `PG_POOL_MAX leaves one connection for everything else while library imports run` (CLT-163). The parked Cloud SQL setup used `3` (its arithmetic is in `docs/deploy.md`, "Database on Cloud SQL") |
| `PG_POOL_IDLE_MS` | no | `30000` | no | default | default |
| `PG_POOL_CONNECT_TIMEOUT_MS` | no | `10000` | no | default | default |
| `MIGRATE_LOCK_TIMEOUT_MS` | no | `5000` | no | default | default. How long `db:migrate` waits for a lock another query holds before it gives up: the run is rolled back, the command exits 1 and can be run again. Writes to the locked table queue behind a waiting migration, so raise it only for a run at a quiet hour (`docs/migrations.md`) |
| `OBJECT_STORE_DIR` | no | `data/objects` | no | default; delete the folder to reseed (`db:reset` also clears its phonics and library files) | a writable path (the image creates `data/objects`) while `OBJECT_STORE_DRIVER=local` |
| `OBJECT_STORE_DRIVER` | no | `local` | no | `local` (files under `OBJECT_STORE_DIR`) | `gcs` once the environment has its bucket (spec 009): files in `GCS_CMS_BUCKET` |
| `GCS_CMS_BUCKET` | when `OBJECT_STORE_DRIVER=gcs` | (none) | no | leave empty | the CMS bucket name; the Cloud Run service account needs `roles/storage.objectAdmin` on it. Credentials are Application Default Credentials (the service account); never a key file |
| `GCS_CONTENT_BUCKET` | when `OBJECT_STORE_DRIVER=gcs` | (none) | no | leave empty: with `local` content goes to the fixed folder `data/content` | the public content bucket (spec 027), e.g. `cl-cms-test-content`; never the uploads bucket `GCS_CMS_BUCKET`. Set by OpenTofu from the VM metadata, never in a committed file; the VM account has `roles/storage.objectUser` on it |
| `CONTENT_PUBLIC_BASE_URL` | when `OBJECT_STORE_DRIVER=gcs` | (none) | no | leave empty | where the content bucket is public, e.g. `https://storage.googleapis.com/cl-cms-test-content/` (https; no user name or password; kept normalised with one trailing `/`; on `storage.googleapis.com` exactly `/<GCS_CONTENT_BUCKET>/`). Public content links are this + the key. Set by OpenTofu (`content_public_base_url`) |
| `CLOUDFLARE_ZONE_ID` | no | (none) | no | leave empty | the Cloudflare zone that serves the content (Git Issue #49); letters and digits only, else start-up stops. The purge after Publish and rollback runs only with this, the token and `CONTENT_PUBLIC_BASE_URL` all set (`docs/deploy.md`) |
| `CLOUDFLARE_CACHE_PURGE_TOKEN` | no | (none) | **yes** | leave empty | Cloudflare API token with "Cache Purge" on that zone; Secret Manager, never a committed file. Never logged or returned |
| `CORS_ORIGINS` | only for a cross-origin SPA | (empty) | no | empty (same origin via the dev proxy, D4) | depends on M1: empty for same-origin hosting, else the SPA origin(s), comma-separated |
| `PUBLIC_API_BASE` | when the API is reached through another origin | (empty: the request's origin) | no | empty | the public API origin, e.g. `https://cms-api.example.org` (absolute http(s), no query, fragment, user name or password; trailing `/` removed). Base of every content's `publicUrl` (spec 010) and every sound's and word's `publicAudioUrl` (spec 011), which launched apps fetch without credentials |
| `RATE_LIMIT_ENABLED` | no | `true` | no | `true` (`false` only for load tests) | `true` |
| `RATE_LIMIT_MAX` | no | `300` | no | default | tune from traffic; counters are per instance. Not counted: previews, `/api/mcp` (per-owner limits) and `POST /api/oauth/register|token|revoke` (`RATE_LIMIT_OAUTH_MAX`) |
| `RATE_LIMIT_AUTH_MAX` | no | `10` | no | default | default (also limits pasting MCP tokens on the Claude connector's sign-in page) |
| `RATE_LIMIT_OAUTH_MAX` | no | `60` | no | default | OAuth registration, token and revocation calls per IP per minute (Claude connector, spec 025; all of Claude's calls come from Anthropic's addresses) |
| `MCP_ENABLED` | **yes in production** | `true` outside production (startup fails in production when unset) | no | default (`true`) | `true` to serve the MCP endpoint `POST /api/mcp` (spec 021); `false` keeps the mount but answers 404 to every method. The Docker image sets `NODE_ENV=production`, so every deployment must set it |
| `MCP_MAX_RESULT_BYTES` | no | `262144` | no | default | The largest value (compact JSON, UTF-8 bytes) the gameplay data tools `app_contents_get` and `app_contents_prepare_version` return whole (CLT-158); above it they leave the data out and returns an outline of the value's parts, each read by JSON pointer. A result carries its data twice (as structured content and as text), so an answer can be about twice this size |
| `MCP_RATE_MAX` | no | `120` | no | default | MCP requests per token owner per minute, on every `POST /api/mcp` (other methods are answered 405 and not counted); counters are per instance (N instances allow N times the cap). Not switched off by `RATE_LIMIT_ENABLED`: raise this for a bulk import instead |
| `MCP_UPSERT_CONCURRENCY` | no | `1` | no | default | how many `library_upsert_assets` applies run at once in this process (spec 021, research R19). Each holds two database connections (its transaction and the reads of its replan), so start-up fails in Postgres mode unless `2 x MCP_UPSERT_CONCURRENCY < PG_POOL_MAX`, and logs one warning when `PG_POOL_MAX` is below `2 x MCP_UPSERT_CONCURRENCY + 2` (see `PG_POOL_MAX`). An apply that waits more than 15 s for its turn, or finds an import of the same language running in another instance, is refused with `CONFLICT` and can be retried; dry runs are not limited |
| `MCP_WRITE_RATE_MAX` | no | `30` | no | default | MCP write tool calls (`tools/call` of a tool that is not read-only) per token owner per minute; per instance, and not switched off by `RATE_LIMIT_ENABLED` (raise it for a bulk import). Set `PUBLIC_API_BASE` in production, or result URLs use the request's origin |
| `PACK_MAX_FILES` | no | `2000` | no | default | default; the most files an uploaded ZIP may have (spec 028, decision C). Deliberately low (about 3x the largest measured POC pack, 707 files): when a real pack is refused with "the limit is ... (setting PACK_MAX_FILES)", raise it on the VM (no code change). OA-1 checks the biggest engine pack against it |
| `PACK_MAX_BYTES` | no | `314572800` (300 MiB) | no | default | default; the most bytes an uploaded ZIP may unpack to (spec 028). Deliberately low (about 5x the largest measured POC pack, about 55 MiB): raise it on the VM when a real pack is refused with "setting PACK_MAX_BYTES" |
| `AUTH_PROVIDER` | no | `mock` | no | `mock` | `firebase` for real users (Google accounts through Firebase Authentication, spec 012); see "Auth modes" below |
| `ALLOW_MOCK_AUTH` | to run the production image with mock auth | `false` | no | not needed (`development`) | `true` **only** for a staging/demo container on mock auth; never for real users. Ignored by `firebase` |
| `REVIEWERS_ENABLED` | no | `false` | no | `true` to try the reviewer roles and the review assignments, else default | default. Whether the review flow is on. An admin may give anyone the role `asset-reviewer` or `game-reviewer` (Git Issue #61): off, the API answers 400 and the Users page does not offer them. Staff have the review assignments (Git Issue #62): off, their routes answer 404, their three MCP tools are missing and the web does not show them. Only `true`, `1`, `false` and `0` are accepted: anything else, an empty value too, stops the start-up, so remove the line instead of emptying it. Turn it on only when the product owner says so **and** the previous release already contains #61: an image from before it treats a stored reviewer as an editor who can change content, and a rollback starts that image |
| `FIREBASE_PROJECT_ID` | when `AUTH_PROVIDER=firebase` | (none) | no | leave empty (mock auth) | the Firebase / Identity Platform project that signs the ID tokens: Firebase console → Project settings → Project ID |
| `FIREBASE_WEB_API_KEY` | when `AUTH_PROVIDER=firebase` | (none) | no (public, sent to the SPA) | leave empty | Firebase console → Project settings → General → Web API key |
| `FIREBASE_AUTH_DOMAIN` | when `AUTH_PROVIDER=firebase` | (none) | no | leave empty | `<project>.firebaseapp.com` (or a custom auth domain); host name only |
| `FIREBASE_TENANT_ID` | for a common (shared) auth project | (empty: no tenant) | no | leave empty | Identity Platform → Tenants → the CMS tenant's ID; empty for a dedicated project |
| `CMS_DEPLOYMENT` | no | (empty) | no | leave empty. When set: a lower-case letter, then up to 31 lower-case letters, digits or `-` (`^[a-z][a-z0-9-]{0,31}$`), never `none`; anything else stops start-up and `db:migrate` (spec 016 T015) | `test` in the test environment (adds the M23 test admins `miguelc@codev.com` and `miguelc@curiouslearning.org` to the allowlist at start-up, if absent), `production` in prod, never `test` |
| `LOG_LEVEL` | no | `info` | no | `info` (or `debug`) | `info`; Cloud Logging parses the JSON lines |

Test accounts (mock sign-in, any role): `admin@curiouslearning.org` (admin), `editor@curiouslearning.org` (user),
`contributor@curiouslearning.org` (contributor).

### Auth modes (spec 012)

Firebase only proves who the user is (a Google account: gmail.com or Google Workspace). Who may sign in, and with
which role, is still the CMS allowlist (`/api/users`). The API keeps its own `__session` cookie either way (the only cookie name Firebase Hosting forwards to Cloud Run). The SPA
reads the Firebase settings from `GET /api/me`, so switching modes needs no SPA rebuild.

| Mode | Settings | Firebase setup |
|---|---|---|
| **Mock** (development, tests) | `AUTH_PROVIDER=mock` | none |
| **Dedicated** project | `AUTH_PROVIDER=firebase`, `FIREBASE_PROJECT_ID=<cms test project>`, `FIREBASE_WEB_API_KEY=…`, `FIREBASE_AUTH_DOMAIN=<cms test project>.firebaseapp.com`, no `FIREBASE_TENANT_ID` | Authentication → Sign-in method → Google enabled; the SPA's origin in Authorized domains |
| **Common** (shared) project | `AUTH_PROVIDER=firebase`, `FIREBASE_PROJECT_ID=<shared auth project>`, its `FIREBASE_WEB_API_KEY` and `FIREBASE_AUTH_DOMAIN`, `FIREBASE_TENANT_ID=<cms tenant>` | Identity Platform with multi-tenancy; a tenant for the CMS with Google enabled; the SPA's origin in Authorized domains |

Example (dedicated):

```
AUTH_PROVIDER=firebase
FIREBASE_PROJECT_ID=cl-cms-test
FIREBASE_WEB_API_KEY=AIzaSyExample-not-real
FIREBASE_AUTH_DOMAIN=cl-cms-test.firebaseapp.com
```

Example (common): the same with the shared project's values plus `FIREBASE_TENANT_ID=cms-a1b2c`.

- The API checks every ID token against Google's public keys (fetched from googleapis.com and cached for their
  max-age; Cloud Run needs outbound internet), the project, the tenant, expiry (60 s clock tolerance), a verified email
  and the `google.com` provider. No service-account key is involved.
- Sessions are rows in the `sessions` table with `DATA_SOURCE=postgres`, so any Cloud Run instance accepts them. With
  `DATA_SOURCE=mock` they live in one instance's memory: run a single instance, or users are signed out at random.

### Local Postgres

Development runs in WSL (Ubuntu 24.04) with Docker: PostgreSQL 16 runs as a `postgres:16` container and the quality
gates run in `node:22-bookworm-slim` containers with the repository mounted (no Node or Postgres installed on the
host). The earlier native install (Laragon on Windows, `localhost:5432`) is no longer used.

- **The local CMS stack** (cl-cms-infra-tofu `local-up.sh`) serves the whole CMS at `http://localhost:5710` with its
  Postgres on `127.0.0.1:5711`. It belongs to the stack: don't seed, reset or roll it back from here.
- **The standalone API** (`npm run dev`, or the image) uses host port **5713**: the `PORT` default for `npm run dev`
  and `npm start`, or `docker run -p 127.0.0.1:5713:3000 …` for the image (inside containers the API listens on 3000).
  The frontend's dev server is 5712 and proxies `/api` to 5713. Bind host ports to `127.0.0.1`.
- **Gates and `test:db`** use a throwaway Postgres reached over its container's network, with no host port:

  ```sh
  docker run -d --name cl-cms-gates-pg -e POSTGRES_USER=cms -e POSTGRES_PASSWORD=cms -e POSTGRES_DB=cms postgres:16
  docker run --rm --network container:cl-cms-gates-pg -v "$PWD":/app -w /app \
    -e DATABASE_URL=postgres://cms:cms@localhost:5432/cms node:22-bookworm-slim \
    bash -c 'apt-get update -qq && apt-get install -y -qq --no-install-recommends git >/dev/null &&
      npm ci && npm run typecheck && npm run lint && npm run test:coverage && npm run build && npm run test:db'
  docker rm -f cl-cms-gates-pg
  ```

  The slim image has no `git`, which the spec-documents scenarios (`spec-docs.service.feature`, Git Issue #137) run
  in a temporary folder and `npm run specs:stamp` and `specs:check` run in the repository; hence the first line.
  Without it they stop with "the gate container needs git: …", pointing here.

  From a git worktree (`git worktree add`, as every work branch is), the worktree's `.git` file points into the main
  repository's `.git`, outside the mount, and git in the container sees no repository; as root, git may also refuse
  the mounted repository as "dubious ownership". `specs:stamp` and `specs:check` then stop with "not in a git
  repository as git sees it …". Mount the main repository's `.git` at the same path and trust the mount:

  ```sh
  docker run --rm -v "$PWD":/app -v "$(git rev-parse --git-common-dir)":"$(git rev-parse --git-common-dir)" -w /app \
    node:22-bookworm-slim bash -c 'apt-get update -qq && apt-get install -y -qq --no-install-recommends git >/dev/null &&
      git config --global --add safe.directory "*" && npm ci && npm run specs:check'
  ```

  (`git rev-parse --git-common-dir` gives an absolute path from a worktree; from the main checkout use the command above
  without the second mount.)

  `node_modules` must be Linux-built (`npm ci` in the container, as above, or once in WSL). Inside the container the
  database is `localhost`, so the local-only commands (`db:seed`, `db:reset`) and `test:db` accept it.

  This is the full local run. A branch does not need it: each commit runs fast mode, and CI on the pull request is
  the branch's full run (constitution, "Development Workflow & Quality Gates"). It is used for a branch that changes
  anything under `drizzle/` or any `*.schema.ts` (`npm run test:db` once before the push), for the release check (once on `develop`, when the
  release pull request opens), and when a person asks for full local mode. For a release that carries a migration,
  the previous image's tests on the new schema run the same way in a worktree of the previous release (`main` before
  the merge) with `develop`'s `drizzle/` folder copied in: `npm ci && npm run test:db`. A full local run is a heavy
  job: at most two run on the machine at once. Name its throwaway Postgres `cl-cms-gates-pg-<issue>`; the heavy jobs
  running are the `cl-cms-gates-pg-*` containers in `docker ps --format '{{.Names}}'`, and a new one waits while two
  are up.

For a development database of your own, run the same `postgres:16` container with `-p 127.0.0.1:<port>:5432` on a free
port of your block and point `DATABASE_URL` at it:

1. **Start Postgres 16** as above (`POSTGRES_USER=cms` makes `cms` the owner, with the rights `npm run test:db` needs to
   create and drop its throwaway database).
2. **Create the schema and load the mock data**: `npm run db:migrate && npm run db:seed`. Both can be run again
   safely: they change nothing the second time.
3. `npm run dev`. `GET /health/ready` lists `"database": "ok"`.

`npm run db:reset` returns the database to the freshly seeded state (it drops and recreates the schema, then migrates
and seeds) and removes the local phonics and library files (`graphemes/`, `words/`, `syllables/`, `sentences/` under
`OBJECT_STORE_DIR`; never a GCS bucket). `db:seed` and `db:reset` refuse any `DATABASE_URL` that is not on this machine. The driver is the
pure-JavaScript `pg`, so no C++ build tools are needed.

**The language library (spec 019, CLT-121) needs `register-library` once on a database that already holds assets.** Every
asset (grapheme, phoneme, word, syllable, sentence) has a registry row (`library_assets`, with its stable key) that is
written in the same transaction as the asset; the migrations create the tables empty and do not backfill rows for assets
that already exist. After migrating 0015 to 0020 such a database runs `node dist/db.js register-library` once (see
"Upgrading an existing database"); locally `npm run db:reset` also works. Until then a library read
(`GET /api/library/*`) of an asset written before the migrations answers 500 naming the asset, instead of hiding it,
and `touch`/`retire` of it fails with "has no live registry row". An API image older than this feature that is still
running during a rolling deploy writes assets without registry rows (accepted test-only risk; `register-library` catches
them up). Endpoints: `/api/library/summary`, `/api/library/assets`,
`/api/library/assets/{id}` (and `.../usages`), `/api/library/snapshots`, `/api/syllables`, `/api/sentences`
(see `docs/openapi.yaml`).

### Upgrading an existing database

**After migrations 0015 to 0020 (the language library, spec 019, CLT-121) the phonics rows an existing database already
holds have no registry row.** The migrations create the new tables (the registry `library_assets`, syllables, sentences,
snapshots) empty, and a grapheme, phoneme or word written before them has no registry row, so a library read
(`GET /api/library/*`) of it answers 500 naming the asset, and a later edit or delete of it fails with "has no live
registry row". `npm run db:seed` does not fix that (it registers only the seed's own rows), and `db:reset` and `db:seed`
refuse a non-local database. The fix for a deployed database is the one-off catch-up command (spec 019 T025). It keeps
every language, app, content and file as it is.

```
node dist/db.js register-library [--dry-run] [--language <code>] [--deployment <name>]
```

- It registers every grapheme, phoneme, word (and, defensively, syllable and sentence) that has no live registry row,
  through the same writer the API uses: same keys (`en.grapheme.a`, `en.word.cat-2`, ...), same facts and fingerprints,
  computed from the stored row (a stored file without a fingerprint gets the documented legacy one). One transaction
  per language: a language is fully registered or untouched. It never updates, retires or deletes a registry row and
  never touches apps, contents or files. A second run registers 0 rows and exits 0.
- `--dry-run` prints what it would register per language and type and writes nothing. A real run prints one line per
  language and type (`en grapheme: 26 registered, 0 already`), then re-checks that every asset has exactly one live
  registry row (exit 1 if not). `--language <code>` limits it to one language (unknown code: exit 2).
- It runs on a deployed database (it is not local-only). A database marked as a deployment needs `--deployment <name>`
  with its marker, and an unmarked one refuses it, as `rollback` does. The schema must be at head: run `migrate` first.
- It always works on `DATABASE_URL` (or Cloud SQL), whatever `DATA_SOURCE` says; the mock has no registry to catch up.
- Exit codes: `0` done (or dry run); `1` failed (database error, or the invariant does not hold; a failing language is
  rolled back, languages before it stay registered, and a second run continues); `2` usage (bad flag, unknown
  `--language`); `5` `--deployment` missing, not the marker, or given for an unmarked database; `6` the database has a
  migration this image does not know; `7` the schema is not at head (migrations are pending). `2`, `5`, `6` and `7` change nothing.

The test VM (the only deployed environment): **back up the database first (step 0)**, then after the image's migrations ran
(`stack.sh migrate`) run it once, `--dry-run` first, as the stack's one-off `migrate` container. The database is marked
(`CMS_DEPLOYMENT` is set in the stack env), so both commands carry `--deployment test`; use the marker `node dist/db.js
status` prints if it differs:

```sh
cd /mnt/data/stack && sudo docker compose --project-directory . -f compose.yaml --env-file versions.env --env-file /run/cl-cms/stack.env --profile migrate run --rm --no-deps -T migrate node dist/db.js register-library --dry-run --deployment test
cd /mnt/data/stack && sudo docker compose --project-directory . -f compose.yaml --env-file versions.env --env-file /run/cl-cms/stack.env --profile migrate run --rm --no-deps -T migrate node dist/db.js register-library --deployment test
```

Expected on the test database: `en` 26 graphemes, 26 phonemes and 8 words registered, exit 0, and the last lines
`invariant OK: every live asset has exactly one live registry row`; a second run registers 0. The invariant is checked in
one `REPEATABLE READ READ ONLY` snapshot. An exit 1 from the invariant check after a concurrent write by an older API
image means "rerun". A failure names the ids (up to 10) and never prints SQL or parameters.

Local development (a database you can throw away) can still start over with `npm run db:reset`
(`db:reset` and `db:seed` stay local-only), for example inside the gates container (see "Local Postgres" above):
`docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp --network container:<your-postgres-container> -v "$PWD":/app -w /app -e DATABASE_URL=postgres://cms:cms@localhost:5432/cms node:22-bookworm-slim bash -c 'npm ci && npm run db:reset'`.
Migration 0020 was edited before release, so a database that already applied the earlier 0020 must be reset (local) or
rolled back to 0019 and migrated again.
An API image older than this feature that is still running during a rolling deploy writes assets without registry rows
(accepted test-only risk); `register-library` catches them up.

### Migrating a deployed database

**On the VM (the current test target, spec 015)**: the stack runs the image's CLI, `node dist/db.js migrate`, as a
one-off container with the api's settings (devops: `stack.sh migrate`; see `docs/deploy.md`). Nothing to install on
your machine, no tunnel. Deployed databases get migrations only; the API adds the test admins itself at start-up.

**On Cloud SQL (spec 013, parked option)**: a Cloud SQL instance with IAM database authentication only accepts the Cloud SQL connector with IAM database authentication. Run
`npm run db:migrate` from a machine whose Google account may impersonate the runtime service account
(`roles/iam.serviceAccountTokenCreator` on it), either way below.

**Your `.env` stays as it is.** The real environment chooses how to connect: setting `CLOUD_SQL_CONNECTION_NAME` in
the shell makes the `.env` file's `DATABASE_URL` yield, and setting `DATABASE_URL` in the shell makes the file's Cloud
SQL settings yield (spec 013 T006). This matters on Windows: PowerShell cannot hide a file value with an empty one,
because `$env:DATABASE_URL = ""` deletes the variable and the file's value would load.

**Credentials without touching your own ADC.** `gcloud auth application-default login --impersonate-service-account`
overwrites your Application Default Credentials, which OpenTofu also uses. Keep the impersonated credentials in a
separate gcloud config directory and point only this command at them:

PowerShell:

```powershell
$env:CLOUDSDK_CONFIG = "$HOME\.config\gcloud-cl-cms-migrate"     # a separate gcloud config: your own is untouched
gcloud auth application-default login --impersonate-service-account=<runtime SA email>
$env:GOOGLE_APPLICATION_CREDENTIALS = "$env:CLOUDSDK_CONFIG\application_default_credentials.json"
$env:CLOUD_SQL_CONNECTION_NAME = "<project:region:instance>"
$env:DB_IAM_USER = "<runtime SA email without .gserviceaccount.com>"
$env:DB_NAME = "cms"
npm run db:migrate
Remove-Item Env:CLOUDSDK_CONFIG, Env:GOOGLE_APPLICATION_CREDENTIALS, Env:CLOUD_SQL_CONNECTION_NAME, Env:DB_IAM_USER, Env:DB_NAME
```

bash:

```bash
export CLOUDSDK_CONFIG=~/.config/gcloud-cl-cms-migrate
gcloud auth application-default login --impersonate-service-account=<runtime SA email>
GOOGLE_APPLICATION_CREDENTIALS=$CLOUDSDK_CONFIG/application_default_credentials.json \
CLOUD_SQL_CONNECTION_NAME=<project:region:instance> DB_IAM_USER=<SA email without .gserviceaccount.com> DB_NAME=cms \
  npm run db:migrate
unset CLOUDSDK_CONFIG
```

If your ADC was already overwritten by an impersonating login, restore it with `gcloud auth application-default login`
(no flags) in a shell without `CLOUDSDK_CONFIG`.

1. **Through the connector** (the API's own path): the commands above.
2. **Through the Cloud SQL Auth Proxy**: `cloud-sql-proxy --auto-iam-authn --impersonate-service-account=<runtime SA
   email> --port 5434 <project:region:instance>` (the proxy impersonates from your own ADC without changing it), then
   in another shell `DATABASE_URL=postgresql://<SA email without .gserviceaccount.com, @ as %40>@127.0.0.1:5434/cms?sslmode=disable
   npm run db:migrate` (PowerShell: `$env:DATABASE_URL = "postgresql://…"`; the `.env` file's Cloud SQL settings, if
   any, yield to it).

Deployed and shared databases get **migrations only**: `db:migrate`, plus the test admins the API itself adds at
start-up under `CMS_DEPLOYMENT=test`. `db:seed`, `db:reset` and `db:seed:ftm` refuse any Cloud SQL target, three ways:
the Cloud SQL settings (connector) are refused outright; a `DATABASE_URL` whose user looks like a Cloud SQL IAM user
(contains `@` or ends in `.iam`) is refused before connecting; and after connecting, before any write, a database that
has the role `cloudsqlsuperuser` (every Cloud SQL instance has it) is refused, whatever the host, port or user, so a
proxy on `127.0.0.1` cannot slip through. On any other deployed database (the VM's Postgres container), `db:migrate`
and the API's start-up write `CMS_DEPLOYMENT` into a one-row table `cms_deployment.marker`, and the three commands
refuse a database that has it, so an SSH tunnel (`127.0.0.1:5433` → the VM) cannot slip through either. To seed a
local copy of a deployed database on purpose, drop that schema first: `drop schema cms_deployment cascade`.

### Feed the Monster content (optional)

`npm run db:seed:ftm` loads the FTM English tiles (graphemes, each with one phoneme and one sound, a–z reused), the
spell words with their segments, and their audio into the local database and the configured object store. Run it
after `db:seed`; a second run changes nothing. It refuses a non-local `DATABASE_URL` and prints its counts and the
audio files the content names but the folder lacks.

| Variable | Read by | Default | Secret | Notes |
|---|---|---|---|---|
| `FTM_SOURCE_DIR` | `npm run db:seed:ftm` only (never the server) | `../Curious-Learning-Deploy/bundled-content/engines/ftm/lang/english` | no | folder holding `ftm_english.json` and `audios/*.mp3`; read only (files are copied, never moved) |

## 2. What the real backends will need (planned, not read yet)

These names come from the POC and stay commented out in `.env.example` until the matching backend exists. Values are
never written anywhere in this repository.

| Variable | Backend | Secret | Where to get it |
|---|---|---|---|
| `GOOGLE_CLIENT_ID` | Google OAuth sign-in (B-LATER-2, M3); **superseded by Firebase sign-in (spec 012)** | no | GCP console → APIs & Services → Credentials → OAuth 2.0 Client (web). Redirect URI = `<API origin>/api/session/google/callback` (final path set by B-LATER-2) |
| `GOOGLE_CLIENT_SECRET` | Google OAuth | yes | same OAuth client; Secret Manager `cms-google-client-secret` |
| `SESSION_SECRET` | signed/stored sessions | yes | 32+ random bytes (`openssl rand -base64 48`); Secret Manager `cms-session-secret` |
| `PUBLIC_OBJECT_STORE_DIR` | local stand-in for the PUBLIC bucket | no | a local directory; POC dev-only |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare R2 PUBLIC bucket | yes (POC treats it as secret) | Cloudflare dashboard → R2 → Account ID; Secret Manager `cms-cloudflare-account-id` |
| `CLOUDFLARE_R2_ACCESS_KEY_ID` | R2 (publish writer) | yes | R2 → Manage API tokens (object read & write on the PUBLIC bucket); Secret Manager `cms-r2-access-key-id` |
| `CLOUDFLARE_R2_SECRET_ACCESS_KEY` | R2 (publish writer) | yes | same token; Secret Manager `cms-r2-secret-access-key` |
| `CLOUDFLARE_R2_ADMIN_ACCESS_KEY_ID` | R2 (admin: CORS, lifecycle) | yes | admin R2 token; Secret Manager `cms-r2-admin-access-key-id` |
| `CLOUDFLARE_R2_ADMIN_SECRET_ACCESS_KEY` | R2 (admin) | yes | Secret Manager `cms-r2-admin-secret-access-key` |
| `PUBLIC_BUCKET_NAME` | R2 PUBLIC bucket | no | R2 bucket name |
| `CMS_BUCKET_BASE_URL` | public URL of the CMS bucket (`DeliveryStatus.baseUrl`) | no | GCS public/CDN URL of `GCS_CMS_BUCKET` |
| `GCP_PROJECT_ID` | GCP project | no | `crparent-cms` (POC) |
| `GCP_REGION` | Cloud Run / Cloud SQL region | no | the region of the service |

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
