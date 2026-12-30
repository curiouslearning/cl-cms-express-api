# DEVSPEC — Curious Learning CMS (API)

**Status:** v0.69 (Git Issue #57) · **Last updated:** 2026-12-31
**Trace targets:** PRD v0.50 (R-01…R-66) · UISPEC v0.2 · TESTSPEC v0.73

This document is the source of truth for how the CMS API (`cl-cms-express-api`) behaves: its stack, configuration,
access model, stored data, every feature's routes and rules, the formats outside systems depend on, and how it is
built and deployed. Why the product exists and the requirement ids (R-01 to R-66) are in the PRD; what staff see is in
the UISPEC; how each rule is checked is in the TESTSPEC.

Written from reading the code at `934e6fe` (`main`); not checked by running the app, except where a section says so.
No section was checked by running the app. Where a detail could not be confirmed from the code, the text says so.

---

## 1. How to read this document

- Paths are relative to the repository root. Code is cited by path, never by line.
- "Editor" means role `admin` or `user` (`EDITOR_ROLES` in `src/shared/auth/auth.ts`). "Admin" means `admin` only
  (`ADMIN_ROLES`). "Any role" means any signed-in caller, contributors included.
- Route tables give the path relative to the feature's mount (section 6.2). "Access" in the mount table is the mount's
  guard; "Roles" in a route table is the route's own `requireRole`.
- Error codes are the `code` of the error envelope (section 7). A Zod failure on params, query or body is always
  `400 VALIDATION_ERROR`; route tables do not repeat it unless it carries a specific message.
- Two publish models exist side by side. The **v2 model** (`v2-format`, `v2-publish`, `revisions`, `language-apps`,
  `language-assets`) is current. The **old model** (`manifests`, `publishing`, the channels and promote/demote of
  `content-items`) still runs and is described as it is, marked "old model".
- The CMS holds no learner data (R-43). It stores content, language assets and staff accounts (emails, roles, tokens,
  sessions).

## 2. Stack and versions

From `package.json` (`"type": "module"`, `engines.node >= 22`) and `.specify/memory/constitution.md`.

| Concern | Choice and version |
|---|---|
| Runtime | Node.js 22 (`node:22-bookworm-slim` image; CI pins `22.23.3`), ES modules |
| Language | TypeScript `^6.0.3`, strict; ESLint `^10.11.0` with typescript-eslint `^8.71.0` (`strictTypeChecked`) |
| HTTP | Express `^5.2.1` (async errors propagate natively) |
| Validation | Zod `^4.6.7`; Ajv `^8.20.0` (JSON Schema 2020-12 for v2 files and gameplay documents) |
| Data | PostgreSQL 16 through Drizzle ORM `0.45.3` and drizzle-kit `0.31.11` on `pg` `8.23.0`; Cloud SQL connector `1.12.0` (parked option) |
| Storage | Local folders or Google Cloud Storage through `@google-cloud/storage` `8.3.0` |
| Uploads | `busboy` `^1.6.0` (multipart), `yauzl` `3.4.0` (ZIP read to the content store), `fflate` `^0.8.3` (in-memory ZIP for previews) |
| Auth | `jsonwebtoken` `9.0.3` (Firebase ID token verification) |
| MCP | `@modelcontextprotocol/sdk` `1.32.2` |
| Build | Vite `^8.3.8` SSR build to `dist/server.js` (and `dist/db.js`); `tsx` `^4.23.15` for dev and scripts |
| Tests | Jest `^30.5.2`, ts-jest, jest-cucumber `^4.5.0` (Gherkin), supertest `^7.3.0`, jest-junit |

Path aliases `@/*` (src) and `@test/*` (test) are declared in `tsconfig.json` and `jest.config.ts`; `vite.config.ts` defines only `@`.

## 3. Architecture

### 3.1 Layout

| Path | What it holds |
|---|---|
| `src/server.ts` | Process entry: env, database, stores, `createApp`, `startCms`, listen, signals (section 5) |
| `src/app.ts` | Composition root: `buildCms` builds every feature and wires ports; `createAppWithCms` builds the Express pipeline; `startCms` does start-up work |
| `src/config/env.ts`, `src/config/app-options.ts` | Environment schema and its mapping to app options (section 4) |
| `src/features/<name>/` | One folder per feature (section 3.2) |
| `src/workflows/seed-language-from-template.ts` | The only workflow: ordered steps across features, no triggers |
| `src/shared/auth` | Roles, auth provider, `requireAuth`, `requireRole`, `requireSession` |
| `src/shared/http` | Errors, error handler, CORS, security headers, rate limits, logging, multipart, media types, public base |
| `src/shared/data` | `repositories.ts` (mock and Postgres repository sets), unit of work, asset registry types, collation (`compareText`, the root collation every text list order uses, never the host locale; languages, engines, slugs and apps since Git Issue #68), fingerprints, keyed locks |
| `src/shared/db` | Drizzle client, schema index, migrations, rollback, seed, reset, deployment marker, db CLI |
| `src/shared/storage` | `ObjectStore` port and its memory, local and GCS drivers |
| `src/shared/zip` | Streaming ZIP reader (`yauzl`) with entry checks |
| `src/shared/state-machine` | Generic state machine, status column helper, `_states` router, `<domain>_change_status` MCP tool factory |
| `src/shared/cdn/cdn-purger.ts` | CDN purge port and its no-op |
| `src/shared/cdn/cloudflare-cdn-purger.ts` | the Cloudflare purge (Git Issue #49), the no-op while a setting is missing |
| `src/shared/runtime` | `.env` loader, shutdown controller |
| `drizzle/`, `drizzle/down/` | Migrations (ups generated, downs hand-written) and the journal |
| `docs/openapi.yaml` | REST contract (version `0.4.0`), checked against the mount table by the contract test |
| `docs/mcp-tools.md`, `docs/claude-connector.md`, `docs/migrations.md`, `docs/deploy.md`, `docs/language-asset-sets.md` | Operator and integrator docs |
| `docs/game-developer-spec/` | The public game developer spec (section 30) |

### 3.2 Feature folders

Each feature folder has `index.ts` (the module factory and public API), `<f>.routes.ts` (HTTP only),
`<f>.service.ts` (rules, dependencies injected), `<f>.repository.ts` (async interface), `.repository.mock.ts`
(in-memory), `.repository.postgres.ts` (Drizzle), `.schema.ts` (tables), `.validation.ts` (Zod), `.types.ts`,
`.fixtures.ts` and `__tests__/`. Features with MCP tools have an `mcp/` folder. Nothing outside a feature imports
anything but its `index.ts`; `src/features/__tests__/architecture.feature` enforces this.

Feature folders at `934e6fe`: `activity-library`, `apps`, `content-items`, `developer-spec`, `engines`, `health`,
`language-apps`, `language-assets`, `languages`, `library`, `manifests`, `mcp`, `mcp-oauth`, `mcp-tokens`, `phonics`,
`previews`, `publishing`, `requirements`, `revisions`, `session`, `users`, `v2-format`, `v2-publish`. Added since:
`home` (Git Issue #111, section 38), `game-manifests` (Git Issue #121, section 39), `review` (Git Issue #61, section 41),
`recording-worklist` (Git Issue #41, section 42), `groups` (Git Issue #65, section 43),
`review-assignments` (Git Issue #62, section 44).

### 3.3 Composition root and ports

- `buildCms` (`src/app.ts`) builds each module with its repository and its cross-feature **ports**: plain functions
  such as `languageExists(code)`, `engineExists(slug)`, `appExists(id)`, `onChange(reason)`. Features never import
  another feature's internals. Some ports are closures over modules built later in `buildCms` (for example phonics
  calls `apps.references.usages`); they are only called after both exist.
- `onChange(reason)` is wired to `publishing.scheduleRebuild` (old model) for languages and engines. For content items
  it first runs `manifests.reconcileAllDevelopment()`, then `scheduleRebuild`.
- REST routes and MCP tools share the same deps objects, so both apply the same rules (R-38).
- Each feature section lists its ports.

### 3.4 Data source

- `DATA_SOURCE=mock` (the default, `npm test`, CI `gates`): in-memory repositories seeded from each feature's fixtures
  (`createMockRepositories` in `src/shared/data/repositories.ts`). Data is lost on restart.
- `DATA_SOURCE=postgres`: Drizzle repositories on one `pg` pool (`createPostgresRepositories`). Each Postgres
  repository must behave like its mock: same results, order, "not found" and "taken" outcomes, atomic writes. Ordering
  ties are kept with `seq` columns; sorting uses shared comparators in JS.
- `repositories.objects` (private uploads) and `repositories.contentObjects` (public content store) are always passed
  in by `src/server.ts` from the storage settings (section 8.3).
- `repositories.unitOfWork` and `repositories.registryWriter` serve the library bulk import (section 14).

## 4. Configuration

`src/server.ts` first loads `.env` (or the file named by `ENV_FILE`) into `process.env` for keys the real environment
does not set, then validates with `loadEnvOrExit` (`src/config/env.ts`). Any invalid variable logs one
`start-up failed` line and exits 1. `.env` is never committed; `env.README.md` documents each variable and a test
checks it stays in step with `env.ts` and `.env.example`.

### 4.1 Server variables

| Variable | Meaning | Default |
|---|---|---|
| `NODE_ENV` | `development`, `test` or `production`. `production` turns on Secure cookies and HSTS, turns off localhost CORS, and adds the checks below | `development` |
| `PORT` | Listen port | `5713` (the image sets `3000`) |
| `DATA_SOURCE` | `mock` or `postgres` | `mock` |
| `OBJECT_STORE_DRIVER` | `local` or `gcs`, for both stores | `local` |
| `OBJECT_STORE_DIR` | Folder of the local private uploads store | `data/objects` |
| `GCS_CMS_BUCKET` | Private uploads bucket; required with `gcs` | unset |
| `GCS_CONTENT_BUCKET` | Public content bucket; required with `gcs`; must differ from `GCS_CMS_BUCKET` | unset |
| `CONTENT_PUBLIC_BASE_URL` | Public base of the content bucket; required with `gcs`; https; on `storage.googleapis.com` it must be `/<GCS_CONTENT_BUCKET>/`; no query, fragment or credentials; stored with one trailing slash | unset |
| `CORS_ORIGINS` | Comma-separated origins allowed with credentials | empty |
| `PUBLIC_API_BASE` | Origin used in public URLs and as the OAuth issuer; trailing slashes removed; no query, fragment, user name or password | unset (request origin) |
| `TRUST_PROXY` | Express `trust proxy` hop count | `0` (the image sets `1`) |
| `AUTH_PROVIDER` | `mock` or `firebase` | `mock` |
| `ALLOW_MOCK_AUTH` | Required (`true`) to run `mock` auth with `NODE_ENV=production` | `false` |
| `REVIEWERS_ENABLED` | Whether the review flow is on: an admin may give anyone a reviewer role (Git Issue #61, sections 6.4 and 10.2), and review assignments exist (Git Issue #62, section 44) | `false` |
| `CMS_DEPLOYMENT` | Deployment name, `^[a-z][a-z0-9-]{0,31}$`, never `none`, never trimmed. Marks the database; `test` adds the test admins | unset |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error` or `silent` | `info` |
| `RATE_LIMIT_ENABLED` | Per-IP limits on or off | `true` |
| `RATE_LIMIT_MAX` | General `/api` requests per IP per minute | `300` |
| `RATE_LIMIT_AUTH_MAX` | Sign-in, token creation and OAuth token paste per IP per minute (shared) | `10` |
| `RATE_LIMIT_OAUTH_MAX` | OAuth register, token and revoke per IP per minute | `60` |
| `MCP_ENABLED` | Serve `/api/mcp` and OAuth. Unset means true outside production; **required** in production | see left |
| `MCP_RATE_MAX` | MCP POSTs per owner per minute | `120` |
| `MCP_WRITE_RATE_MAX` | MCP non-read tool calls per owner per minute | `30` |
| `MCP_MAX_RESULT_BYTES` | Largest value `app_contents_get` and `app_contents_prepare_version` return whole | `262144` |
| `MCP_UPSERT_CONCURRENCY` | `library_upsert_assets` applies running at once | `1` |
| `PACK_MAX_FILES` | Most files in one uploaded pack | `2000` |
| `PACK_MAX_BYTES` | Most unpacked bytes in one pack | `314572800` (300 MiB) |
| `SHUTDOWN_TIMEOUT_MS` | Time in-flight requests get after SIGTERM | `10000` |
| `MIGRATE_LOCK_TIMEOUT_MS` | How long `db:migrate` waits for a lock another query holds before it gives up (section 33); the server does not read it | `5000` |
| `ENV_FILE` | File loaded before validation | `.env` |

### 4.2 Database variables (read only when `DATA_SOURCE=postgres`, and by the db scripts)

| Variable | Meaning | Default |
|---|---|---|
| `DATABASE_URL` | `postgres://` or `postgresql://` URL. A secret outside local development | required unless Cloud SQL |
| `DATABASE_PASSWORD_FILE` | File holding only the password (one trailing newline dropped); refused if the URL already has a password | unset |
| `CLOUD_SQL_CONNECTION_NAME` | `project:region:instance`; switches to the Cloud SQL connector with IAM auth (then `DATABASE_URL` and `DATABASE_PASSWORD_FILE` must be empty) | unset |
| `DB_IAM_USER` | Service account email without `.gserviceaccount.com` | required with Cloud SQL |
| `DB_NAME` | Database name | required with Cloud SQL |
| `CLOUD_SQL_IP_TYPE` | `PUBLIC`, `PRIVATE` or `PSC` | `PUBLIC` |
| `PG_POOL_MAX` | Pool size per instance. Start-up refuses `PG_POOL_MAX <= 2 x MCP_UPSERT_CONCURRENCY` and warns below `2 x MCP_UPSERT_CONCURRENCY + 2` | `8` |
| `PG_POOL_IDLE_MS` | Idle connection lifetime | `30000` |
| `PG_POOL_CONNECT_TIMEOUT_MS` | Connect timeout | `10000` |

### 4.3 Firebase variables (read only when `AUTH_PROVIDER=firebase`; public web values, not secrets)

| Variable | Meaning |
|---|---|
| `FIREBASE_PROJECT_ID` | Project that signs ID tokens (`aud`), 6 to 30 characters |
| `FIREBASE_WEB_API_KEY` | Web API key embedded by the SPA |
| `FIREBASE_AUTH_DOMAIN` | Host serving the sign-in helper |
| `FIREBASE_TENANT_ID` | Identity Platform tenant; empty means a dedicated project |

### 4.4 Other variables

- `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_CACHE_PURGE_TOKEN` (secret), with `CONTENT_PUBLIC_BASE_URL`, switch on the CDN
  purge (section on Publish, step 6; Git Issue #49). Trimmed, empty means unset, never required. A zone id that is not
  letters and digits stops start-up (the message does not repeat it). With only one of the two `CLOUDFLARE_` settings
  set, start-up logs one warning, `the CDN purge is off: a Cloudflare setting is missing`, naming the missing one.
- `FTM_SOURCE_DIR` is read only by `db:seed:ftm` (`src/features/phonics/phonics.seed-ftm.ts`); default
  `../Curious-Learning-Deploy/bundled-content/engines/ftm/lang/english`.
- `env.README.md` section 2 lists variables planned for backends that do not exist (R2, session
  secret). The server does not read them.
- Fixed in code, not configurable: upload limits (ZIP 200 MiB, icon 2 MiB, library media 5 MiB), JSON body limits
  (section 6.6), preview TTL, OAuth lifetimes, the template language `en`.

## 5. Start-up and shutdown (R-45)

### 5.1 Start-up sequence (`src/server.ts`)

1. Load `.env` / `ENV_FILE`; validate the environment; exit 1 on any problem.
2. Create the logger at `LOG_LEVEL`; warn if the pool is tight (section 4.2).
3. Postgres mode: open the pool (or the Cloud SQL connector). Failure logs `start-up failed` with a description
   without the password, and exits 1.
4. Create the repositories, the private store (seeded with the fixture blobs on the local driver) and the content
   store (never seeded; keys checked by `assertContentKey`).
5. `createApp(...)`: `buildCms` wires features and reads the game developer spec. A `DeveloperSpecLoadError` logs one
   line, closes the database and exits 1.
6. `startCms(...)`: with `CMS_DEPLOYMENT=test`, insert the fixed test admins (`src/features/users/users.test-seed.ts`)
   if absent; give each language without a language manifest one made from its app list (section 39.4; a failure
   stops the start-up); reconcile the protected `all-development` manifest (old model); run the apps start-up sync (orphan sweep,
   legacy schema import and activation, adoption of the previous release's writes; one app's failure is logged and
   does not stop start-up).
7. Postgres mode: write the deployment marker (`cms_deployment.marker`) when `CMS_DEPLOYMENT` is set. Any failure in
   steps 6 and 7 in Postgres mode logs one line and exits 1.
8. Listen on `PORT`; log `server listening` with port, `NODE_ENV`, data source and auth provider. A listen error
   (port in use, no permission), which Express 5 passes to the listen callback, logs `start-up failed` with the reason,
   closes the database pool and exits 1 (Git Issue #74).

### 5.2 Shutdown (`src/shared/runtime/shutdown.ts`)

- First SIGINT or SIGTERM: mark draining (readiness answers 503, every response gets `Connection: close`), abort the
  shutdown signal (running pack extractions stop and clean up; a running publish stops at its next fence with
  `PUBLISH_INTERRUPTED`), stop accepting connections, close idle keep-alive sockets, wait for in-flight requests, then
  close the pool and connector and exit 0.
- If that takes longer than `SHUTDOWN_TIMEOUT_MS`, exit 1. A failed close exits 1. A second signal exits 1 at once.

## 6. HTTP pipeline and access model (R-01, R-02, R-05, R-41, R-45)

### 6.1 Middleware order (`createAppWithCms` in `src/app.ts`)

1. `x-powered-by` disabled. Request logger: assigns `X-Request-Id` (an incoming value matching `^[A-Za-z0-9._-]{1,64}$`
   is reused, else a UUID) and logs one JSON line per response.
2. `Connection: close` while draining.
3. `trust proxy` = `TRUST_PROXY`.
4. Security headers on every response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
   `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, and in
   production `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Routes that serve HTML (previews,
   OAuth authorize page) replace the CSP.
5. Cache-Control: a mount's own `cacheControl` if set; otherwise every `/api` path that is not an any-origin path gets
   `private, no-store`. Routes may override it (downloads, previews).
6. CORS (section 6.7).
7. Global JSON parser, 100 kB, skipped for mounts with their own limit (`/api/apps`, `/api/mcp`; matched ignoring
   case).
8. Rate limiters (section 6.5).
9. Session renewal (section 9.2): every `/api` request outside the public mounts (`/api/me` excepted: it renews),
   without an `Authorization` header and (in tests) without the test header, that carries the session cookie. Public
   mounts (`/api/session`, the any-origin public reads, previews, OAuth) never renew, so their responses, which may be
   cached, never carry a `Set-Cookie` (Git Issue #70).
10. Each mount: disabled mounts answer 404 before any guard; otherwise guards for its access level (for `signed-in`
   and `session`: `requireAuth`, the `Origin` check of section 6.3, then `requireSession` for `session`), for
   `signed-in` and `session` the audit log's change handler (`recordChanges`, section 40.3, Git Issue #118), `beforeBody`
   handlers, its own JSON parser, the NUL check, then the router. The NUL check (`refuseNul` in
   `src/shared/http/nul.ts`, Git Issue #149) refuses U+0000, which Postgres text cannot hold, in the URL path (as
   `%00`), the query (keys and values) and the JSON body (every string and every key, at any depth) with `400
   VALIDATION_ERROR` (section 7.2). It runs on every mount except `/api/mcp` and the three OAuth mounts
   (`Mount.nulCheck: false`), which refuse U+0000 in their own formats (sections 28.3 and 29.2). A multipart body is
   read by its route through `parseMultipart` (`src/shared/http/multipart.ts`), which refuses U+0000 in a text field
   or a file name the same way once the body is read (the field named; for a file name "A file name must not contain
   the NUL character (U+0000)"), and removes the temporary files. File bytes are never checked.
11. 404 handler (`Route <METHOD> <path> not found`), then the error handler (section 7).

### 6.2 Mount table

| Path | Access | Feature | Notes |
|---|---|---|---|
| `/health` | public | `health` | Outside `/api`: no rate limit |
| `/api/me` | public | `session` | |
| `/api/session` | public | `session` | Auth rate limit on POST |
| `/api/users` | session | `users` | Admin only on every route |
| `/api/engines` | signed-in | `engines` | |
| `/api/engine-slugs` | signed-in | `engines` | |
| `/api/core-slugs` | signed-in | `engines` | |
| `/api/languages` | signed-in | `languages` | Five routers share this path, in order: languages, language assets, the recording worklist (section 42), language apps, draft previews (section 17) |
| `/api/game-manifests` | signed-in | `game-manifests` | Writes for editors (section 39) |
| `/api/groups` | signed-in | `groups` | Writes for editors with a session (section 43) |
| `/api/review-assignments` | signed-in | `review-assignments` | A change and an answer need a session (section 44); off (404) until `REVIEWERS_ENABLED` |
| `/api/content-items` | signed-in | `content-items` | |
| `/api/activity-library` | signed-in | `activity-library` | |
| `/api/home` | signed-in | `home` | Read only, every role (section 38) |
| `/api/review` | session | `review` | Reviewers only, read only: the one mount with `reviewers: true` (section 41) |
| `/api/manifests` | signed-in | `manifests` | Old model |
| `/api/graphemes` | signed-in | `phonics` | |
| `/api/phonemes` | signed-in | `phonics` | |
| `/api/words` | signed-in | `phonics` | |
| `/api/library` | signed-in | `library` | |
| `/api/syllables` | signed-in | `library` | |
| `/api/sentences` | signed-in | `library` | |
| `/api/ui-texts` | signed-in | `library` | Approval needs a session (section 14.3) |
| `/api/requirements` | signed-in | `requirements` | |
| `/api/mcp-tokens` | session | `mcp-tokens` | Auth rate limit on POST |
| `/api/mcp` | token | `mcp` | 8 MB JSON, compressed bodies refused (415), per-owner request limit before the body; off with `MCP_ENABLED=false` |
| `/.well-known/oauth-protected-resource` | public | `mcp-oauth` | `Cache-Control: no-store`; off with MCP |
| `/.well-known/oauth-authorization-server` | public | `mcp-oauth` | `Cache-Control: no-store`; off with MCP |
| `/api/oauth` | public | `mcp-oauth` | Off with MCP |
| `/api/apps` | signed-in | `apps` | 5 MB JSON parsed after the guard |
| `/api/public/contents` | public | `apps` | Any origin |
| `/api/public/graphemes` | public | `phonics` | Any origin, `Cache-Control: no-cache` |
| `/api/public/words` | public | `phonics` | Any origin, `Cache-Control: no-cache` |
| `/api/public/syllables`, `/api/public/sentences` | public | `library` | Any origin, `Cache-Control: no-cache` (Git Issue #114) |
| `/api/publishing` | signed-in | `publishing` | Old model |
| `/api/revisions` | signed-in | `revisions` | Publish and rollback are session-only on the route |
| `/api/audit-log` | session | `audit-log` | Read only, admins; a bearer token is refused (section 40) |
| `/api/previews` | public | `previews` | Token in the path is the capability; exempt from the general limit, except that a draft's gameplay document has its own (section 6.5) |
| `/api/public/developer-spec` | public | `developer-spec` | Any origin, `Cache-Control: no-cache` |

The contract test (`src/shared/http/__tests__/contract.feature`) fails when this table, each route's security and its
`x-roles` differ from `docs/openapi.yaml`, when the `Error` schema's code list and the codes the API sends differ
(section 7.2), and when a key of the document is not an OpenAPI or JSON Schema keyword: in a one-line
`{ description: One, two }` YAML ends the text at the comma and reads the rest as a key, so such a text is quoted. It
fails too when a key, outside the content of example data, has no value (what is left when the rest is itself a keyword; `default: null` is one, a `default`
alone is not, Git Issue #178), and when a description or summary is cut at an unquoted ` #`, which starts a comment, or
leaves a bracket or backtick open (Git Issue #171). A comment meant as one looks the same, so it
goes on a line of its own. A half-open range (`[from, to)`) counts as closed (Git Issue #178).

### 6.3 Access levels and credentials

| Level | Guard | Accepts | Refusal |
|---|---|---|---|
| `public` | none | anyone | none |
| `signed-in` | `requireAuth` | session cookie or REST bearer token (`crmcp_…`) | 401 `UNAUTHENTICATED` |
| `session` | `requireAuth` + `requireSession` | session cookie only | 401, or 403 `FORBIDDEN` "This action requires a signed-in session" for a bearer token |
| `token` | `requireToken` | `Bearer crmcp_…` or an OAuth access token `Bearer crmcpat_…` | 401 with `WWW-Authenticate` (section 28) |

- **Reviewers** (Git Issue #61): `guardsFor` adds `requireStaff()` right after `requireAuth` on every `signed-in` and
  `session` mount that does not set `reviewers: true`, so a reviewer is answered 403 `FORBIDDEN` "Reviewers can only use
  their review pages" before the body is read. A new mount is closed to them until someone opens it. An opened mount's
  routes still name their roles with `requireRole`.
- Strategies run in order: bearer, test header (only when the test harness enables it), session cookie. A present
  `Authorization` header decides alone: an invalid bearer makes the request anonymous even with a valid cookie.
- Every request re-reads the allowlist (`UserDirectory` in `src/features/users/users.directory.ts`): the user must be
  active, and the session or token must have been created at or after the user's current allowlist entry. The role
  is always read live.
- Some routes add `requireSession()` themselves under a `signed-in` mount, before the role check: publish, rollback,
  promote, demote, promoting a manifest to QA and moving it back (39.6), old-model publish and rebuild requests, deleting a version, removing superseded versions, creating
  a preview, approving UI text, accepting or discarding a gameplay document's draft (19, Git Issue #120) or a library
  media draft (14, Git Issue #83), and activating a schema version or the deprecated schema reload (19, Git Issue #83)
  (R-05).
- `X-Mock-User` (`src/features/users/users.auth.mock.ts`) is honoured only when `testIdentity` is passed to
  `createApp`; `appOptionsFromEnv` never passes it, so a server process never honours it.

- **Origin check** (`src/shared/http/origin-check.ts`, Git Issue #68): on `signed-in` and `session` mounts, a `POST`,
  `PUT`, `PATCH` or `DELETE` made with a `session` credential (the test header counts) and carrying an `Origin` header
  is refused with 403 `FORBIDDEN` "This change must come from the CMS's own site" unless the origin is trusted: it
  equals the request's own origin, `${req.protocol}://${Host}` (the scheme honours `TRUST_PROXY`, so behind the load
  balancer it is `https`, and `http://<host>` is not trusted by the HTTPS API), it is the `PUBLIC_API_BASE` origin, or
  CORS allows it (section 6.7: `CORS_ORIGINS`, and localhost outside production, which keeps plain-http local
  development working). `Origin: null` and unparsable values are untrusted. Without an `Origin`, `Sec-Fetch-Site` is an
  allow-list: absent, `same-origin` or `none` passes, any other value is refused the same way; a change with neither header, reads and bearer tokens are not
  checked. Public mounts (`/api/session`, `/api/oauth`, previews) are not checked.

### 6.3.1 What a bearer token can change (Git Issue #83)

The rule: nothing a token does reaches the apps before a signed-in person publishes or accepts it. A token acts as at
most `user` (section 6.4), so admin-only routes (schema apps, requirements writes, users) are out of its reach on REST.
Through MCP, an `edit` token whose owner is an admin also calls the admin tools (section 28.2, Git Issue #113). Every
write a token can make, and how it is closed:

| Writes a token can make | What changes | Reaches the apps | Closed by |
|---|---|---|---|
| Uploads (`POST /api/content-items`, any token: an `upload` token whoever owns it, or an `edit` token) | A new version with who sent it and its checksum, extracted to create-only pack paths; an engine upload may change engine settings | The extracted files are public at once under their new item id; the version reaches devices once a language manifest pins it (section 39), at the next Publish | **Accepted by decision** (22 Dec 2026): the extraction at upload time stays, and tokens keep uploading (game developers' `upload` tokens); only a contributor signed in to the CMS is refused (16.1) |
| Version notes, slugs, engine settings, languages, language app changes (the language manifest, section 21) | CMS rows | At the next Publish (or never) | Publish |
| Old-model manifests | CMS rows; no files written | Never | Not served |
| Library text assets, snapshots, UI text import and translations, UI text recordings | CMS rows and UI text files | Never through Publish (UI text never reaches published files); a syllable's or sentence's text reaches a document only when it is saved or re-resolved | Not served |
| Gameplay documents (`/api/apps/:id/contents…` writes, `app_contents_*` tools) | Pending drafts (in `app_content_drafts`, never a version); a rename | When a person signed in with a session accepts the draft (section 19, Git Issue #120); a rename is a CMS row | **Draft** |
| Letter pictures, grapheme sound, word, syllable and sentence recordings (REST `PUT …/image`, `PUT …/audio`; `library_set_image`, `library_set_audio`) | Pending media drafts (in `library_media_drafts`); the asset's file is unchanged | When an editor signed in with a session accepts the draft (section 14, Git Issue #83) | **Draft** |
| Review states and comments of assets and recordings (REST `POST /api/library/…/reviews`; `library_add_review`) | Entries in `library_reviews`: `aiChecked` and comments only, never over a person's `nativeReviewed` or `problemFound` (section 14, Git Issue #40) | Never: nothing served or published reads them | Not served; any other state is **Refused** (403 `FORBIDDEN`) |
| Review assignments (REST `POST /api/review-assignments`; `review_assignments_create`) | A list of assets a person is asked to review (`review_assignments`, `review_assignment_checks`); no review state (section 44, Git Issue #62) | Never: nothing served or published reads them | Not served; listing who can be assigned, changing, cancelling and answering are **Refused** (403 `FORBIDDEN`): only the assigned person, signed in, answers |
| Removing a served picture or recording, deleting a grapheme, sound, word, syllable or sentence that holds one | Nothing | Never | **Refused** (403 `FORBIDDEN`); a removal with no served file, and a delete of an asset with none, are allowed (they change nothing the apps get) |
| Schema apps and schema versions (`apps_*` admin tools, an admin's `edit` token only) | Apps and inactive schema versions | Never: no tool activates a version, and saving an app's first version (active at once) is refused | **Refused** (Git Issue #83): activation is session-only (19) |
| Requirement lists (`requirements_*` admin tools, an admin's `edit` token only) | Requirement versions and activations | Not served to the apps; the checks and each language's asset set use the list in force from then on | Not served |

Groups (section 43) are not in the table: every group write is session-only, so a token gets 403.

Gameplay documents are closed by Git Issue #120 (section 19, "Drafts"): a token's create, data change and re-resolve
store a pending draft that only a person signed in with a session accepts, and adopt nothing; a token may not move a
document to another language, delete any document but a proposed one, or write data to an app without schema versions
(403 `FORBIDDEN`). Library media and schema activation are closed by Git Issue #83 (sections 14 and 19), as the product
owner decided on 22 Dec 2026.

One path stays **open**, left for the removal of the old publishing flow (Git Issue #45):

- **Rebuild requests**: a token's write that calls `onChange` still schedules an old-model rebuild through
  `publishing.scheduleRebuild` (`publishing.service.ts`), although the rebuild request route itself is session-only.

### 6.4 Roles and token caps

| Role | Rank | Allowed |
|---|---|---|
| `admin` | 2 | Everything |
| `user` | 1 | Everything except user administration, admin-only game setup (schema apps, requirements writes) and other people's tokens |
| `contributor` | 0 | Uploads with a token only (signed in to the CMS, refused since Git Issue #83), slug reservation, previews, reads |
| `asset-reviewer`, `game-reviewer` | -1 | Outside reviewers (Git Issue #61): their reads under `/api/review` (section 41) and nothing else |

`STAFF_ROLES` and `REVIEWER_ROLES` (`src/shared/auth/auth.ts`) make up `ROLES`. No token of a reviewer works: `principalOf`
answers nobody for one (REST, MCP and the connector share it; a token from an earlier staff role is
deleted when they become a reviewer, and before they are staff again, section 10.2; the connector grants of a deleted token are
refused and expire), `POST /api/mcp-tokens` is closed to them, and MCP's `mayCall` refuses every tool to a
reviewer owner as a second lock.

**Where reviewers are let in.** One place: an admin adds the person with a reviewer role, `POST /api/users` or a role
change with `PATCH` (section 10), and only where `REVIEWERS_ENABLED` is on. It is off by default, so on every environment
nobody can be given a reviewer role until it is switched on there; no fixture, seed or start-up step adds one. Switching
it off again gives nobody anything more, but keeps the reads of reviewers already stored: remove them to close it.

Switch it on only when the product owner says so (after cutover, decided 28 Dec 2026) **and** the previous release
already contains Git Issue #61. An image from before these roles treats a stored reviewer as an editor (a role it cannot
rank counts as `user`): they could create an `edit` token and change content. A rollback starts that image before it
rolls the schema back, so the down migration's guard does not protect (section 33).

A bearer token acts as `lowerRole(owner's current role, cap)`, where an `edit` token is capped at `user` and an
`upload` token at `contributor` (`TOKEN_ROLE` in `src/features/mcp-tokens/mcp-tokens.principal.ts`). An `upload` token
still uploads packs, whoever owns it (Git Issue #83, decided 22 Dec 2026: game developers' tokens keep working), with a
contributor's upload rules; only a contributor signed in to the CMS is refused the upload. An admin's edit
token therefore acts as `user` on REST and for every MCP tool but the admin ones. The principal also carries the
owner's own role (`ownerRole`), read again on every request, and only MCP's `admin` level reads it (section 28.2, Git
Issue #113): an admin's `edit` token may call the admin tools, and loses them as soon as its owner is demoted. A
deactivated owner's token, an admin's included, is answered 401 before any tool runs.

### 6.5 Rate limits (`src/app.ts`, `src/shared/http/rate-limit.ts`)

Fixed one-minute windows, counted in process memory per instance, keyed by `req.ip` (which honours `TRUST_PROXY`).
Every limited response carries `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`; a refusal adds
`Retry-After` and answers 429 `TOO_MANY_REQUESTS`.

| Bucket | Default | Applies to |
|---|---|---|
| General | 300/IP | Every `/api` path except `/api/previews`, `/api/mcp`, `/api/oauth/register`, `/api/oauth/token`, `/api/oauth/revoke` |
| Draft preview document | 60/IP, never more than the general limit | `GET /api/previews/<token>/cms-draft/content.json`, in any spelling of the path (Git Issue #57): each read resolves the whole document against the library |
| Auth | 10/IP, one shared bucket | `POST /api/session`, `POST /api/mcp-tokens`, `POST /api/oauth/authorize` |
| OAuth clients | 60/IP | `POST /api/oauth/register`, `/token`, `/revoke`; the 429 is an OAuth body `temporarily_unavailable` |
| MCP refusals | 300/IP (sized like the general limit) | Refused `/api/mcp` credentials, counted after the lookup |
| MCP requests | 120/owner | Every POST to `/api/mcp` after the token guard, before the body |
| MCP writes | 30/owner | `tools/call` of a non-read tool or an unknown tool name |

`RATE_LIMIT_ENABLED=false` turns off the per-IP buckets and the refusal counter; the MCP per-owner buckets remain.

### 6.6 Body limits

| Where | Limit |
|---|---|
| Global JSON | 100 kB (`DEFAULT_JSON_LIMIT`) |
| `/api/apps` JSON | 5 MB (`APPS_JSON_LIMIT`), parsed after the guard |
| `/api/mcp` JSON | 8 MB (`MCP_JSON_LIMIT`), not inflated |
| OAuth authorize form | urlencoded, 16 kB, 32 parameters |
| Upload ZIP / icon | 200 MiB / 2 MiB (multipart, `content-items`) |
| Library media file | 5 MiB (multipart field `file`, or base64 through MCP) |
| Pack contents | `PACK_MAX_FILES`, `PACK_MAX_BYTES` |

### 6.7 CORS (`src/shared/http/cors.ts`)

- Credentialed CORS for origins in `CORS_ORIGINS`, plus any `http(s)://localhost` or `127.0.0.1` origin outside
  production. Allowed methods `GET, POST, PUT, PATCH, DELETE, OPTIONS`; allowed headers `Authorization`,
  `Content-Type`, `Idempotency-Key`, `X-Request-Id`; exposed `Location`, `Retry-After`, `X-Request-Id`, `RateLimit-*`;
  preflight max age 600 s. Other origins get no CORS headers.
- Any-origin paths (`/api/public/contents`, `/api/public/graphemes`, `/api/public/words`, `/api/public/syllables`,
  `/api/public/sentences`, `/api/public/developer-spec`): `Access-Control-Allow-Origin: *` without credentials, exposing
  `X-Content-Schema-Version`, preflight methods `GET, OPTIONS`.
- A preflight (an OPTIONS request with `Access-Control-Request-Method`) ends with 204. Any other OPTIONS request goes on to the router.
- The same origin rule (plus the request's own origin, scheme included, and `PUBLIC_API_BASE`) decides the `Origin` check on signed-in
  changes (section 6.3).

### 6.8 Logging

JSON lines `{ time, level, msg, ...fields }` (`src/shared/http/logging.ts`). One `request completed` line per
response: method, path without query, status, duration, user email, credential kind (5xx at `error`). Headers and
query strings are never logged. Secrets are redacted: JWTs, `crmcp_` tokens, preview tokens in paths, any 32+
character base64url run except UUIDs, and the sign-in `idToken` field. The `tool` field keeps an MCP tool name however
long (a tool name, `^[a-z][a-z0-9_]{0,63}$`; anything else in it is redacted as other text), so `mcp tool write`,
`denied` and `failed` lines name the tool (Git Issue #55).

An error is logged as `{ name, message }` (`errorFields`), and an `Error` placed in any field of a line the same way:
the error handler's lines, MCP's `mcp tool failed`, the audit log's, revisions', the Home summary's and the start-up
sync's warnings are built so. A few lines log the message of an error that cannot quote a request value: the readiness
check (`select 1`), the deployment mark, the object store's deletes and writes, the pool and shutdown. A
database error (the pg driver's own, drizzle's `DrizzleQueryError` around it, or any error whose `cause` is a driver
error) is logged only by its name, SQLSTATE `code`, `routine`, `table`, `column` and `constraint`, those it has: never
its message, `detail` or hint, nor the query's parameters, which can quote request values and emails (Git Issue #149).
The database's own message (Postgres's text for the error) is left out as well, as it can quote a value too. A stack, at
debug level, keeps only its frames. drizzle-orm 0.45 does not set `DrizzleQueryError`'s name, so it is recognised by
its class and by its cause, not by its name.

## 7. Error handling (R-41)

### 7.1 Envelope

Every REST error is `{ "error": { "code": string, "message": string, "details"?: unknown } }` with the HTTP status.
OAuth endpoints answer RFC 6749 bodies `{ "error", "error_description" }` instead. MCP tool errors are described in
section 28.4.

### 7.2 Codes (`src/shared/http/errors.ts`, `error-handler.ts`)

| Status | Code | Raised by |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Any `ZodError` (message "Request validation failed", details = Zod issues) or `ValidationError`; the NUL check (below) |
| 400 | `BAD_REQUEST` | `BadRequestError`; malformed percent-encoding |
| 400 | `MALFORMED_JSON` | Unparseable JSON body |
| 400 | `MALFORMED_BODY` | Body that cannot be read (aborted, bad length, bad compression) |
| 401 | `UNAUTHENTICATED` | No or invalid credential |
| 403 | `FORBIDDEN` | Role or session-only refusal |
| 404 | `NOT_FOUND` | Unknown resource or route |
| 409 | `CONFLICT` | `ConflictError`, `DuplicateError` |
| 409 | `REFERENCED` | `ReferencedError`: a library asset used by live content; details `{ contentCount }` |
| 409 | `INVALID_TRANSITION` | State machine refusal; details `{ from, to, allowed }` |
| 409 | feature codes | `CodedConflictError` (for example `PUBLISH_RUNNING`, `VERSION_IS_LIVE`, `ENGINE_ALREADY_LINKED`, the manifest codes of section 39.3) |
| 413 | `PAYLOAD_TOO_LARGE` | Body or file too large |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Wrong content type, charset or encoding |
| 422 | feature codes | `UnprocessableEntityError` (for example `CONTENT_INVALID`, `MISSING_FILES`, the manifest codes of section 39.3) |
| 429 | `TOO_MANY_REQUESTS` | Rate limits |
| 500 | `CORRUPT_STATE` | A stored status that is not a state of its machine |
| 500 | `INTERNAL_ERROR` | Anything unexpected ("Internal server error"); logged with the error |
| 503 | `SERVICE_UNAVAILABLE` and feature codes | Dependencies down (Google keys, storage), shutdown |

Other middleware's 4xx errors (http-errors style, marked safe to show) keep their status with a generic code:
`UNAUTHORIZED` for a 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `TOO_MANY_REQUESTS` 429 and `CLIENT_ERROR`
for any other; a 400 is `MALFORMED_BODY` when it has no type or one raised while reading the body (aborted, bad
length, bad compression), and `BAD_REQUEST` otherwise.

**U+0000 (Git Issue #149).** The NUL check of section 6.1 answers `400 VALIDATION_ERROR` with a message naming the
part ("The request body cannot contain the NUL character (U+0000)", "The query string …", "The URL path …") and
`details` listing at most 20 places, in document order, as `{ path, message }`: each path is relative to its part, as
the route's own Zod parse gives it (`["displayNameNative"]`, `["segments", 0]`; `[]` for the URL path), with the message
"Must not contain the NUL character (U+0000)"; an object whose key holds U+0000 is named by its own path, "A key must
not contain the NUL character (U+0000)". The parts are checked in the order path, query, body, and the first one
holding U+0000 is reported. Other control characters are not refused there (some features refuse them in their own
fields: app definitions, pack entries, v2 file paths).

The `Error` schema's `code` enum in `docs/openapi.yaml` lists every code in this table and the paragraph above, and
every feature code: 68 codes
(Git Issue #110; the 12 manifest codes of Git Issue #121). The contract test reads the codes the API sends from its source (every file under `src/` outside the
`__tests__` folders: the first string an error's constructor or the error handler's `envelope` gets, and every code the
error handler writes) and fails when a code sent is not listed or a code listed is not sent. MCP tool error codes,
OAuth error bodies, revision warning codes and a stored revision's error code are not envelope codes and are not in it.
A code is written as a string where its error is built (a new error class passes its own code to `super`, and callers
give `CodedConflictError` or `UnprocessableEntityError` the string): the test does not see a code passed through a
variable.

## 8. Stored data (R-42, R-43, R-44)

### 8.1 Conventions

- Tables are defined in each feature's `<f>.schema.ts` and collected in `src/shared/db/schema.ts`.
- Ids are `text`, generated by the app (UUID v4 unless stated). Dates are `timestamp(3) with time zone` through
  `instant()` (`src/shared/db/columns.ts`). Nested values are `json`. There are no foreign keys; dependent rows are
  deleted by the owning service, inside its transaction.
- `seq` columns (`bigserial` or `integer`) keep insertion order for ties.
- Columns below are `not null` unless marked `?`. "Who" columns hold an email unless stated.

### 8.2 Tables

**Accounts and access**

| Table | Columns | Keys and meaning |
|---|---|---|
| `users` | `email`, `id` (default `gen_random_uuid()`), `role`, `note?`, `added_by?`, `auto_add_manifest?`, `review_languages?` (json), `created_at`, `deactivated_at?`, `deactivated_by?` (user id) | PK `email`; unique `id`. The allowlist. Removal sets `deactivated_*`; rows are never deleted by the API. `review_languages` is a list of codes, possibly empty, for a reviewer and null for staff (Git Issue #61) |
| `sessions` | `id` (32 random bytes, base64url), `email`, `created_at`, `name?`, `picture?`, `expires_at?` | Server-side sessions; `expires_at` null = `created_at` + 14 days (rows written before 0034) |
| `mcp_tokens` | `id`, `owner_email`, `name`, `permission` (`upload`/`edit`), `token_hash` (SHA-256 hex), `last4`, `created_at`, `expires_at?`, `seq` | Unique index on `token_hash` (`mcp_tokens_token_hash_key`), index on `owner_email`. `expires_at` null = `created_at` + 90 days. The raw token is never stored |
| `mcp_oauth_clients` | `id`, `client_name?`, `redirect_uris` (json), `created_at`, `first_granted_at?`, `seq` | Registered OAuth clients |
| `mcp_oauth_codes` | `code_hash` (PK), `client_id`, `mcp_token_id`, `redirect_uri`, `code_challenge`, `resource`, `scope`, `expires_at`, `created_at` | Authorization codes, 5 minutes |
| `mcp_oauth_grants` | `id`, `client_id`, `mcp_token_id`, `access_token_hash` (unique), `access_expires_at`, `refresh_token_hash` (unique), `refresh_expires_at`, `resource`, `scope`, `created_at`, `updated_at` | Live access and refresh tokens, hashed |

**Languages and library**

| Table | Columns | Keys and meaning |
|---|---|---|
| `languages` | `code` (PK), `tag_id`, `display_name`, `display_name_native`, `language_in_english_name`, `description`, `created_at`, `status` varchar(32) default `draft`, `script` varchar(32) default `Latin`, `direction` varchar(3) default `ltr` | The API always creates `draft`, and since `0035` so does the column default (Git Issue #73; it was `active`) |
| `graphemes` | `id`, `language_code`, `text`, `notes` default `''`, `image_key?`, `image_type?`, `image_fingerprint?`, `image_bytes?`, `created_at`, `updated_at` | Unique (`language_code`, `text`) |
| `phonemes` | `id`, `language_code`, `label`, `ipa?`, `created_at`, `updated_at` | Unique (`language_code`, `label`) |
| `grapheme_sounds` | `id`, `grapheme_id`, `phoneme_id`, `audio_key?`, `audio_type?`, `audio_fingerprint?`, `audio_bytes?`, `sort_order`, `created_at`, `updated_at` | Unique (`grapheme_id`, `phoneme_id`): a letter's sounds |
| `words` | `id`, `language_code`, `text`, `gloss?`, `tags?` (json array), `audio_key?`, `audio_type?`, `audio_fingerprint?`, `audio_bytes?`, `created_at`, `updated_at` | Unique (`language_code`, `text`) |
| `word_segments` | `word_id`, `position`, `sound_id` | PK (`word_id`, `position`): ordered sounds of a word |
| `syllables` | `id`, `language_code`, `text`, `audio_*?`, `created_at`, `updated_at` | Unique (`language_code`, `text`) |
| `sentences` | `id`, `language_code`, `text`, `gloss?`, `audio_*?`, `created_at`, `updated_at` | Unique (`language_code`, `text`) |
| `ui_texts` | `id`, `language_code`, `ui_key`, `text`, `position?` (English), `source_text?`, `approved_at?`, `approved_by?` (translations), `audio_*?`, `created_at`, `updated_at` | Unique (`language_code`, `ui_key`). Section 14.3 |
| `library_assets` | `id` (the asset's own id), `language_code`, `asset_type`, `key`, `text`, `content_fingerprint`, `audio_fingerprint?`, `created_at`, `updated_at`, `retired_at?` | The registry. Unique (`language_code`, `key`) including retired rows, so keys are never reused |
| `library_snapshots` | `id` (`<lang>-<YYYY-MM-DD>.<n>`), `language_code`, `day`, `n`, `digest`, `asset_count`, `created_at`, `created_by` | Unique (`language_code`, `day`, `n`). Immutable |
| `library_snapshot_items` | `snapshot_id`, `asset_id`, `asset_type`, `key`, `text`, `content_fingerprint`, `audio_fingerprint?` | PK (`snapshot_id`, `asset_id`) |

**Games and packs**

| Table | Columns | Keys and meaning |
|---|---|---|
| `engine_slugs` | `slug` (PK), `created_by?`, `created_at` | Permanent reservations |
| `core_slugs` | `engine_slug`, `slug`, `created_by?`, `created_at` | PK (`engine_slug`, `slug`) |
| `engines` | `slug` (PK), `title`, `url_template`, `user_type`, `has_core_level`, `orientation`, `cacheable` default true, `created_at` | Created by the first engine upload |
| `cores` | `engine_slug`, `slug`, `title`, `created_at`, `seq` | PK (`engine_slug`, `slug`): books |
| `content_items` | `id`, `kind` (`engine`/`core`/`lang`), `engine_slug`, `book_slug` (`''` when none), `lang_code` (`''` when none), `version`, `status` (`development`/`production`), `filename`, `size` (ZIP bytes), `storage_key`, `icon_storage_key?`, `version_notes`, `uploaded_by?`, `promoted_by?`, `promoted_at?`, `demoted_by?`, `demoted_at?`, `last_promoted_by?`, `last_promoted_at?`, `created_at`, `pack_bytes?`, `pack_file_count?`, `icon_bytes?`, `icon_sha256?`, `sha256?` (of the ZIP), `uploaded_role?` (the uploader's role then), `seq` | One row per uploaded version. `sha256` and `uploaded_role` are null for uploads from before 0050 (Git Issue #58). `pack_bytes` null means the pack is not extracted ("not ready") |
| `content_item_versions` | `kind`, `engine_slug`, `book_slug`, `lang_code`, `last_version` | PK on all four: version counter per logical slot |
| `upload_claims` | `key` (`<email>\0<Idempotency-Key>`, NUL escaped), `owner`, `claimed_at`, `item_id?`, `fingerprint?` | Idempotent uploads |
| `pending_pack_deletions` | `item_id` (PK), `deleted_by`, `deleted_at` | Versions whose public files are still to be removed |
| `previews` | `token` (PK), `item_id`, `channel`, `zips` (json), `cache_key`, `created_at`, `expires_at` | 30-minute capabilities |

**Gameplay data**

| Table | Columns | Keys and meaning |
|---|---|---|
| `apps` | `id`, `name`, `url`, `schema` (json mirror of the active compiled schema), `schema_version`, `schema_fetched_at?`, `active_schema_id?`, `engine_slug?`, `created_at`, `updated_at`, `created_by` | Unique `name`; unique `engine_slug` (one app per engine); `schema_fetched_at` belongs to the active version, like `schema` (section 19) |
| `app_schema_versions` | `id`, `app_id`, `revision`, `schema_version` (semver), `definition`, `compiled`, `public_schema`, `warnings`, `version_suggestion` (json), `source`, `source_url?`, `created_at`, `created_by` | Unique (`app_id`, `revision`) and (`app_id`, `schema_version`). Immutable |
| `app_schema_activations` | `id`, `app_id`, `schema_id`, `revision`, `previous_schema_id?`, `activated_at`, `activated_by`, `seq` | Insert-only activation log |
| `app_schema_proposals` | `app_id` (PK), `content_item_id`, `engine_slug`, `definition`, `warnings` (json), `uploaded_by`, `created_at` | One per app: the schema its engine's newest upload carried (Git Issue #119); replaced by a newer one, deleted with the app or by an admin |
| `app_contents` | `id`, `app_id`, `name`, `lang_code`, `schema_version`, `data` (json mirror), `created_at`, `updated_at`, `created_by`, `updated_by`, `synced_at?` | Unique (`app_id`, `lang_code`, `name`): gameplay documents |
| `app_content_versions` | `id`, `content_id`, `app_id`, `schema_id`, `schema_version`, `data`, `resolved?`, `has_references`, `source` (`editor`/`re-resolve`/`adopted`/`accepted`), `based_on_version_id?`, `created_at`, `created_by`, `seq` | Immutable content versions, every one live in its turn (a draft is never one) |
| `app_content_drafts` | `id`, `content_id`, `app_id`, `schema_id`, `schema_version`, `data`, `has_references`, `source`, `based_on_version_id?`, `name?`, `lang_code?`, `status` (`pending`/`superseded`/`discarded`/`accepted`), `created_at`, `created_by`, `reviewed_by?`, `reviewed_at?`, `seq` | Drafts (0040, Git Issue #120): unique partial index, one `pending` per (`content_id`, `schema_id`); `name`/`lang_code` set for a proposed document (no `app_contents` row yet); only `status` and the review change. The previous image does not know the table |
| `library_media_drafts` | `id`, `asset_id`, `asset_type`, `field` (`image`/`audio`), `sound_id?`, `slot`, `language_code`, `object_key`, `content_type`, `fingerprint`, `bytes`, `status` (`pending`/`superseded`/`discarded`/`accepted`), `created_at`, `created_by`, `reviewed_by?`, `reviewed_at?`, `note?` (0045), `seq` | Media drafts (0043, Git Issue #83): unique partial index `library_media_drafts_one_pending`, one `pending` per `slot`; only `status` and the review change. The previous image does not know the table |
| `library_audio_versions` | `id`, `asset_id`, `asset_type`, `sound_id?`, `slot` (`<asset>:audio` or `<asset>:audio:<sound>`), `language_code`, `version`, `object_key`, `content_type`, `fingerprint`, `bytes?`, `note?`, `uploaded_at?`, `uploaded_by?`, `created_at` | Every recording that was served (0045, Git Issue #39): unique (`slot`, `version`) and (`slot`, `fingerprint`), index (`asset_id`). Rows are only added. The asset's own `audio_*` columns say which file is served |
| `library_grapheme_audio` | `fingerprint` (a letter's `library_assets.audio_fingerprint`), `grapheme_id`, `language_code`, `sounds` (json, `[{ soundId, fingerprint }]`) | PK `fingerprint`: what a letter's audio fingerprint, a hash, was made of (0045, Git Issue #39), so a snapshot's leads to the recordings. Written with the registry row; rows are only added |
| `library_reviews` | `id`, `asset_id`, `language_code`, `audio_version_id?` (null: the asset itself), `state?` (`notReviewed`/`aiChecked`/`nativeReviewed`/`problemFound`; null: a comment only), `comment?`, `content_fingerprint?` (the marker of the asset's content when it was reviewed, section 14.2, not the registry's fingerprint; null for a recording), `via` (`session`/`bearer`), `created_at`, `created_by`, `seq` | The review history of assets and recordings (0046, Git Issue #40): rows are only added, and the newest with a state is the current one; indexes on `asset_id` and `language_code`. The previous image does not know the table |
| `app_content_references` | `content_version_id`, `content_id`, `schema_id`, `path`, `ref_type`, `target_id`, `fingerprint` | PK (`content_version_id`, `path`); index (`ref_type`, `target_id`) answers "where is this asset used" |

**Requirements and app lists**

| Table | Columns | Keys and meaning |
|---|---|---|
| `engine_requirement_versions` | `id`, `engine_slug`, `core_slug` default `''` (engine list), `revision`, `note`, `rules` (json), `source` (`admin`/`import`/`package`), `created_at`, `created_by` | Unique (`engine_slug`, `core_slug`, `revision`). Never updated |
| `requirement_activations` | `id`, `engine_slug`, `core_slug`, `version_id`, `revision`, `previous_revision?`, `activated_at`, `activated_by`, `seq` | Insert-only; the latest row is the active version |
| `language_app_overrides` | `lang_code`, `app_key`, `state` default `on` (check `on`/`off`/`removed`), `title?`, `sort_order?`, `updated_by?`, `updated_at` | PK (`lang_code`, `app_key`). Git Issue #124: no longer written by the Apps tab or the tools; used only by the start-up change-over (39.4), not by the list builder, though every read or check of a manifest loads the rows too (`manifestSlots` in `src/app.ts`); deleted with the language; moved by the content copy (section 33.1). Not dropped by Git Issue #172: the live image of 23 Dec 2026 (`a981911`) does all of this and would fail without the table. It goes in two releases. The first stops reading, deleting and copying the rows; it needs a read-only check of the live database first (no language without a language manifest, and the step `121-refresh-untouched-language-manifests` recorded), because without the rows a manifest made or rebuilt from the app list loses the titles, order and on/off, and a `removed` game comes back switched on. In it the table stays in `src/shared/db/schema.ts` and moves from `MOVED_TABLES` to `LEFT_BEHIND`. The second, once the first is the live image, is the migration that drops it. Until the issue that drops the table the repository keeps `find`, `put`, `remove` and `putMany`, which nothing in `src/` calls any more (the tests use `put` to give the change-over its rows) |
| `game_manifests` | `id`, `purpose` (check `language`/`study`/`pilot`/`other`), `lang_code`, `name`, `description` default `''`, `version` default 1, `state` (check `development`/`qa`/`production`, default `production`, Git Issue #122), `created_at`, `created_by`, `updated_at`, `updated_by`, `seq` | Partial unique index on `lang_code` where `purpose = 'language'` (one language manifest per language); index on `lang_code`. No foreign keys (Git Issue #121, section 39) |
| `game_manifest_entries` | `manifest_id`, `app_key`, `engine_slug`, `book_slug` default `''`, `position`, `engine_item_id?`, `core_item_id?`, `lang_item_id`, `title?`, `enabled` default true, `updated_at`, `updated_by` | PK (`manifest_id`, `app_key`); indexes on the three item columns (which manifests pin a version) |
| `game_manifest_steps` | `name`, `done_at` | PK `name`. One row per one-time start-up step of the manifests that is done (39.4) |
| `audit_entries` | `id` (PK), `kind` (`publish`/`rollback`/`promote`/`demote`/`change`), `outcome` (`succeeded`/`failed`/`refused`), `at`, `actor_user_id`, `actor_email`, `revision?`, `rollback_of?`, `languages` (json `string[]`), `manifests` (json `[{langCode, manifestId, version}]`), `reason?` (json `{code, message}`), `via?` (`session`/`bearer`/`mcp`), `operation?`, `path?`, `status?`, `records` (`text[]`, default `'{}'`), `token_id?`, `access?` (json `{before, after}`, Git Issue #178, section 40.3), `seq` | Append-only: no update, no delete; index on `at`, GIN index `audit_entries_records` on `records`; the `change` columns are null (records empty) for the other kinds (section 40, Git Issues #63 and #118) |

**Groups**

| Table | Columns | Keys and meaning |
|---|---|---|
| `groups` | `id`, `code`, `name`, `description` default `''`, `status` (check `open`/`closed`, default `open`), `version` default 1, `created_at`, `created_by`, `updated_at`, `updated_by`, `seq` | Unique `code`. No row is ever deleted, so a code is never given to a second group (0048, Git Issue #65, section 43) |
| `review_assignments` | `id`, `kind` (`asset`), `language_code`, `title`, `checklist` (`text-audio`/`audio`/`text`), `reviewer_id` (a user id), `due_on` (date), `created_at`, `created_by`, `cancelled_at?`, `cancelled_by?`, `seq` | Indexes on `language_code` and `reviewer_id`. State and progress are worked out, not stored (0049, Git Issue #62, section 44) |
| `review_assignment_checks` | `id`, `assignment_id`, `position`, `place`, `asset_id`, `asset_type`, `subject` (`text`/`recording`), `sound_id?`, `verdict?` (`ok`/`problem`/`skipped`), `comment?`, `audio_version_id?`, `answered_at?`, `answered_by?` | Unique (`assignment_id`, `asset_id`, `subject`, `sound_id`), nulls not distinct; index (`assignment_id`, `position`). No foreign keys (Git Issue #62) |
| `group_manifests` | `group_id`, `lang_code`, `manifest_id`, `given_at`, `given_by` | PK (`group_id`, `lang_code`): at most one manifest per language; index on `manifest_id`. No foreign keys (Git Issue #65) |

**Publishing**

| Table | Columns | Keys and meaning |
|---|---|---|
| `revisions` | `number` (PK), `state` (`running`/`published`/`failed`), `started_by`, `bucket`, `started_at`, `finished_at?`, `files?` (json `[{path, json}]`), `summary?`, `warnings` default `[]`, `error?`, `rollback_of?`, `manifests?` (json `[{langCode, manifestId, version}]`, null until Publish reads manifests, Git Issue #121), `provenance?` (json `[{langCode, apps: [{appId, keys}], snapshotId, assets: [{key, review, recordings}]}]`, null when not recorded, Git Issue #58) | Partial unique index on `state` where `running`: at most one running publish (v2 model) |
| `publishing_state` | one row (`id = 1`, checked): bucket descriptors, base URLs, `cdn_enabled`, `last_publish_at?`, rebuild fields (`rebuild_state`, `rebuild_running`, `rebuild_scheduled`, `rebuild_mode?`, `rebuild_phase?`, `rebuild_current_item?`, `rebuild_pending_reasons`, `rebuild_request_id`, `rebuild_completion_id`, timestamps, `rebuild_error?`, `rebuild_last_result?`), publish fields (`publish_state`, `publish_running`, `publish_intended_revision`, `publish_represented_revision`, `publish_running_revision?`, timestamps, `publish_error?`, `publish_last_result?`) | Old model delivery status |
| `manifests` | `id`, `type` (`language`/`other`), `name`, `lang_code` (`''` for other), `display_name`, `display_name_native`, `description`, `enabled`, `entries` (json), `updated_by?`, `created_at`, `updated_at`, `seq` | Old model curated manifests |

**Outside the app schema**

- `drizzle.__drizzle_migrations`: Drizzle's tracking table (hash, `created_at`).
- `cms_deployment.marker`: one row with the deployment name, written by `db migrate` and at start-up when
  `CMS_DEPLOYMENT` is set (`src/shared/db/deployment.ts`). Seed, reset and rollback check it.

### 8.3 Content stores

Both stores implement `ObjectStore` (`src/shared/storage/object-store.ts`): `putFile`, `putBytes`, `putStream` (with
`cacheControl` and create-only `ifAbsent`), `get`, `delete` (idempotent), `exists`, `list(prefix)`. Drivers: memory
(tests), local (files plus `<file>.type` sidecars; create-only by exclusive open; ignores `cacheControl`), GCS
(non-resumable uploads, `ifGenerationMatch: 0` for create-only, Application Default Credentials). A create-only put on
an existing key throws `ObjectExistsError`.

**Private uploads store** (`repositories.objects`): `OBJECT_STORE_DIR` or `GCS_CMS_BUCKET`. Keys match
`^[a-z0-9][a-z0-9/_.-]*$` with no `.` or `..` segments. Never public; files are served only through signed-in routes.

| Key pattern | Content | Written by |
|---|---|---|
| `zips/<engine>-[<book>-]<core\|book-<slug>\|lang-<code>>-v<N>-<last 8 of id>.zip` | Uploaded ZIP | `content-items` |
| `icons/<engine>__<book or _>__<lang>-v<N>-<last 8 of id>.png` | Language pack icon | `content-items` |
| `graphemes/<graphemeId>/image.<png\|jpg\|webp>` | Letter picture | `phonics` |
| `graphemes/<graphemeId>/sounds/<soundId>/audio/<id>.<ext>`, `words/<id>/audio/<id>.<ext>`, `syllables/<id>/audio/<id>.<ext>`, `sentences/<id>/audio/<id>.<ext>` | One recording each, never overwritten or deleted; an upload's `<id>` is its version's (14.2, Git Issue #39) | `library`; `phonics` seed |
| `…/audio.<ext>` under the same folders | Recordings from before versions | Uploads and the Feed The Monster seed before Git Issue #39 |
| `graphemes/<id>/drafts/<draftId>.<ext>`, `words/…`, `syllables/…`, `sentences/…` | Media drafts' files; an accepted recording's file stays here as its version's | `library` |
| `ui-texts/<id>/audio.<ext>` | UI text recordings, replaced in place | `library` |
| `health/probe` | Only read (`exists`) by readiness | `health` |

Audio extensions: `mp3`, `wav`, `ogg`, `webm`.

**Public content store** (`repositories.contentObjects`): the fixed folder `data/content` (local driver) or
`GCS_CONTENT_BUCKET`, read by devices at `CONTENT_PUBLIC_BASE_URL` + key. Keys start with `static/`, follow the pack
file path rule and are at most 1024 UTF-8 bytes (`assertContentKey` in `src/features/v2-format/v2-format.paths.ts`).

| Key pattern | Content | Cache-Control | Written by |
|---|---|---|---|
| `static/packs/<itemId>/files/<path>` | Extracted pack files | `public, max-age=31536000, immutable`; create-only | `content-items` upload |
| `static/packs/<itemId>/manifest.json` | Pack manifest (section 23.3), written last | same | `content-items` upload |
| `static/icons/<itemId>.png` | Language pack icon | same | `content-items` upload |
| `static/v2/languages/<code>.json` | Per-language file | `public, max-age=60` | `revisions` (publish, rollback) |
| `static/v2/index.json` | Index of languages, written last | `public, max-age=60` | `revisions` |

The old model's `publicUrl` for manifests (`static/manifests/<id>.json`) is computed but never written.

## 9. Session (R-01)

Folder `src/features/session`. Mounts `/api/me` and `/api/session` (public).

### 9.1 Routes

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/api/me` | 200 `Session` (always, never 401) | none |
| POST | `/api/session` (mock or firebase) | 201, `Location: /api/me`, `Set-Cookie`, `Session`, for both providers (Git Issue #73; Firebase answered 200) | 400; 403 not on the allowlist; mock: 403 no allowlisted user with that role; firebase: 401 "Invalid ID token: …", 503 Google keys unavailable |
| DELETE | `/api/session` | 204 always; deletes the row and clears the cookie | none |

### 9.2 Rules

- `Session` = `{ authenticated, provider, user | null, firebase? }`. `firebase` (the web config) is present only when
  the provider is `firebase`. `user` has `email`, `role`, `name`, `picture` (from the stored profile; null for bearer
  and mock callers) and `permissions { canUpload: true, canEdit: role is editor, canManageUsers: role is admin,
  canAddReviewers: role is admin and `REVIEWERS_ENABLED` is on, canUseReviewAssignments: role is staff and
  `REVIEWERS_ENABLED` is on (section 44) }`.
  A bearer caller sees its capped role.
- Mock body: exactly one of `{ email }` or `{ role }` (strict). By role, the alphabetically first active user with
  that role is used.
- Firebase body: `{ idToken }`, 1 to 16384 characters. Verification (`session.firebase.ts`): RS256 with a `kid`;
  signature checked against Google's x509 certificates (`FIREBASE_CERTS_URL`, no service account); `aud` = project id
  (a single string); `iss` = `https://securetoken.google.com/<projectId>`; 60 s clock tolerance; `exp` a number (expiry is enforced by the JWT library); `iat` and
  `auth_time` numeric and not in the future beyond 60 s; `sub` 1 to 128 characters; `email` present and
  `email_verified === true`; `firebase.sign_in_provider === 'google.com'`; `tenant` equals `FIREBASE_TENANT_ID`, or is
  absent when no tenant is configured.
- Key cache: kept for the response's `max-age` (default 1 h); an unknown `kid` refetches at most every 60 s; a failed
  fetch backs off 60 s; expired keys stay usable for 6 h if Google is unreachable, then 503; fetch timeout 5 s;
  concurrent callers share one fetch.
- Both sign-ins delete the session named by the cookie the client already sent, then create a new one.
- Cookie `__session` (the only cookie Firebase Hosting forwards): `HttpOnly`, `SameSite=Lax`, `Path=/`,
  `Max-Age=1209600` (14 days, with the matching `Expires`), `Secure` in production. Sign-out clears it.
- The cookie is read with `readCookie` (`src/shared/http/cookies.ts`): a value that cannot be decoded, or whose decoded
  value holds U+0000 (`%00`: no session id does, and Postgres text cannot hold it; Git Issue #149), reads as no cookie,
  so the request is anonymous and no session is looked up, renewed or deleted.
- **Expiry** (Git Issue #70): sign-in stores `expires_at` = now + 14 days (`SESSION_LIFETIME_MS`). A session whose end
  has passed (or, when `expires_at` is null, 14 days after `created_at`) resolves to nobody and its row is deleted.
- **Renewal on use**: the renewal middleware (`session.renewal.ts`, section 6.1 step 9) calls `renew(id)`, which moves
  a valid session's end to now + 14 days when the stored end is at least an hour (`RENEW_AFTER_MS`) short of that, and
  then sends the cookie again with a fresh `Max-Age`. An ended, unknown or removed session is never renewed. Public
  mounts other than `/api/me` never renew (section 6.1 step 9).
  `setExpiresAt` updates only an existing row, so a sign-out racing a renewal stays signed out.
- A session also ends on sign-out, on removal of its user (all their sessions are deleted), or when its user is
  re-added (older sessions fail the creation-time check).
- Ports: `findAllowlisted`, `listAllowlisted` (user directory), `repository`, `provider`, `secureCookies`, `firebase`.
  The module exposes `deleteSessionsOf(email)` (case-insensitive) and `renewal` (the middleware).

## 10. Users (R-01, R-02, R-03, R-05)

Folder `src/features/users`. Mount `/api/users` (session); the router requires admin on every route.

### 10.1 Routes

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/?status=active\|deactivated\|all` | 200 `User[]` by email; `active` (the default) lists the allowlist, `deactivated` the removed users, `all` both | 400 `VALIDATION_ERROR` any other `status`; 401, 403 |
| GET | `/:email` | 200 `User` | 404 unknown or deactivated |
| POST | `/` | 201, `Location: /api/users/<encoded email>` | 400 `BAD_REQUEST` unknown manifest, or review languages (10.2); 400 a reviewer role that is switched off (10.2); 409 already allowlisted, or the caller is no longer an admin (10.2) |
| PATCH | `/:email` | 200 `User` | 400 `VALIDATION_ERROR` without `expectedRole` (10.2); 400 `BAD_REQUEST` "You cannot change your own admin role"; 400 unknown manifest, or review languages (10.2); 400 a reviewer role that is switched off (10.2); 404; 409 the role is not `expectedRole` or was changed at the same moment, the languages are not `expectedReviewLanguages`, or the caller is no longer an admin (10.2) |
| DELETE | `/:email` | 204 | 400 `BAD_REQUEST` "You cannot remove yourself from the allowlist"; 404; 409 the caller is no longer an admin (10.2) |

### 10.2 Rules

- Email is trimmed, lowercased and validated; it is the primary key. `id` is a UUID kept for life (R-03).
- `User` = `id`, `email`, `role`, `note`, `addedBy`, `autoAddManifest`, `reviewLanguages`, `createdAt`, `status` (`active` or
  `deactivated`) and `deactivatedAt` (null while active). A deactivated user keeps the fields of their last entry. Only
  the list shows deactivated users (Git Issue #117); `GET`, `PATCH` and `DELETE /:email` answer 404 for them, and who
  removed them (`deactivatedBy`, a user id) is not answered. A client that sends no `status` gets the active users,
  as before the filter existed (expand/contract).
- Body fields: `role` (default `user`), `note` (max 500; `""` and `null` mean null), `autoAddManifest` (UUID, `""` or
  null; omitted on create means the `all-development` manifest id). `autoAddManifest` is an old-model field and must
  name an existing manifest.
- `reviewLanguages` (Git Issue #61; at most 200 codes, repeats dropped): the languages a reviewer covers. Omitted on
  create means none, omitted on change keeps them, and a change to a staff role clears them. 400 `BAD_REQUEST` for a
  staff role with any ("Only a reviewer has review languages") or a language the CMS does not have. Answered `[]` for
  staff.
- While `REVIEWERS_ENABLED` is off (the default), 400 "Reviewer accounts are not switched on in this environment" for a
  reviewer role (create, re-add, change) and for giving a stored reviewer a language they do not have yet. Taking some or
  all of their languages, changing them to staff and removing them stay possible. An admin's `/api/me` says which it is (`canAddReviewers`, section 9.2).
- A change, a note's too, is written only while the role is still the one it was decided on
  (`UsersRepository.update`'s `expected`), else 409 `CONFLICT`. Languages are kept only from reviewer to reviewer.
  Every PATCH must send `expectedRole`, the role the admin's page showed (never stored; Git Issue #183):
  400 `VALIDATION_ERROR` naming the field without it, 409 when the user has another by now, and nothing changed either way.
  The web has sent it with every change since its release of 29 December 2026 (web `2443c9e`); an older web's role change
  is refused. The optional `expectedReviewLanguages` does the same for the languages the page showed (as a
  set, `[]` for none), so a list chosen on an old page does not give back a language another admin took away.
- `deleteTokens(email)` deletes the user's MCP tokens when they become a reviewer (after the change; a failure is logged)
  and when they stop being one (before it; a failure stops the change). Their connector grants are not deleted: each
  names one of these tokens (`mcp_token_id`), so without it they are refused, and they expire and are purged (section 29).
- Adding, changing and re-adding a user lock each review language (`lockLanguageForShare`, in code order) in the write's
  transaction, first of all; a language that is gone answers 400 "Unknown
  language", and nothing is written.
- One lock orders every write that touches several users or decides on others (`lockAllowlist`, an advisory transaction
  lock): add, change, remove, re-add, a language delete's `removeReviewLanguage` and a manifest delete's
  `reassignAutoAddManifest`. The order everywhere is language rows by code, then this lock, then user rows, so these
  writes run one after the other and never wait on each other (Git Issue #61). A new write of `users` takes it too.
- Deleting a language takes its code out of every `review_languages`, in the delete's transaction
  (`removeReviewLanguage`, `src/shared/data/repositories.ts`), so a new language with that code is nobody's. It answers
  the ids of the active users it took the language from; `deleteByCode` passes them on (`reviewerIds`) and the route and
  `languages_delete` put them in the delete's audit entry (section 40.3, Git Issue #178). The groups that listed a
  manifest of the language (`groupIds`, section 43) go the same way (Git Issue #65).
- `addedBy` is the acting admin's email; `createdAt` is now.
- Remove = deactivate (`deactivatedAt`, `deactivatedBy` = the admin's id), then `onRemoved(email)` deletes all the
  user's MCP tokens and sessions. A cleanup failure, on remove or when a removed user is added back, is logged as a
  warning naming the email (`onCleanupFailed`) and does not fail the request: remove answers 204. The leftover tokens
  and sessions stay refused, and a later re-add deletes them (Git Issue #71).
- Re-adding a deactivated email reactivates the same row and id with a fresh entry (role, note, manifest, `addedBy`,
  `createdAt`). Old tokens and sessions stay refused because they predate the new entry.
- Admins cannot demote or remove themselves. Every write an admin makes (add, change, remove, re-add) reads
  the active admins under the allowlist's lock and answers 409 `CONFLICT` when the caller is no longer one of them; a
  change or a removal also when none would be left, so two admins who demote or remove each other at once leave one.
- Ports: `repository`, `manifestExists(id)`, `languageExists(code)`, `defaultAutoAddManifest()`, `onRemoved(email)`,
  `deleteTokens(email)`, `onCleanupFailed(email, error)`; the setting `reviewersEnabled`.
- `UserDirectory` is the single allowlist view for every credential: `findAllowlisted` (active only),
  `listAllowlisted`, `usersById` (includes inactive users, flagged).

## 11. MCP tokens (R-04, R-05)

Folder `src/features/mcp-tokens`. Mount `/api/mcp-tokens` (session); no `requireRole`; closed to reviewers by the mount
(section 6.3) and by the service ("Reviewers cannot create tokens").

### 11.1 Routes

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/?scope=mine\|all` | 200 `McpToken[]` by owner then creation; `mine` default | 403 "Only admins can list every token" for `all` |
| POST | `/` `{ name (1-100), permission: upload\|edit }` | 201, `Location`, `Cache-Control: no-store`, `McpToken` plus raw `token` | 403 "Contributors can only create \"upload\" tokens" |
| DELETE | `/:id` (UUID) | 204 | 404 when missing, or owned by someone else and the caller is not admin |

### 11.2 Rules

- Token format `crmcp_` + 48 hex characters (24 random bytes). Only the SHA-256 hex hash and the last 4 characters
  are stored. The raw value is returned once, on creation.
- A token ends 90 days after creation (`TOKEN_LIFETIME_MS`; stored as `expires_at`, or `created_at` + 90 days when
  null) and is not renewed; DELETE revokes it sooner. `McpToken.expiresAt` shows the end. No per-user limit, names
  not unique. One hash names one token: both repositories refuse a second with `ConflictError` (unique index).
- `upload` acts as a contributor: on REST what a contributor may do; on MCP the read and `upload` tools (slug
  reservations), never a library media write (`edit` only, as on REST). Neither permission reaches a session-only
  operation (section 6.3.1).
- REST bearer resolution (`mcp-tokens.strategy.ts`): header `Bearer <token>` (case-insensitive scheme) with the
  `crmcp_` prefix. A missing header skips; any other header makes the request anonymous. Each request checks that the
  token exists, its owner is active, and the token was created at or after the owner's current entry. Effective role
  per section 6.4. Credential kind is `bearer`. An ended token is refused in `principalOf`, the one check the REST
  strategy, the MCP resolver and `createTokenVerifier` share.
- OAuth access tokens (`crmcpat_`) are accepted only by the MCP resolver, never by REST.
- `createTokenVerifier` (`verifyRaw`, `isActive`) is used by `mcp-oauth`.

## 12. Languages (R-06, R-07, R-08, R-09)

Folder `src/features/languages`, plus `src/workflows/seed-language-from-template.ts`. Mount `/api/languages`
(signed-in).

### 12.1 Routes

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/_states` | any | 200 machine description `{ initial, states[{value,label,pickable}], transitions[{from,to,label,confirm?}] }` | none |
| GET | `/?status=a,b` | any | 200 `Language[]` by code (root collation) | 400 unknown or empty status |
| GET | `/:code` | any | 200 `Language` | 404 |
| POST | `/` | editor | 201, `Location: /api/languages/<code>` | 409 code exists |
| PATCH | `/:code` | editor | 200 | 404 |
| POST | `/:code/status` `{ status }` | editor | 200 | 404; 409 `INVALID_TRANSITION`; 409 "is being changed by someone else; try again"; 500 `CORRUPT_STATE` |
| POST | `/:code/seed-from-template` | editor | 200 `{ words, sentences }` (rows created) | 404; 409 "is not in setup" |
| DELETE | `/:code` | editor | 204 | 404; 409 when it has content (message ends "; retire it instead") |

### 12.2 Rules

- `code`: trimmed, lowercased, `^[a-z0-9][a-z0-9-]*$`, max 64; also the path parameter form. Immutable.
- Create (strict): `displayName` 1 to 100 (required); `displayNameNative` max 100 (default: `displayName`);
  `description` max 1000; `script` `Latin`, `Bengali` or `Arabic` (default `Latin`); `direction` `ltr` or `rtl`
  (default `ltr`). Status is always `draft`. `tagId` and `languageInEnglishName` are set to `displayName` and never
  change. `status` in a body is refused. Update refuses both `status` and `code`.
- Update: all fields optional; an empty `displayName` or `displayNameNative` is ignored; `description` may be `''`.
  An update that leaves nothing to change (an empty body, or only empty display names) answers the language as it is,
  writes nothing and asks for no rebuild; an unknown code is still 404 (Git Issue #71).
- `Language` adds `allowedTransitions`, `counts { graphemes, phonemes, words, sentences }` (live registry counts), and
  `gamesInProduction` / `gamesInDevelopment` (distinct engine, book and language tiles of language packs, counted by
  the old channel model).
- Status machine (`languages.status.ts`): states `draft` ("In setup"), `active` ("Active"), `retired` ("Retired",
  not pickable); initial `draft`. Allowed moves:

  | From | To | Label |
  |---|---|---|
  | draft | active | Activate |
  | draft | retired | Retire (with confirmation text) |
  | active | draft | Move to setup |
  | active | retired | Retire (with confirmation text) |
  | retired | active | Reactivate |

  No self moves; `retired` to `draft` is refused. The write is a compare-and-set retried up to 3 times.
- Retired languages keep all content. Edits to retired languages are allowed.
- Delete is refused (409) when the language has language packs (counts by channel given), graphemes, phonemes or
  words, gameplay documents, or syllables, sentences, UI text or snapshots, or recordings, which are kept after their item
  is deleted ("This language has recordings that are kept; it cannot be deleted; retire it instead", Git Issue #39). The Postgres delete locks the row, re-checks
  references and deletes dependents (overrides, the language's manifests and their games, their places in groups, its review assignments, and similar) in one
  transaction. Creating a language makes its empty language manifest (port `onCreated`, section 39.4) before the
  rebuild is asked.
- A Publish takes a snapshot of each language whose games use its library (25.2 step 5), and snapshots are never deleted. So such a
  language can no longer be deleted once published, even emptied; it can only be retired (Git Issue #58; decided by the owner,
  2026-12-31). Snapshots are checked last, so when they are the only reason the 409 says so: `Language "<code>" has library
  snapshots, which are never deleted (a Publish takes one), so it can only be retired, not deleted; retire it instead`.
- Seed from template (`SeedLanguageFromTemplate.run('en', code)`): the target must be `draft` (checked before and
  between steps). It copies English words (gloss = text; tags plus `template` unless already present or at 20 tags)
  and sentences (gloss = text), skipping texts the target already has, so a second run creates nothing. Graphemes,
  phonemes and syllables are not copied. A missing template language returns zeros.
- Every write except seeding calls `onChange` (old model rebuild); an update with nothing to change writes nothing.
- Ports: `repository`, `listLangContent`, `countPhonics`, `countAppContents`, `countLibrary`,
  `countRecordings` (the library's, wired in `src/app.ts`), `liveCounts`,
  `seedFromTemplate`, `onChange`, `now`. `lockLanguageForShare` is exported so other features can insert rows that
  refer to a language under a `FOR SHARE` lock.
- MCP tools: section 28.5.

## 13. Phonics: letters, sounds and words (R-10, R-11, R-12)

Folder `src/features/phonics`. Mounts `/api/graphemes`, `/api/phonemes`, `/api/words` (signed-in),
`/api/public/graphemes`, `/api/public/words` (public).

### 13.1 Routes

All list routes need `?language=`. "Editor" routes refuse contributors with 403.

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/api/phonemes?language=` | any | 200 by label, then id | none |
| POST | `/api/phonemes` `{languageCode, label, ipa?}` | editor | 201, `Location` | 400 unknown language; 409 label taken |
| PATCH | `/api/phonemes/:id` | editor | 200 | 404; 409 |
| DELETE | `/api/phonemes/:id` | editor | 204 | 404; 409 used by a sound |
| GET | `/api/graphemes?language=` | any | 200 `Grapheme[]` with sounds | none |
| POST | `/api/graphemes` `{languageCode, text, notes?}` | editor | 201 | 400; 409 text taken |
| GET | `/api/graphemes/:id` | any | 200 | 404 |
| PATCH | `/api/graphemes/:id` | editor | 200 | 404; 409 |
| DELETE | `/api/graphemes/:id` | editor | 204 | 404; 409 `REFERENCED`; 409 a word uses one of its sounds |
| PUT | `/api/graphemes/:id/image` (multipart `file`) | editor | 200 `Grapheme` | 400 empty; 404; 413; 415 |
| GET | `/api/graphemes/:id/image` | any | 200 bytes | 404 |
| DELETE | `/api/graphemes/:id/image` | editor | 204 (no-op if none) | 404 |
| GET | `/api/graphemes/:id/usages` | any | 200 `Usage[]` (letter and its sounds) | 404 |
| GET | `/api/graphemes/:id/sounds/:soundId/usages` | any | 200 (sound and its letter) | 404 |
| POST | `/api/graphemes/:id/sounds` `{phonemeId}` | editor | 201, `Location` | 400 phoneme not in the language; 404; 409 pair exists |
| PATCH | `/api/graphemes/:id/sounds/:soundId` `{phonemeId?, sortOrder? 0..1000000}` | editor | 200 | 400; 404; 409 |
| DELETE | `/api/graphemes/:id/sounds/:soundId` | editor | 204 | 404; 409 `REFERENCED`; 409 used by a word |
| PUT/GET/DELETE | `/api/graphemes/:id/sounds/:soundId/audio` (PUT: multipart `file`, `note?` <=500) | PUT, DELETE editor; GET any | 200 / 200 bytes / 204 | 400, 404, 413, 415 |
| GET | `/api/words?language=` | any | 200 `Word[]` by text | none |
| POST | `/api/words` `{languageCode, text, segments, gloss?, tags?}` | editor | 201 | 400 unknown language or bad segment; 409 text taken |
| GET | `/api/words/:id` | any | 200 | 404 |
| PATCH | `/api/words/:id` | editor | 200 (segments and tags replace) | 400; 404; 409 |
| DELETE | `/api/words/:id` | editor | 204 | 404; 409 `REFERENCED` |
| GET | `/api/words/:id/usages` | any | 200 | 404 |
| PUT/GET/DELETE | `/api/words/:id/audio` (PUT: multipart `file`, `note?` <=500) | PUT, DELETE editor; GET any | 200 / 200 bytes / 204 | 400, 404, 413, 415 |
| GET | `/api/public/graphemes/:graphemeId/sounds/:soundId/audio` | public | 200 bytes, strong ETag, 304 | 400 non-UUID; 404 |
| GET | `/api/public/graphemes/:graphemeId/image` | public | same | same |
| GET | `/api/public/words/:wordId/audio` | public | same | same |

### 13.2 Rules

- Limits: grapheme text 1 to 100 (NFC, trimmed), notes max 1000; phoneme label 1 to 100, ipa max 100 (`''` means
  null); word text 1 to 100, up to 100 segment sound ids (repeats allowed, may be empty), gloss max 500, up to 20
  unique tags of 1 to 40 characters (empty list stored null, returned `[]`).
- Text and label are unique per language, case-sensitive (409). A letter has at most one sound per phoneme.
- The language of an entity cannot change. An unknown language is 400 on `languageCode`, re-checked under a language
  `FOR SHARE` lock in the insert transaction.
- A sound's phoneme must be in the letter's language. Every word segment must be a sound of a letter in the word's
  language (400 on `segments[i]`). A new sound's `sortOrder` is the highest plus 1.
- Delete guards run inside the delete transaction after locking the row: letter (`REFERENCED` if live content uses
  it or any of its sounds, then 409 if a word uses one of its sounds); sound (`REFERENCED`, then word use); word
  (`REFERENCED`); phoneme (409 if a sound uses it).
- Media (`phonics.media.ts`): accepted images `image/png`, `image/jpeg`, `image/webp`; audio `audio/mpeg`,
  `audio/wav`, `audio/ogg`, `audio/webm` (aliases `audio/mp3`, `audio/x-wav`, `audio/wave`, `audio/vnd.wave`,
  `video/webm`). Other types 415; empty file 400; a file whose first bytes do not match its type 415, "The file's
  content is not <type>: its first bytes do not match that format" (`checkAudioContent` and `checkImageContent` in
  `src/shared/http/media-types.ts`: MP3 ID3 or frame sync, WAV `RIFF`…`WAVE`, Ogg `OggS`, WebM EBML; PNG's
  eight-byte signature, JPEG `FF D8 FF`, WebP `RIFF`…`WEBP`). Pictures are checked since Git Issue #149, on REST and
  through MCP `library_set_image`; pictures stored before it are not checked again. The file is stored first, then the row records key, type, fingerprint and byte size; a vanished row
  discards the new object (404). A replaced or removed picture's object is discarded, and a deleted letter's (best
  effort). A recording is written through the library's audio versions (14.2, the `audioVersions` port), so replacing or
  removing it, or deleting the letter, sound or word, keeps its file (Git Issue #39). A delete removes the media drafts.
- **A token's picture or recording is a media draft** (Git Issue #83): a `PUT …/image` or `PUT …/audio` made with a
  bearer token, and `library_set_image` / `library_set_audio`, store the file as a pending draft (section 14, "Media
  drafts") and answer 202 with it on REST; the letter, sound or word keeps the file it serves. A token's `DELETE` of a
  served picture or recording, and of a letter, sound or word holding one, is 403 `FORBIDDEN` ("A token cannot remove a
  picture or recording the apps are served: a person signed in to the CMS removes it"); with no file there is nothing
  to refuse.
- Authenticated downloads send `Cache-Control: private, no-cache`. Public files send a strong ETag (SHA-256
  base64url).
- Every write registers, touches or retires the asset's `library_assets` row in the same transaction (section 14).
- Library view (`phonics.library-source.ts`): a letter's audio is `linked` only when it has sounds and all have audio;
  a phoneme's is `linked` when any sound using it has audio; a word's pronunciation is its segments' IPA (or label)
  joined by spaces.
- Seeds: base fixtures are English letters `a` to `z` with one phoneme and sound each. `db:seed:ftm` adds Feed The
  Monster English content from `FTM_SOURCE_DIR` (deterministic ids, adds only what is missing, each recording in a file
  of its own).
- Ports: `languageExists`, `references.usages` (apps). Postgres options: `countReferences`, `registry`, `lockLanguage`.
  Exported for other features: `projectReferences` (resolves gameplay references), `lockReferenceTargets`,
  `countForLanguage`, `librarySource`, `templateWords`, `services.batch` (bulk import writer).
- Phonics has no MCP tools of its own; its services back the library tools.

## 14. Library (R-10, R-11, R-12, R-13, R-14, R-15, R-47, R-48, R-49, R-57, R-58, R-60, R-61)

Folder `src/features/library`. Mounts `/api/library`, `/api/syllables`, `/api/sentences`, `/api/ui-texts` (signed-in;
UI text in section 14.3), `/api/public/syllables`, `/api/public/sentences` (public, Git Issue #114).

### 14.1 Routes

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/api/library/summary?language=` | any | 200 `{ languageCode, counts{grapheme,phoneme,syllable,word,sentence,ui_text:{total,missingAudio}}, latestSnapshotId }` | none (unknown language gives zeros) |
| GET | `/api/library/assets` | any | 200 `{ items, total, limit, offset }` | 400 unknown `usedBy` app |
| GET | `/api/library/assets/:id` | any | 200 summary, detail, `usedBy` (by app, content, path) and `mediaDrafts` (pending, newest first) | 404 |
| GET | `/api/library/media-drafts/:draftId/file` | any signed-in | 200 bytes, `Cache-Control: private, no-cache` | 400; 404 unknown or not pending |
| POST | `/api/library/media-drafts/:draftId/accept` | editor, session only | 200 `MediaDraft` (`accepted`) | 400; 403 bearer; 404 unknown draft or asset gone; 409 not pending or file gone |
| POST | `/api/library/media-drafts/:draftId/discard` | editor, session only | 200 `MediaDraft` (`discarded`) | 400; 403 bearer; 404; 409 not pending |
| GET | `/api/library/assets/:id/audio-versions` | any | 200 `AudioVersion[]`, a letter's in its sounds' order (removed sounds last), newest first; a deleted asset's too | 400; 404 an id the library never had |
| GET | `/api/library/audio-versions/:versionId/file` | any signed-in | 200 bytes, `Cache-Control: private, no-cache` | 400; 404 unknown, or its file is gone or was written over |
| GET | `/api/library/snapshots/:id/assets/:assetId/audio-versions` | any | 200 `{ versions, notKept }`: what the snapshot pointed at, and the sounds whose recording was not kept; both empty for an item without audio | 400; 404 unknown snapshot, an asset it does not hold, none of its recordings was kept |
| GET | `/api/library/assets/:id/reviews?limit=&offset=` | any | 200 `{items, total, limit, offset}` (limit 1-200, default 50) of `AssetReview`, the asset's and its recordings', newest first; a deleted asset's too | 400; 404 an id the library never had |
| POST | `/api/library/assets/:id/reviews` `{state?, comment? <=500, contentMarker?}` | editor | 201 `AssetReview` | 400 also neither a state nor a comment, `problemFound` without a comment, a UI text; 403 a bearer's state other than `aiChecked`, or over a person's; 404 unknown or deleted; 409 `REVIEW_CONTENT_CHANGED` |
| POST | `/api/library/audio-versions/:versionId/reviews` (same body) | editor | 201 `AssetReview` | as above; 404 also an unknown recording |
| GET | `/api/library/assets/:id/usages` | any | 200 | 404 unknown or retired |
| POST | `/api/library/snapshots` `{languageCode}` | editor | 201 with `Location` when new; 200 with `unchanged: true` otherwise | 400 unknown language |
| GET | `/api/library/snapshots?language&limit&offset` | any | 200 page, newest first | none |
| GET | `/api/library/snapshots/latest?language=` | any | 200 | 404 no snapshot |
| GET | `/api/library/snapshots/:id` | any | 200 | 404 |
| GET | `/api/syllables?language=`, `/api/sentences?language=` | any | 200 by text then id | none |
| POST | `/api/syllables` `{languageCode, text 1-100}` | editor | 201 | 400; 409 text taken |
| POST | `/api/sentences` `{languageCode, text 1-500, gloss? <=500}` | editor | 201 | 400; 409 |
| GET/PATCH/DELETE | `/api/{syllables,sentences}/:id` | PATCH, DELETE editor | 200 / 200 / 204 | 404; 409; 409 `REFERENCED` |
| GET | `/api/{syllables,sentences}/:id/usages` | any | 200 | 404 |
| PUT/GET/DELETE | `/api/{syllables,sentences}/:id/audio` (PUT: multipart `file`, `note?` <=500) | PUT, DELETE editor | 200 (202 `MediaDraft` for a bearer token) / 200 bytes / 204 | 400, 403 a bearer's delete of a served file, 404, 413, 415 |
| GET | `/api/public/{syllables,sentences}/:id/audio` | public | 200 bytes, strong ETag, 304 (as `/api/public/words/:wordId/audio`) | 400 non-UUID; 404 unknown or no recording |

Assets query: `language` and `type` (`grapheme|phoneme|syllable|word|sentence|ui_text`) required; `q` (max 100,
case-insensitive NFC substring); `tag` (max 40, exact, words only); `audio` (`missing|linked`); `review`
(a review state, or `changed` for an asset whose content changed since its review; Review states, below); `usedBy`
(`any|none|<app id>`); `sort` (`text`, the shared collation then id, default; or `updatedAt` descending); `limit` 1 to
200 (default 50); `offset` >= 0.

### 14.2 Rules

- **Keys** (`library.keys.ts`): `<languageCode>.<type>.<slug>`. Slug: trim, lowercase, whitespace to `-`, keep only
  letters, marks, digits, `_` and `-`, collapse `--`, strip leading and trailing `-`, cut to 60 code points, then
  drop a `-` the cut leaves at the end, so no slug ends in `-` (Git Issue #73). Empty result: `h` + first 8 hex of
  SHA-256 of the text. Collisions get `-2`, `-3`, and so on. UI text builds its slug from
  its app key instead of its text (section 14.3).
- **Registry** (`library.registry.ts`): one `library_assets` row per asset, written in the same transaction as the
  asset. The key is assigned once and never rewritten; delete sets `retired_at` and keeps the key, so it is never
  reused. Fingerprints: letter (text, notes, image, ordered sounds; audio over sound audio), phoneme (label, ipa),
  word (text, gloss, tags, segment ids; audio), syllable and sentence likewise; UI text (app key, text; audio).
- Syllable and sentence text is unique per language (409). Delete locks the row, refuses with `REFERENCED` when live
  content uses it, then retires the registry row; its recordings are kept (Audio versions, below). An empty patch changes nothing.
- **References** (Git Issue #114, `specs/114-reference-kinds`): gameplay documents reference syllables and sentences
  (section 19). The library projects them (`library.projection.ts`, the module's `projectReferences`, and
  `libraryReferenceProjector` for the start-up sync): `{ type, id, text, audioUrl }` in the document's language,
  reading each kind's rows of the language once; `audioUrl` is `<base>/api/public/{syllables,sentences}/<id>/audio` or
  null without a recording (origin-relative with an empty base, the fingerprint form; a replaced recording keeps the
  URL). A missing row is `not-found`, a row of another language `wrong-language`. A gloss is not projected.
  Both projectors look up the ids missing from the language together, a thousand per query (`findExisting`), so a document
  that names thousands of rows the language does not have costs a few queries, not one each (Git Issue #57).
  `lockLibraryReferenceTargets` locks referenced rows `FOR SHARE` in id order inside the save
  (`mockLibraryReferenceLocker` on the mocks); `src/shared/data/repositories.ts` runs it after phonics' lock and
  unions the keys found. The reference-guard repository contract (`reference-guard.repository.feature`, mock and
  Postgres) covers both kinds: a referenced row is refused, a save that references a deleted one is refused, and a
  delete racing a save has exactly one winner. Usages and `usedBy` list these references; UI text is never a reference
  kind.
- `services.read.open(language)` reads a language's library once and answers from memory, filtering and sorting each list
  once for all its pages (Git Issue #41): `list` (without the review states, Git Issue #40) and `wordSegments`
  for the requirement checks, `files` for the sizes of a language's asset set, and `toRecord()` (Git Issue #41), the letters, syllables, words and sentences missing audio,
  each with whether a recording waits for review and, for a letter, its unrecorded sounds. A UI text (its recording is optional) and
  a phoneme (recorded as its letters' sounds) are left out.
- Reads list only live registry rows. An asset without a registry row (or the reverse) is a server error (500).
- **Snapshots**: one transaction with a per-language advisory lock. The digest covers the live rows' ids and
  fingerprints; if it equals the latest snapshot's, that snapshot is returned with `unchanged: true` and nothing is
  stored. Id `<lang>-<YYYY-MM-DD>.<n>` (UTC day, never before the last stored snapshot's day; `n` counts within the day), in
  the order they are stored. The latest, and "newest first", go by `created_at`, when the library was read, then day and `n`:
  a Publish stores what it read before it wrote its files, so its snapshot can have a higher number than one of a newer
  library taken by hand meanwhile, which stays the latest (Git Issue #58). A snapshot taken by hand is never dated before the
  latest, so a clock that steps back does not change the order.
  Items are copies of the registry rows sorted by type and key. Snapshots are immutable. A Publish does the same in two steps
  (Git Issue #58): `capture` reads the rows and stores nothing; `keep` stores them inside the caller's unit of work, under the
  same locks and rules, with `created_at` the moment they were read and the id given when stored. `createdBy` is shown only to
  editors: on REST to the editor roles, and on MCP by the registry's rule, to an `edit` token whose owner has an
  editor role (never an `upload` token, nor an `edit` token owned by a contributor) (Git Issue #70 review).
- Counts: `liveCounts` (used by languages) counts graphemes, phonemes, words and sentences from the registry;
  `countForLanguage` counts syllables, sentences and UI text; the summary counts come from the sources and include
  syllables and UI text (whose `missingAudio` is always 0).
- Media limits and types as in section 13.2 (audio only).
- **Match across languages** (`library.match.ts`, R-57, Git Issue #55): `matchReferencesByKey(repository, sounds)`
  matches references of one language in another for a language version (19.3), reading each language's live registry
  rows once (retired rows dropped in memory, as the read service does) and, when a sound is referenced, each language's
  sounds once (the `sounds` port: phonics' `listSounds` of the language's live letters, wired in `src/app.ts`). A
  letter, word, syllable or sentence matches the live row of the same type whose key has the source row's slug
  (`<to>.<type>.<slug>` for `<from>.<type>.<slug>`): the key is assigned once and never rewritten, so a word or sentence
  seeded from the template (12.2) keeps the template's slug after it is translated. A sound (no key) matches the target
  letter's sound whose phoneme is the target phoneme, the letter and phoneme each matched by key. A key with a
  collision suffix (`-2`, `-3`, …, from creation order) on either side, or a slug several live target rows share (the
  slug without its suffix), is never matched by itself: the reference needs a choice, with the candidates (the target
  rows of that type and slug, by key, with their texts; for a sound, the target sounds of the candidate letters and
  phonemes). A filled reference carries the source and target texts; a caller's choice (`choices`) is taken as given
  and labelled the same way. No candidate: missing, labelled with the source row's text (a sound: `<letter>
  /<phoneme>/`, the phoneme without the slashes it may be written between); no source row of that type in the source
  language (unknown, of another language, retired): missing with no label.
- **Media drafts in the lists** (Git Issue #83, R-58): every `GET /api/library/assets` item (and `library_list_assets`)
  carries `pendingMediaDrafts`, the number of its pending drafts (a letter counts its sounds' recordings), and the list
  takes `mediaDrafts=pending|none` as it takes `audio`. The counts of a language are one grouped read
  (`countPending`), made once per list or per opened library, never per item; the asset detail counts its own drafts.
- **Media drafts** (Git Issue #83, R-58; `library.media-drafts.*`): a picture or recording written with a bearer token
  (REST or MCP) for a letter (its picture, or a sound's recording), a word, a syllable or a sentence is a row in
  `library_media_drafts` and a file under the asset's prefix, `<prefix>/drafts/<draftId>.<ext>`, that no row points
  at, so no public route serves it. The file is checked as an upload is (type, size, first bytes). One `pending` draft
  per slot (asset, field and, for a letter's recording, sound): a newer one supersedes it in the same write and its
  file is removed. Accept (session, editor): the asset and the draft's file are checked again (404, 409), then one unit
  marks the draft `accepted` with `reviewedBy`/`reviewedAt`, points the asset's row at the draft's file (key, type,
  fingerprint, bytes), touches its registry row and records a recording as the next audio version; a picture served
  before is removed afterwards, a recording is kept (Git Issue #39). Discard marks it
  `discarded` and removes its file. The audit log's `change` entry of an accept or a discard (Git Issue #118) names
  the asset as well as the draft, so the asset's history shows who accepted or discarded its file. Any signed-in caller may read a pending draft's file (the asset detail lists it to
  every role); accepting and discarding need an editor's session. Deleting the asset (or the sound) deletes its drafts
  and their files; a draft stored while a person deletes its asset is found by propose's check after the insert,
  forgotten with its file, and answered 404. A file stored for a draft whose row cannot be written is removed; one whose
  commit is in doubt stays, as an upload's does (Git Issue #39). If that commit does land, propose has already answered
  the error, so what follows an insert was not done: the superseded draft's file stays in the store, unserved, and the
  check for an asset deleted meanwhile did not run, so a draft of a deleted asset can stay pending. Known
  race, left as is: accept reads the file served before its unit and removes it afterwards, so a person's upload
  landing between the two is replaced by the draft (accept wins); a recording's upload keeps its own version, and a
  picture's file stays in the store, unserved, as any file no row points at; taking the asset's write lock in accept would need the target's write to return the key it
  replaced, which is not contained in this change. UI text recordings stay live
  (they are never served to the apps through Publish). A person's upload is live, as before.
- **Audio versions** (Git Issue #39, R-60; `library.audio-versions.*`): a recording of a letter's sound, a word, a
  syllable or a sentence that becomes the served one is recorded in `library_audio_versions` in the same unit that
  points the asset's row at it and touches its registry row: the next number of its slot (from 1, never reused; units
  that write one slot run one after the other, on the row's lock and then an advisory lock), its own file, type,
  fingerprint, size, who uploaded it, when, and an optional note (trimmed, at most 500 characters). Two writes make a
  version: a person's upload, and a person's accept of a token's draft (uploaded by the token's owner when the draft was
  sent, with the draft's note). No write overwrites or deletes a version's file or row: not a replace, a removal, the
  sound's or the asset's delete, nor an accept. The same file uploaded twice is two versions, with two fingerprints, so
  the next snapshot is a new one. If the unit's work fails or is refused, nothing
  can be committed, so nothing is recorded and the new file is removed. If the work finished and the commit then answers
  an error (the connection dropped), the database may still finish it, unseen by any read made meanwhile, so the file
  stays: at worst it is left behind, never served. A token's draft follows the same rule.
  - The asset's own columns still say which recording is served, so every read, public URL and projection is unchanged;
    `current` is true for the version whose key and fingerprint the asset (or the sound) serves.
  - A served recording without a version (written by the previous image or the Feed The Monster seed) is recorded first,
    with uploader and time unknown (null), when its versions are listed, it is replaced or removed, or its asset is
    deleted. Where an accepted draft names its file, that draft's sender, time and note are the version's. For a letter,
    what its audio fingerprint is made of is kept in the same unit, and taking a snapshot first does this for every live
    letter with audio that has no such set, so a snapshot leads to what it holds. The migration does it for every
    recording it finds (33).
  - The previous image writes in place, so several versions can name one key. The file route decides by the bytes it reads: it
    makes the fingerprint again from them, with each checksum kind the store drivers report (`sha256`, `md5`), and answers
    them only for a version with that fingerprint; any other one, and a version whose file is gone, is a 404, never other
    bytes. A recording from before fingerprints was given one that holds no checksum (`legacyFileFingerprint`), which no
    bytes match: it is answered while the bytes are no other version's and no later version names its key. Only a
    version without a size is answered this way: sizes came later (`0028_library_file_sizes`) than fingerprints
    (`0016_phonics_fingerprints`), no migration filled them in, and every write of a size writes a fingerprint with a
    checksum. Known limit: a recording stored between the two has a checksum and no size, and cannot be told from one
    before fingerprints, so if its file holds bytes that no version has, they are answered as its own.
  - `uploadedBy` is shown to editors only, null to others, as a snapshot's `createdBy` is on REST.
  - **From a snapshot**: a word's, syllable's or sentence's item leads to the version with its `audio_fingerprint`. A
    letter's fingerprint is a hash over its sounds', so the registry writer keeps what each was made of in
    `library_grapheme_audio` in the write that stores it (`soundAudio` of the registry facts; `soundAudioOf` reads it).
    The sounds whose recording was replaced before versions were kept are named in `notKept`; with none kept it is a 404,
    "was not kept".
  - Each version has an id of its own, for a review state per version (F20, Git Issue #40). UI text recordings and letter
    pictures have no versions, and a `note` that is not blank on a UI text's recording is a 400. No route makes an old version current again: download it and upload it.
  - **A language with recordings cannot be deleted** (12): recordings outlive their item, so `countRecordings` counts the
    language's versions and sound sets. Recording a version locks the language row `FOR SHARE`, as every write that adds
    a row to a language does, so a delete and an upload at once never leave a recording without its language. The delete counts the recordings before it
    takes the language from reviewers (Git Issue #61), so a refused one changes no reviewer; the order of locks is the
    language row, then the allowlist.
- **Review states** (Git Issue #40, R-61; `library.reviews.*`): an asset and each of its recording versions is
  `notReviewed`, `aiChecked`, `nativeReviewed` or `problemFound`. `library_reviews` holds the history, one row per entry
  (a state, a comment or both, who, when, and whether by a session or a token); the current state is the newest entry's
  with a state, and `notReviewed` when there is none, so a new recording version starts there.
  - Editors set any state from any state. `problemFound` needs a comment (400). An entry needs a state or a comment.
  - A token, on REST or MCP, sets `aiChecked` only and may comment; another state, or `aiChecked` over a person's
    `nativeReviewed` or `problemFound`, is a 403. That check and the insert run under an advisory lock per asset or recording,
    so a person's state set at the same moment is never replaced. The same transaction locks the asset's registry row, so an
    asset deleted meanwhile takes no entry (404).
  - An asset's state stays when its content changes; `changedSince` is then true: the entry's `content_fingerprint` is not
    the asset's marker now (`library.reviews.marker.ts`). The marker covers what a learner sees or hears described: the
    text, the gloss, a letter's picture and sounds, a word's segments (each sound and its letter's text) and the
    pronunciation derived from the phonemes, so a phoneme's IPA edit marks the letters and words that show it. As designed, they show a phoneme by its IPA, or by
    its label when it has none, so an edit to the label of a phoneme that has an IPA marks that phoneme only. Tags, notes
    and recordings are not in it. It is not the registry's `content_fingerprint` (section 14.1), which snapshots and the
    content copy use and which has the tags and notes but not the pronunciation.
  - The same marker keeps a review from landing on content its writer never saw: the detail, each audio version (its
    asset's marker, null for a deleted asset) and `library_list_reviews` carry it as `contentMarker`, opaque to clients.
    Both POST routes and `library_add_review` take it back, optionally; when it is not the asset's marker now the answer is
    409 `REVIEW_CONTENT_CHANGED` and nothing is stored. Every entry keeps the marker that was checked, a recording's its
    asset's, so an edit that lands between that check and the insert, or any time later, shows as changed since.
  - The list items and the detail carry the asset's own state as `review: { state, reviewedAt, changedSince }`, read once per
    language for a list and by the asset's own rows (`library_reviews_asset_idx`) for a detail and its recordings (the marker of one letter or word is made from its own
    rows, sounds, letters and phonemes, not from its language's), and `review` filters on it; an audio version carries its own `review` with the same fields, `changedSince` against its asset's content now (false once the asset is deleted). A UI text has its own
    approval (14.3): its `review` is null, setting one is a 400, and a list of UI text filtered by a state is empty.
  - `createdBy` is shown to editors only, null to others, as a version's `uploadedBy`. The REST history answers a deleted
    asset's id; `library_list_reviews` does not (`NOT_FOUND`), as it also reads the live asset's state and marker.
  - Information only: requirement checks, snapshots, language manifests and Publish do not read it; the library lists the
    checks and the asset set use (`items`, and `open()`'s) carry no review state.
  - The service does not decide roles; the routes do (`requireRole(EDITOR_ROLES)`), so the reviewer routes (section 41, Git
    Issue #61) can call it for a reviewer's languages later. Nothing does today: `/api/library` refuses reviewers.
- **Provenance** (Git Issue #58, R-66; `library.provenance.service.ts`): `services.provenance.record(language, keys, by)`
  captures what a snapshot would hold and answers `{ assets, keepSnapshot }`: `keepSnapshot(unit)` stores the snapshot in
  `by`'s name (the latest one when nothing changed) in the caller's unit and answers its id; `assets` has per key its
  review state (`{ state, changedSince }`) and its served recordings, each with its sound, version number and own state.
  Fingerprints are not copied: the snapshot holds them and never changes. No keys: nothing is captured and `keepSnapshot`
  is null. An asset deleted since its key was read is left out. Publish is its only caller.
- **Bulk import** (`library_upsert_assets`, MCP only, R-15): see section 28.5. One type per call, 1 to 500 items. A dry
  run (default) returns `{ created, changed, unchanged, conflicts, planHash }` and takes no locks. Apply needs
  `dryRun: false` and `expectedPlanHash`; it waits for the process gate (`MCP_UPSERT_CONCURRENCY` slots, FIFO, 15 s,
  then 409 "Another library import is running"), opens a unit of work that try-locks the language (409 if another
  import holds it), locks matched rows, re-plans (409 if the hash differs or conflicts appear), resolves references,
  writes assets, sounds and segments, then registers or touches registry rows. It never deletes and never renames
  (the natural key is text, label, or `uiKey` for UI text). Updatable fields: phoneme `ipa`; grapheme `notes` and added `sounds`; word
  `gloss`, `tags`, `segments` (replaced); sentence `gloss`; UI text `text` (translations only; section 14.3).
- Ports: `languageExists`, `repository`, `references` (`usages`, `targetApps`, `appExists` from apps), `sources`
  (phonics supplies grapheme, phoneme, word), `now`, `generateId`. Exports `templateSentences`, `liveCounts`,
  `countForLanguage`, `services.read.open` (one read of a language's library for checks).

### 14.3 UI text (R-47, R-48, R-49)

Git Issue #43, `specs/043-ui-text`. The parent app's interface strings: one row per app key and language in
`ui_texts`, each with a registry row of type `ui_text`. English (`en`, `UI_TEXT_SOURCE_LANGUAGE`) is the source;
every other language translates it. Service `library.uitexts.service.ts`; its own routes `library.uitexts.routes.ts`
are declared before the text asset routes (`createTextAssetRouter`'s `before`).

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/api/ui-texts?language=` | any | 200 `UiText[]`, in the English file's order | 400 |
| POST | `/api/ui-texts` `{languageCode, uiKey, text}` | editor | 201, `Location` | 400; 409 key taken |
| POST | `/api/ui-texts/import/preview` `{strings}` | editor | 200 `UiTextImport` (`applied: false`); writes nothing | 400 |
| POST | `/api/ui-texts/import` `{strings}` | editor | 200 `UiTextImport` (`applied: true`) | 400; 409 |
| POST | `/api/ui-texts/:id/approval` | editor, session | 200 `UiText` | 400; 403 token; 404; 409 |
| GET | `/api/ui-texts/audit` | any | 200 `UiTextAudit` | none |
| GET | `/api/ui-texts/export?language=` | any | 200, attachment `<code>.json` | 400 unknown language; 409 no English |
| GET/PATCH/DELETE | `/api/ui-texts/:id` (PATCH `{text?}`) | PATCH, DELETE editor | 200 / 200 / 204 | 404; 400; 409 English with translations |
| GET | `/api/ui-texts/:id/usages` | any | 200 `[]` | 400 |
| PUT/GET/DELETE | `/api/ui-texts/:id/audio` | PUT, DELETE editor | 200 / 200 bytes / 204 | 400, 404, 413, 415 |

- **Key and text**: `uiKey` is dot-separated parts of letters, digits, `_` and `-`, at most 200 characters. A text is
  NFC-normalized, 1 to 1000 characters, not blank, and otherwise kept exactly: spaces at its ends stay (other library
  text is trimmed). The language and key never change; saving the same text changes nothing.
- **Library key**: built from `uiKey` with dots as dashes (`RegistryEntry.keyText`), through the slug rules above:
  `common.tryAgain` in French is `fr.ui_text.common-tryagain`. The content fingerprint covers `uiKey` and text.
- **Import** (`{strings}`, 1 to 2000): the language `en` must exist (400). The preview and the import share one plan:
  added, changed, unchanged, and the strings in the CMS that the file lacks (kept). Positions follow the file; kept
  strings follow in their earlier order. The import runs in a unit of work holding `en`'s import lock; new and changed
  strings register or touch the registry, a string that only moves writes neither its `updated_at` nor the registry;
  a batch conflict is 409 "preview the file again".
- **Translations**: need the English of their key (400), keep its `{name}` placeholders and add none (400), and store
  that English in `source_text`. A new or reworded translation is a draft: the approval is cleared and `source_text`
  set to the English now.
- **State**, worked out on each read: `outOfDate` when `source_text` differs from the English now (it wins), else
  `approved` when `approved_at` is set, else `draft`; `null` for English. A key with no row is missing.
- **Approval**: `requireSession()`, then an editor. English is 400; a key without English is 409; a translation that
  no longer keeps the English's placeholders is 400. Sets `approved_at`, `approved_by` (the email) and `source_text`;
  keeps `updated_at` and leaves the registry row as it was.
- **Delete**: an English string with translations is 409, naming how many. The recording is deleted with the row.
- **Recordings**: optional, at `ui-texts/<id>/audio.<ext>`, with the library's media rules. The summary's
  `missingAudio` is always 0 for `ui_text`.
- **Audit**: the English total and, for every language except `en` and retired ones, in code order, the counts of
  missing, draft, out-of-date and approved strings and the keys of the first three, in English order.
- **Export**: every English key in English order, with the language's text when its translation is approved and up
  to date, else the English; written line by line (`JSON.stringify` per key and text, two-space indent, a final
  newline) so keys that look like numbers keep their place. 400 for an unknown language, 409 while there is no
  English. Not public, not in Publish.
- **Games never see UI text**: `GAME_ASSET_TYPES` (the five game types) types the v2 language file, the language asset
  set and requirement rules; `ASSET_TYPES` adds `ui_text`.
- **MCP**: `library_list_ui_text_to_translate` and `ui_text` in the library tools (section 28.5); the bulk write
  refuses English and applies the draft and placeholder rules itself.

## 15. Engines and slugs (R-16, R-17, R-22)

Folder `src/features/engines`. Mounts `/api/engines`, `/api/engine-slugs`, `/api/core-slugs` (signed-in).

### 15.1 Routes

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/api/engines` | any | 200 `Engine[]` by slug (root collation) | none |
| GET | `/api/engines/:slug` | any | 200 | 404 |
| PATCH | `/api/engines/:slug` `{orientation?, cacheable?}` (at least one) | editor | 200 | 403; 404 |
| GET | `/api/engines/:slug/schema` | any | 200 `{ engineSlug, app \| null, schema \| null }` | 404 engine not initialized |
| GET | `/api/engines/:slug/cores` | any | 200 `Core[]` | 404 |
| GET | `/api/engine-slugs` | any | 200 reservations with `initialized` and `engine` | none |
| POST | `/api/engine-slugs` `{slug, confirmed: true}` | any | 201, `Location` | 400 not confirmed; 409 already reserved |
| GET | `/api/engine-slugs/:slug` | any | 200 | 404 |
| GET | `/api/core-slugs?engineSlug=` | any | 200 by engine then slug | none |
| POST | `/api/core-slugs` `{engineSlug, slug, confirmed: true}` | any | 201, `Location: /api/core-slugs/<engine>/<slug>` | 400 engine not initialized or has no core level; 409 reserved |
| GET | `/api/core-slugs/:engineSlug/:slug` | any | 200 | 404 |

### 15.2 Rules

- Slug: trimmed, `^[a-z0-9][a-z0-9-]*$`, max 64. Reservations are permanent: no rename, delete or reuse.
- An engine record (`engines`) exists only after the first engine ZIP upload (section 16). Fields: `title`,
  `urlTemplate`, `userType` (default `child`), `hasCoreLevel` (default false), `orientation` (`portrait`,
  `landscape`, `auto`; default `portrait`), `cacheable` (default true; changed only by PATCH).
- A core slug needs an initialized engine with `hasCoreLevel`. Core slugs are scoped per engine.
- `/schema` returns the schema app linked to the engine (section 19) and its active schema version: `app` is null
  when no app is linked; `schema` is null when the app has no version.
- PATCH calls `onChange('engine settings changed')`.
- Ports: `repository`, `onChange`, `gameplaySchemaOf(slug)` (wired to `apps.service.engineSchema`), `now`.
- Fixtures: engines `crwp` (three-tier) and `ftm` (two-tier), slug `letter-trace` reserved only, cores `my-family` and
  `the-cat`.

## 16. Content items: uploads and versions (R-18, R-19, R-20, R-26, R-35)

Folder `src/features/content-items`. Mount `/api/content-items` (signed-in).

### 16.1 Routes

| Method | Path | Roles | Session-only | Success | Errors |
|---|---|---|---|---|---|
| POST | `/` (multipart) | any, but a contributor's session (Git Issue #83: a token uploads, an `upload` token acting as a contributor) | no | 201 new or 200 replay, `Location: /api/content-items/<id>`, `UploadResult` | 403 for a contributor's session, before the body is read; see 16.2 |
| GET | `/?kind&status&engineSlug&langCode` | any | no | 200 `ContentItem[]`, newest first | none |
| GET | `/superseded` | any | no | 200 `{ scanned, freedBytes, items }` | none |
| DELETE | `/superseded` | editor | yes | 204 | 403 |
| GET | `/:id` | any | no | 200 | 404 |
| GET | `/:id/provenance?revision&langCode` | any | no | 200 `ContentItemProvenance` (16.3) | 400; 404 for an unknown version, or a `revision` that did not ship it |
| GET | `/:id/icon` | any | no | 200 PNG, `Cache-Control: private, max-age=300` | 404 no icon |
| POST | `/:id/previews` `{channel?}` | any | yes | 201, `Location: /api/previews/<token>/`, `Preview` | section 17 |
| PATCH | `/:id` `{versionNotes <=2000}` | editor | no | 200 | 404 |
| DELETE | `/:id?force=true` | editor | yes | 204, or 200 `{item, publicFilesKept, message}` when forced on a live version (`publicFilesKept` is the delete's own result: true while a recent revision uses the version, so true whenever this answer is sent) | 404; 409 `VERSION_IS_LIVE` `{liveRevision}` |
| POST | `/:id/promotion` | editor | yes | 200 `{ item, replaced }` (old model) | 403; 404 |
| POST | `/:id/demotion?dryRun=` | editor | yes | 200 `{ dryRun, item, cascaded }` (old model) | 403; 404; 409 not in production |

### 16.2 Upload rules (`content-items.uploads.ts`)

- Multipart fields: `file` (the ZIP, magic `PK\x03\x04` or `PK\x05\x06`) and `icon` (PNG signature). Form fields by
  `kind` (strict; empty strings count as absent; `versionNotes` defaults to `''`):

  | kind | Fields |
  |---|---|
  | `engine` | `engineSlug`, `versionNotes`, `title?` <=200, `urlTemplate?` <=500, `userType?` <=32, `hasCoreLevel?` `true\|false`, `orientation?` |
  | `core` | `engineSlug`, `bookSlug`, `versionNotes`, `bookTitle?` <=200 |
  | `lang` | `engineSlug`, `langCode` (lowercased, 1-64), `bookSlug?`, `versionNotes` |

- Errors: 400 `BAD_REQUEST` (missing `file`, not a ZIP, icon on a non-language upload, icon not PNG, language upload
  without icon, engine slug not reserved or not initialized, new engine without `title` and `urlTemplate`, `core` on
  an engine without core level, core slug not reserved, language pack on a core-level engine without `bookSlug`,
  `bookSlug` on a two-tier engine, unknown language, any refused pack entry); 403 (contributor changing an existing
  engine's settings or a book's title); 409 (pack keys already exist; idempotency conflicts); 413; 415 not multipart;
  503 (content store write, checksum or manifest failure; shutdown; private store failure).
- Engine upload: the first creates the engine record (needs `title`, `urlTemplate`); later ones may change `title`,
  `urlTemplate`, `userType`, `hasCoreLevel`, `orientation` (not by contributors). Core upload creates or updates the
  book record (title = `bookTitle`, else the existing title, else the slug). Language upload needs an existing
  language; a book slug only needs to be reserved.
- Version numbers count per slot (`kind`, engine, book, language) through `content_item_versions`, allocated before
  extraction, so a failed upload leaves a gap. New versions have status `development`.
- **Idempotency-Key** (optional header, 1 to 200 visible ASCII characters, scoped per uploader): claimed before the
  body is read. A pending claim answers 409 with `Retry-After: 5`; a claim older than 15 minutes can be taken over and
  the original request is fenced out. A finished key with the same fingerprint (kind, engine, book, language) replays
  the item (200, `deduped: true`, `requirements: null`); a different fingerprint is 409. Any failure releases the
  claim.
- **Extraction** (`content-items.packs.ts`, at most 2 at once per process): every entry is classified before any write.
  Skipped: folders, `__MACOSX/`, `.DS_Store`, `Thumbs.db`, empty files. Refused: symlinks, encrypted entries, bad
  paths (backslash, `?`, `#`, control characters, empty or dot segments), segments over 255 bytes, keys over 1024
  bytes, duplicates, NFC or case clashes, file-and-folder clashes, more than `PACK_MAX_FILES`, more than
  `PACK_MAX_BYTES`, no files. Files are written create-only, up to 16 at once, hashed (MD5 and SHA-256) and checked
  against CRC32 and the store's checksum. The shallowest `index.html` and root or `static/js/` `.js` files have
  root-relative URLs rewritten to `./`. The manifest (section 23.3) is validated and written last. On failure every
  written key is deleted (manifest first).
- Order: extract pack, store public icon, store private ZIP and icon, fence, apply engine or book settings, insert the
  row (stores `packBytes`, `packFileCount`, `iconBytes`, `iconSha256`). The settings change is not atomic with the
  insert.
- **Requirements file** (engine and core uploads only): `asset-requirements.json` at the ZIP root or one folder down
  is read before extraction and saved after the insert as a version waiting for an admin (section 20). The answer's
  `requirements` is `{outcome:'none'}`, `{outcome:'saved'|'unchanged', revision}` or
  `{outcome:'invalid'|'error', message}`; null for language packs and replays. It never fails the upload.
- **Schema file** (engine uploads only, Git Issue #119): `content-schema.json` at the ZIP root or one folder down (the
  shallowest; two at that depth are refused) is read before extraction, through the ZIP's index (`apps.package.ts`):
  at most 5 MB, checked against the declared size before any byte is read and while reading, CRC32-checked, not
  encrypted or a link, UTF-8 (one leading BOM dropped), JSON whose root is an object, no U+0000 in a string or key. It
  is converted by the import (19.3) and, after the insert, checked against the latest version of the app linked to the
  engine then, and kept as that app's proposal (`app_schema_proposals`, replacing an earlier one). The answer's `schema`
  is `{outcome:'none'}`, `{outcome:'proposed', appId}`, `{outcome:'unchanged', appId, revision}` (equal to the app's
  latest version; nothing kept), `{outcome:'unlinked'}` (no linked app; nothing kept) or
  `{outcome:'invalid'|'error', message}`; null for book and language packs and replays. It never fails the upload and
  never writes a schema version. The version's id is generated before both package reads, which receive it.
- `autoAddedTo` is always null (uploads no longer touch manifests).

### 16.3 Version rules

- **Superseded**: status `development`, not one of the 2 newest of its slot (ties by id), not pinned by any manifest
  (section 39), and not used by the live revision or the last 10 revisions. Removal records pending deletions, deletes rows and private files, then, unless a
  publish is running, deletes public files no recent revision uses, and sweeps older pending deletions.
  `freedBytes` sums ZIP sizes. A version a manifest pinned after the scan stays: it is not deleted, its pending
  deletion is taken back and the answer leaves it out.
- **Pins and deletes are atomic** (review of #121 pull request 2): both deletes go through the repository's
  `deleteUnpinned(ids)`, which reads the pins and deletes only the ids no manifest pins in one step, answering
  `{ deleted, pinned }`. On Postgres it is one transaction: the rows are locked `for update` in id order, the pins
  are read (game-manifests' `pinnedItemIdsIn`), the rest are deleted. Every manifest write locks the versions it newly
  pins `for key share` in its own transaction (39.2), so a pin and the delete of its version wait for each other: a
  pin that comes first keeps the version (409 `VERSION_IS_PINNED` on a single delete, even when the service's own
  check found no pin), and a delete that comes first makes the pin 422 `UNKNOWN_VERSION`. On the mock nothing is
  awaited between the pin check and the delete. No foreign keys.
- **Delete one version**: refused with 409 `VERSION_IS_PINNED` `{ manifests: [{ id, name, langCode }] }` when a
  manifest of any purpose pins it, checked first and whatever `force` says (move the pin first); then refused with
  `VERSION_IS_LIVE` when the live revision uses it, unless `force=true`. Public
  files are kept while a publish runs or a recent revision uses the version; otherwise they are removed (manifest
  first, then files, then icon). A pending row stays until all public deletes succeed.
- **Provenance** (Git Issue #58, R-66; `content-items.provenance.ts`): `GET /:id/provenance` answers `{ itemId, origin,
  published }`.
  - `origin`: `{ kind: 'upload', snapshotId: null, uploadedAt, uploadedBy: { userId, role } | null, sha256 }`. The upload
    stores the ZIP's SHA-256 and the uploader's role at that moment (`uploaded_role`); the user id is looked up from
    `uploaded_by` when read. Never a name or an email. What was not stored is null, "not recorded"; nothing is filled in
    for older uploads. `kind` is `upload` only until the one-step build (Git Issue #56).
  - `published`: the newest published revision that lists the version, or `revision`; null when none did. `{ revision,
    publishedAt, rollbackOf, live, languages }`, each language `{ langCode, apps, record }` with the games that use the
    version. `record` is null when it was not recorded for one of those games; else `{ snapshotId, assetsTotal,
    reviewStates, assets }` over the assets those games use, `snapshotId` null when they use none. `reviewStates` counts
    the assets by state. `assets` (`{ key, audioFingerprint, review, recordings }`) is listed only when the answer has one
    language, null otherwise: name one with `langCode`.
- **Version notes**: PATCH replaces them (empty clears).
- **Pinned by**: list, get and the notes update add `pinnedBy [{ id, name, langCode }]` to each version a manifest
  pins (absent otherwise), from one read of the pins for the whole answer.
- **Channels (old model)**: promote makes a version `production` and returns the previous production version of its
  slot to `development`; demote cascades (an engine takes its production cores and language packs; a book takes its
  production language packs; `dryRun` only reports). Both call `onChange`.
- Ports: `packReferences()` (from revisions: live revision, live set, recent set, `publishRunning`),
  `pendingDeletions`, `engines`, `languages`, `objects`, `contentObjects`, `languageExists`, `readPackage`,
  `createPreview`, `claims`, `packLimits`, `shutdownSignal`, `onChange`, `logger`, `pinnedBy(itemIds)` (game-manifests,
  two reads; empty when not wired), `readSchema` (apps' `openPackage`, Git Issue #119), `provenance` (the shipped version from revisions, user ids from users,
  snapshots from the library).
- `db backfill-packs` (`src/shared/db/backfill-packs.ts`, CLI only) extracts packs and copies icons for older rows
  that lack them.
- MCP tools: section 28.5 (no upload tool; uploads are REST only).

## 17. Previews (R-20)

Folder `src/features/previews`. Created through `POST /api/content-items/:id/previews` (any role, session only); served at `/api/previews`
(public, exempt from the general rate limit).

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/:token` | 302 to `/api/previews/<token>/` | 404 |
| GET | `/:token/` | 200 entry `index.html` | 404 unknown or expired token; 409 no `index.html` in the package, or its ZIP is missing from storage |
| GET | `/:token/*path` | 200 file, `Access-Control-Allow-Origin: *` | 404 "No such file in this preview" |

- Token: 32 random bytes base64url (43 characters); any other shape is 404. TTL 30 minutes; an expired row is deleted
  on read (404 "This preview does not exist or has expired"), and every expired row when a preview is stored.
- Create: only for language packs (400 otherwise); 404 unknown item; 409 when the engine is not initialized or the
  channel has no engine or book pack. The ZIP set (engine, book, language) is chosen by the **old channel model**
  (`activeItems(channel)`, default `development`): production version, or the highest development version.
- `Preview` = `{ token, title, engineTitle, bookSlug, langCode, channel, orientation, entryQuery, entryUrl,
  expiresAt, zips[{name,size}] }`. `title` joins engine, book and language titles with a spaced em dash.
  `entryQuery` comes from the engine's URL template.
- Serving reads the private ZIPs and extracts them in memory (later ZIPs overwrite earlier ones; at most 512 MiB and
  20000 files, else 409), rewrites `index.html` (root paths, a console bridge posting `cr-preview-log` messages to the
  parent), and caches up to 8 packages per process. It does not use the extracted public packs.
- **Draft preview** (Git Issue #57): a game of a language with the library as it is now, before Publish.
  `POST /api/languages/:code/apps/:appKey/previews` `{contentId?}`, any staff role, session only (a bearer token: 403).
  It layers the packs the language's app list names (the manifest's pins, as Publish does; not the old channel model) and
  adds `content=/api/previews/<token>/cms-draft/content.json` to the engine's query. 201, `Location`, `DraftPreview` =
  `Preview` without `channel`, plus `content {id, name}` (the gameplay document that plays: `contentId`, else the first
  by name whose references resolve) and `contents` (each it could). 404 unknown language, app or document; 409 a part has no pack, the engine is
  not initialized, or the game has no gameplay document in the language; 422 `CONTENT_INVALID` when a reference no
  longer resolves.
  - `cms-draft/content.json` is worked out at each read by `apps`' `currentDocument`: the live gameplay version with
    its references resolved against the library again, and links that start at `/api/`. Nothing is stored: the public
    snapshot, the content store, the revisions and the CDN are not touched. Pending drafts of AI clients (media or
    gameplay data) are not in it. It carries `X-Content-Schema-Version` and hides a pack file of that name. Reads are
    limited per IP address (section 6.5).
  - The row is a preview with `channel` `draft` and the document's id in `item_id` (text columns: no migration). An older
    image serves it as a plain preview, without the document.
  - The entry page also gets an in-memory `localStorage` and `sessionStorage`, only where the browser refuses the real
    ones: the sandbox does, and Feed The Monster stops without them. What a game saves is gone with the page.
  - A game that does not read `content` plays its own packed content, so it shows no library change.
- Headers: `Content-Security-Policy: sandbox allow-scripts allow-pointer-lock allow-popups; default-src 'self'
  'unsafe-inline' 'unsafe-eval' data: blob:; frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN`,
  `Cache-Control: no-store`, `Referrer-Policy: no-referrer`. The sandbox gives an opaque origin, so cookies are not
  sent. Preview tokens are redacted in logs.

## 18. Activity library (R-21)

Folder `src/features/activity-library`. Mount `/api/activity-library` (signed-in), read-only, any role.

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/` | 200 `{ engines: ActivityEngine[] }` | none |
| GET | `/:engine` | 200 engine detail: settings, versions, requirements summary, books with versions and requirements | 404 |
| GET | `/:engine/languages/:code?book=` | 200 language tier detail: versions, the app (key, state, title, visible, problems, packs), library check | 404 |

- The tree is the union of engine records, reserved slugs and uploaded items; books likewise. `kind` is `book-player`
  when the engine has a core level (or has books without a record), else `game`. Each tier lists `count` and `newest`
  (chosen by the language-apps live-version rule). Engines and books sort by title, languages by display name.
- Ports: `engines`, `contentItems`, `languageNames()`, `requirementsOf(scope)`, `appOf(code, appKey)`,
  `checkApp(app, code)`.
- No web screen uses it at `934e6fe` (PRD R-21).

## 19. Apps: schemas and gameplay data (R-22, R-23, R-24, R-25, R-56, R-57)

Folder `src/features/apps`. Mounts `/api/apps` (signed-in, 5 MB JSON) and `/api/public/contents` (public, any
origin).

### 19.1 Routes under `/api/apps`

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/` | any | 200 `AppSummary[]` by name, then id (root collation) | none |
| POST | `/` `{name, url, schema?, definition?, engineSlug?}` | admin | 201, `Location` | 400 unknown engine; 409 `ENGINE_ALREADY_LINKED`; 422 `SCHEMA_DEFINITION_INVALID`, `IMPORT_FAILED`; 409 name taken |
| GET | `/:id` | any | 200 `App` | 404 |
| PATCH | `/:id` `{name?, url?, schema?, engineSlug? \| null}` | admin | 200 | 404; 400; 409 `ENGINE_ALREADY_LINKED`; 422; 409 name and schema save codes |
| POST | `/:id/schema/reload` (deprecated) | admin, session only | 200 | 404; 422 `SCHEMA_FETCH_FAILED`, `IMPORT_FAILED`, `SCHEMA_DEFINITION_INVALID`; 409 save codes |
| DELETE | `/:id` | admin | 204 | 404; 409 still has contents |
| GET | `/:id/schema` | any | 200 active `SchemaVersion` | 404 |
| GET | `/:id/schema/versions` | any | 200 summaries, newest first | 404 |
| GET | `/:id/schema/versions/:revision` | any | 200 | 404 |
| POST | `/:id/schema/versions` `{definition, baseRevision, importedFrom?}` | admin | 201 `Location` (new) or 200 (identical to latest) | 404; 422 `SCHEMA_DEFINITION_INVALID`; 409 `SCHEMA_REVISION_CONFLICT`, `SCHEMA_VERSION_TAKEN`, `SCHEMA_VERSION_NOT_GREATER`; 403 a token's first version |
| POST | `/:id/schema/versions/:revision/activate` | admin, session only | 200 | 404; 409 `ACTIVATION_BLOCKED` `{revision, blocking}` |
| GET | `/:id/schema/versions/:revision/readiness` | any | 200 `{revision, active, ready, blocking}` | 404 |
| GET | `/:id/schema/activations` | any | 200 log, newest first | 404 |
| POST | `/:id/schema/check` `{definition}` | admin | 200 check result (never 422) | 404 |
| POST | `/:id/schema/import` `{from:'upload', schema} \| {from:'app-url'}` | admin | 200 import result (saves nothing) | 404; 422 `SCHEMA_FETCH_FAILED`, `IMPORT_FAILED` |
| GET | `/:id/schema/proposal` | any | 200 `SchemaProposal` (Git Issue #119) | 404 unknown app, no proposal, or a stale one (19.3) |
| DELETE | `/:id/schema/proposal?contentItemId=` | admin | 204 | 400 `contentItemId` missing or not a UUID; 404 unknown app or no proposal; 409 `SCHEMA_PROPOSAL_REPLACED` |
| GET | `/:id/contents?lang=&proposed=` | any | 200 summaries by name, language, id; `proposed=true` adds the proposed documents | 404 |
| POST | `/:id/contents` `{name, langCode, data, schemaRevision?}` | editor | 201, `Location` | 404; 400 unknown language; 422 `SCHEMA_REVISION_UNKNOWN`, `CONTENT_INVALID`; 409 name taken |
| GET | `/:id/contents/:contentId?schemaRevision=&draft=` | any | 200 | 404 (with `draft=true`: no pending draft for the revision) |
| GET | `/:id/contents/:contentId/versions` | any | 200 newest first | 404 |
| GET | `/:id/contents/:contentId/versions/:versionId` | any | 200 | 404 |
| POST | `/:id/contents/:contentId/versions/prepare` `{schemaRevision, fromVersionId?}` | editor | 200 `{ok, issues, data, basedOnVersionId}` (stores nothing) | 404; 422 `SCHEMA_REVISION_UNKNOWN`, `CONTENT_VERSION_UNKNOWN` |
| POST | `/:id/contents/:contentId/resolve` `{schemaRevision?}` | editor | 200 | 404; 422; 409 `CONTENT_VERSION_MISSING` |
| POST | `/:id/contents/:contentId/language-version` `{langCode, name?, schemaRevision?, dryRun?, choices?}` (Git Issue #55) | editor (session or bearer) | 201 + `Location` the draft was stored (a proposed document's: `?draft=true&schemaRevision=<n>`); 200 nothing stored (something missing or needing a choice, or a dry run) | 400 same or unknown language, bad body; 404 unknown app or document, a proposed document; 409 `CONTENT_VERSION_MISSING`; 422 `CONTENT_INVALID` |
| PATCH | `/:id/contents/:contentId` `{name?, langCode?, data?, schemaRevision?, basedOnVersionId?}` | editor | 200 | 404; 400; 422; 409 |
| DELETE | `/:id/contents/:contentId` | editor | 204 | 404; 403 a bearer token and a document that is not a proposed one |
| POST | `/:id/contents/:contentId/versions/:versionId/accept` | editor, session only | 200 the content, showing its new live version | 400; 403 bearer token; 404; 409 `CONFLICT` not a pending draft; 422 `CONTENT_INVALID` |
| POST | `/:id/contents/:contentId/versions/:versionId/discard` | editor, session only | 200 the draft's `ContentVersionSummary` | 400; 403 bearer token; 404; 409 `CONFLICT` not a pending draft |

Sending `schema` on create or PATCH adds `Deprecation: @1792627200` and a `Link` header to the versions route. Reload always adds them.

### 19.2 Public route

`GET /api/public/contents/:contentId`: `Cache-Control: no-store`, any origin. 200 with the document and
`X-Content-Schema-Version` when served from a version. 400 non-UUID; 404 unknown content or app; 409
`CONTENT_VERSION_MISSING` (no version for the active schema); 409 `CONTENT_NOT_RESOLVED` (references without a
resolved snapshot). An unresolved reference is never served. Anyone with the UUID can read it.

### 19.3 Rules

- **Apps**: name 1 to 100, unique. `url` absolute http(s), max 2048, no userinfo. The schema URL is
  `<url directory>/content-schema.json`. Fetch: GET, no credentials, 10 s total, 5 MB, at most 3 redirects, http(s)
  only. Creating with `definition` saves and activates revision 1 (source `builder`); with `schema` (deprecated) imports
  it (`import-upload`); with neither, the app is schemaless (`schemaStatus` needs import).
- **Engine link** (R-22): at most one app per engine and one engine per app (409 `ENGINE_ALREADY_LINKED`
  `{engineSlug, appId, appName}`); the engine must be initialized (400); `null` unlinks.
- **PATCH with `schema`** (deprecated): the new version and the name, URL or engine change are written in one
  transaction (`updateAppWithVersion`, locking the app row): a refused version writes nothing, and a change refused at
  the write (the app gone, its name or engine taken meanwhile) stores no version either (Git Issue #71). A schema equal
  to the latest version saves no version, as a save does.
- **Schema versions** (R-23): immutable, numbered 1, 2, ... per app, with a unique semver `schemaVersion`. Save order:
  same string and same definition as the latest returns 200 `created: false`; definition errors 422; `baseRevision`
  not the latest 409 `SCHEMA_REVISION_CONFLICT`; string used 409 `SCHEMA_VERSION_TAKEN`; string not greater 409
  `SCHEMA_VERSION_NOT_GREATER` `{latestSchemaVersion, suggested}`. Saving never activates except the first version,
which a token may not save (403 `FORBIDDEN`, Git Issue #83: it would be active at once).
- **Activation is a person's act** (Git Issue #83): `POST …/activate` and the deprecated `POST …/schema/reload` are
  session-only (403 `FORBIDDEN` for a bearer token, before the role); no MCP tool activates a version.
- **Definition format** `cms-definition/1` (`apps.definition.ts`, `apps.compile.ts`, `apps.guardrails.ts`): limits 5000
  nodes, 200 named definitions, keys up to 200 characters, 1 to 500 enum values, unions of 2 to 4 options, patterns up
  to 512 characters that compile with `u` and pass a ReDoS check, depth warning from 4 and error above 8, 100k
  expansion budget. Reference kinds, in canonical order, `grapheme`, `word`, `sound`, `syllable`, `sentence` (the last two Git
  Issue #114). Compiles to an authoring schema (references as `{type, id}` with `x-cms-ref`) and a public schema, whose
  reserved definitions are appended in the order `cms-grapheme`, `cms-word`, `cms-sound`, `cms-grapheme-sound`,
  `cms-syllable`, `cms-sentence` (only those the references need; the last two are `{ type, id, text, audioUrl }`, open
  objects; the first four are spec 017's contract §5.3, unchanged). The fixture `cms-public-defs.json` holds all six:
  the first four match ftm-cms's `CMS_DEFS`, the last two are this API's.
- **Breaking changes** (`apps.versioning.ts`): changes are classed breaking (field removed, now required, type changed,
  constraint tightened, enum value removed, and others) or additive. Suggested bump: `major`, `minor`, `patch` or
  `none` (`initial`, 1.0.0, for the first). A version that bumps less than suggested gets a non-blocking warning.
- **Import** (`apps.import.ts`): JSON Schema 2020-12; the root must be an object or map; unmodelled constructs become
  `raw` fragments with warnings. Import never saves.
- **Proposals** (`apps.proposals.service.ts`, Git Issue #119): an engine upload's schema file (16.2) is converted by the
  import and refused (`invalid`) when the import refuses it or the check against the linked app's latest version has
  errors. A file equal to that version keeps nothing (`unchanged`); otherwise it becomes the app's one proposal, with
  the upload's item id, the engine, the import's warnings, the uploader and the time. A failure to keep it answers
  `error` with the fixed message "the proposal could not be stored"; the failure itself is logged with the engine and
  the upload's id, as `errorFields` gives it (no values, Git Issue #149), never answered. Reading it answers an import
  result (`source` `import-upload`, `sourceUrl` null; the check run at the read, its warnings after the import's) plus
  `appId`, `contentItemId`, `engineSlug`, `uploadedBy`, `createdAt`. A proposal whose `engineSlug` is no longer
  the app's engine (the app was re-linked to another engine, or unlinked) is stale: it is ignored, not served (404
  as no proposal), and the next upload of the app's engine replaces it. An admin saves its `definition` with the versions
  route (`importedFrom` `import-upload`) and dismisses it, naming the `contentItemId` read: when a newer upload has
  replaced it since, nothing is deleted and the answer is 409 `SCHEMA_PROPOSAL_REPLACED` (`details.contentItemId`, the
  stored one's; the repository removes only the named upload's proposal, in one statement); deleting an app (REST or MCP) deletes its proposal. No tool
  reads or dismisses proposals.
- **Activation**: locks the app; activating the active version records nothing; refused (409 `ACTIVATION_BLOCKED`)
  while any document lacks a live version for the target or has an unadopted edit from the previous release. On
  success it updates the app's mirror columns and each document's mirror, and appends to the activation log.
- **Fetch time** (Git Issue #73): `schemaFetchedAt` describes the version in force, as `schema` and
  `schemaVersion` do. Activation sets it with the schema: the target's save time when it was fetched from the app's
  URL (source `import-app-url`), null when it was uploaded or built, and null for a legacy version activated again.
  A first version saved from the app's URL (the reload, or `importedFrom` `import-app-url`) sets its save time;
  saving a later version leaves it; the start-up sync keeps a legacy app's earlier time.
- **Gameplay documents** (R-24): unique per app, language and name; the language must exist (re-checked under a
  `FOR SHARE` lock). A schemaless app refuses documents (422). Each data write validates against the target schema
  version (Ajv 2020, strict, all errors, at most 50 issues listed) and stores an immutable content version (source
  `editor`, `re-resolve`, `adopted` or `accepted`). A rename alone writes no version. The live version is the newest
  version per document and schema version (drafts are not versions); the served version is the live one for the active schema. `basedOnVersionId` must belong to the
  document but need not be the newest (last write wins).
- **Drafts** (R-56, Git Issue #120): a create, data change or re-resolve made with a bearer token (REST or an MCP tool)
  stores a row in `app_content_drafts` (`insertDraft`), never in `app_content_versions`, and no reference rows: never
  live, never served, and nothing that reads the current version (public URL, Publish, manifests, readiness, counts,
  usages, the previous image) sees it. One pending draft per document and schema version (a unique partial index): a
  newer one marks the earlier `superseded`. **A token adopts nothing**: a data change is a draft of what it sent; a
  re-resolve of a stored document (unversioned, served as `legacy`, or with a previous-release edit) is a draft of that
  stored document; a rename over a previous-release edit keeps `syncedAt`, so the edit stays to be seen. A token may
  rename; a language change, deleting any document but a proposed one, and a data write to an app without schema
  versions are 403 `FORBIDDEN`. Accept (session only, editor) validates the draft against its schema version and
  resolves its references again, adopts a previous-release edit first, then in one transaction re-checks the draft is
  still pending (`FOR UPDATE`), stores a live version (`source: accepted`, `basedOnVersionId` = the draft) with its
  reference rows and marks the draft `accepted` with `reviewedBy`/`reviewedAt`. Discard marks it `discarded` the same
  way; nothing else changes.
- **Proposed documents** (Git Issue #120): a token's create stores only a draft carrying the new document's `name`
  and `langCode`, under a content id with no `app_contents` row (an advisory lock per proposal serialises its writes;
  the name must be free among the language's documents and pending proposals, else 409). It is not a content: not
  listed unless `?proposed=true` (the `app_contents_list` tool asks for them), `proposed: true`, read only with
  `?draft=true`, not counted, never blocking an activation; its public URL answers 409 `CONTENT_VERSION_MISSING` here
  and 404 on the previous image; Publish and the manifests never see it. A token's change is a new draft of it; prepare
  copies its draft; anyone with edit rights may delete it. Accepting its draft creates the content row (same id) and
  its first live version in one write. A proposal never blocks a person: a person's document may take its name, and
  accepting it is then 409 (the name is taken, nothing changes; the editor discards it); deleting its app deletes it
  and its drafts in the same transaction. The views add `drafts` (the pending ones, by revision, each with its `source`
  since Git Issue #55, so a client can say who wrote it) and `proposed` to a
  document and `draftStatus`, `reviewedBy`, `reviewedAt` to a version; `?draft=true` reads the pending draft. Accept,
  discard and the draft-mode writes are `change` entries in the audit log like every other write (section 40.3, Git
  Issue #118): REST through the mounts' change handler, MCP through the registry's `onWrite`.
- **Language versions** (R-57, Git Issue #55, `createLanguageVersion`): the source must be a document of the app (a
  proposed document is 404), the target language must exist and differ from the source's (400). The source's live
  version for the revision (default active; none, or a legacy app: 409 `CONTENT_VERSION_MISSING`) is copied; each
  reference (`collectReferences`) is filled with `choices`' target for its `type:sourceId` (up to 1000, each for every
  reference to that item; a choice naming no reference is ignored), else the `matchReferences` port's match (14.2).
  The answer `LanguageVersionResult`: source content and version, `langCode`, `name` (default the source's),
  `schemaRevision`, `schemaVersion`, `references`, `filled`, `matched` (`path`, `type`, `sourceId`, `targetId`,
  `label`, `targetLabel`, `chosen`, in document order: every pairing, for the reviewer), `missing` (`path`, `type`,
  `sourceId`, `label`, in document order), `missingByType` (every kind), `needsChoice` (`path`, `type`, `sourceId`,
  `label`, `candidates`, in document order), `ready` (nothing missing and nothing needing a choice), `dryRun`,
  `pendingDraft` (the target document's draft waiting for review for the revision: `id`, `createdBy`, `createdAt`,
  `source`; null when none, on every answer), `supersededDraftId` (the pending draft a stored draft replaced, else
  null) and `content`. With anything missing or needing a choice nothing is stored (200, `content` null). Otherwise the
  filled document is validated and resolved in the target language as a save is (422), a dry run stops there (200), and
  a pending draft is stored, `source: "generated"`, by the caller, for every credential (a session too): of the app's
  document with that name in the target language (`basedOnVersionId` its live version for the revision, or null; it
  supersedes that document's pending draft), else of the proposed document with that name there (the same id), else of
  a new proposed document (201, `content` the document showing the draft; `Location` the document, or for a proposed
  one its draft's address `…?draft=true&schemaRevision=<n>`). The draft follows the draft rules above. No migration:
  `app_content_drafts.source` is text.
- **References**: `{type, id}` values at reference nodes. Each is projected in the document's language through the
  `projectReferences` port, which `src/app.ts` composes by kind: phonics for graphemes, words and sounds, the library
  for syllables and sentences (section 14.2); a kind outside `REFERENCE_KINDS` is an error naming it, before either
  owner is asked (`apps.reference-port.service.feature`);
  missing gives `REFERENCE_NOT_FOUND`, another language `REFERENCE_WRONG_LANGUAGE` (both inside 422
  `CONTENT_INVALID`). Referenced rows are locked `FOR SHARE` in the write; a reference row with a SHA-256 fingerprint
  is stored per reference. The resolved snapshot replaces each reference with its projection, with `...Url` values
  made absolute (public URLs from section 13).
- **Prepare** copies a version for another schema revision and checks it without storing. **Resolve** re-validates the
  live version, re-resolves references and stores a new version.
- **Adoption** (`apps.startup.ts`): writes of the previous release (documents without a version, or edited since the
  last sync) are adopted as versions at start-up and before the next write. A document PATCH runs every check the
  adoption cannot change before it (the body rule, the language, the name in the resulting language, the target
  revision, `basedOnVersionId`, the data and its references), so a refused PATCH adopts nothing. A language change
  alone still adopts first, because it copies the live version the adoption may create; its own checks, and a change
  someone else makes in the same instant, come after the adoption (Git Issue #71).
- Deleting an app requires no documents (proposed documents do not count, and go with it); deleting a document removes
  its versions and reference rows. No soft delete.
- Ports: `languageExists`, `engineExists`, `projectReferences` (phonics), `matchReferences` (the library's
  `matchReferencesByKey`, Git Issue #55; without it nothing matches), `fetchSchema`, `proposals` (repository). Exposes
  `openPackage` (Git Issue #119, wired to the upload's `readSchema`),
  `references.usages`, `references.targetApps`, `references.appExists`, `references.count`, `service.engineSchema`,
  and `countReferencesIn(tx, ...)`, `countAppContentRows(tx, lang)` for other features' transactions.
- Ids: UUID v4. MCP: the editors' tools (`apps_list`, `apps_get_schema`, `app_contents_*`) and, for an admin's `edit`
  token, the admin tools for apps and schema versions (`apps_create` … `apps_save_schema_version`, section 28.5, Git
  Issue #113); none activates a version (Git Issue #83). The deprecated `schema` field and `/schema/reload` have no tool.

## 20. Requirements (R-26, R-27)

Folder `src/features/requirements`. Mount `/api/requirements` (signed-in). Every route exists twice: under base
`/:slug` (an engine's list) and `/:slug/cores/:core` (a book's list). `slug`, `core` 1 to 64 characters.

### 20.1 Routes

| Method | Path (after base) | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `` | any | 200 list in force | 404 unknown engine or book; 404 "No requirements for ..." |
| POST | `` `{note, rules, baseRevision?}` | admin | 201 `VersionView` (no `Location`) | 400; 404 unknown engine or book; 409 `REQUIREMENTS_REVISION_CONFLICT` `{latestRevision}`; 409 concurrent save |
| GET | `/versions` | any | 200 `{ versions }`, newest first | 404 unknown engine or book |
| GET | `/versions/:revision` | any | 200 | 404 unknown engine or book; 404 "No version N for ..." |
| POST | `/versions/:revision/activate` | admin | 200 | 404 unknown engine or book; 404 "No version N for ..." |
| GET | `/log` | any | 200 `{ entries }` | 404 unknown engine or book |
| GET | `/check?language=` | any | 200 `CheckResult` | 400; 404 unknown engine, book or language |
| POST | `/dry-run` `{language, rules}` | admin | 200 `CheckResult` (stores nothing) | 400; 404 unknown engine, book or language |
| POST | `/import` `{formatVersion: 1, note, rules}` | admin | 201 new version or 200 equal to an existing one, body `{...VersionView, created}` | 400; 404 unknown engine or book |

### 20.2 Rules

- Every route checks the game and book first: an unknown engine is 404 `Unknown engine "<slug>"`, then an unknown
  book 404 `Unknown book "<book>" for engine "<slug>"`. Only a known engine or book gets the route's own 404s
  ("No requirements for ...", "No version N for ...") and, for `/check` and `/dry-run`, 404
  `Unknown language "<code>"`. `ftm`'s built-in draft is no exception: without an `ftm` engine, reading it is 404.
- Versions are numbered per scope and never updated; `source` is `admin`, `import` or `package`. The active version is
  the latest activation row. Revision 1 activates itself when saved by an admin or imported by hand; package versions
  never activate themselves. Activating the active version logs nothing.
- In force: an engine's active version, else its built-in draft (`requirements.sets.ts`; only `ftm` has one); a book's
  active version only.
- Rule (`requirements.validation.ts`): `key` `^[a-z0-9][a-z0-9-]*$` max 64, unique in the list; `label` 1 to 200;
  `assetType` (library type); `filter { tag? (words only, 1-40), usedBy? any|none|<app id> }`; `minCount` 0 to 100000;
  `allMustPass?`; up to 20 validations, each type once: `audioRequired`, `maxTextLength {max 1-1000}`,
  `maxStones {max 1-100}` (words only), each with severity `blocking` or `warning`. At most 100 rules. An engine list
  needs at least one rule.
- Import: if the rules equal any existing version's rules, that version is returned (`created: false`).
- Package files (from uploads, section 16.2): `asset-requirements.json`, at most 64 kB packed and 1 MB unpacked.
- Check (R-27): merge the engine's and the book's lists (a book rule with the same key replaces the engine rule in
  place; others are appended). Items are read from the library (200 per page) by type, tag and `usedBy`. Per rule:
  `matching` = items found; an item passes unless it fails a blocking validation; `needed` = `minCount`, or
  `max(minCount, matching)` with `allMustPass`; `short` = `max(0, needed - passing)`; status `blocking` if short,
  else `warnings` if any item failed any validation, else `complete`. Failures list each item with its failed checks
  and measured value (grapheme count, stone count, or null). Overall status is the worst rule's; no list at all is
  `no-requirements`.
- Ports: `library.list`, `wordSegments(lang)`, `languageExists`, `engineExists`, `coreExists`, `appExists`,
  `repository`. Exposes `openPackage`, `checkAssets` (keeps matched item ids), `get`, `check`, and for the MCP admin
  tools `save`, `activate`, `dryRun`, `importFile`.
- MCP admin tools (Git Issue #113, an admin's `edit` token): `requirements_save`, `requirements_activate`,
  `requirements_dry_run`, `requirements_import`, as the admin routes of 20.1 (section 28.5).
- MCP read tools: section 28.5. `requirements_list_missing` (spec 086, issue #86) answers `check` focused on
  the gaps: the rules that are not `complete`, each with at most `maxItemsPerRule` (1 to 200, default 50) failing
  items, `failingTotal` and `failingTruncated`; per asset type `short` (summed over its rules), `missingAudio` and
  `failingItems` (distinct item keys); and the language's app entry for the game (`appKey`, `appId`, `state`,
  `visible`, `problems`) through an `appOf(language, appKey)` port that `src/app.ts` wires to the spec 029 builder, or
  null when the language has no app with exactly that key (`<engine>` or `<engine>:<book>`): an engine-level call on
  a book engine (`crwp`) is null even when the language has its book apps, so callers pass `coreSlug` for a book
  engine. Each rule keeps `allMustPass`; `missingAudio` counts items not fully recorded. No rule checks images.

## 21. Language apps (R-29, R-30)

Folder `src/features/language-apps`. Mount `/api/languages` (signed-in, third router).

### 21.1 Routes

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/:code/apps` | any | 200 `LanguageAppList` | 404 |
| PUT | `/:code/apps/order` `{appKeys (<=500)}` | editor | 200 list | 400 "must name each of the language's apps that are not removed exactly once"; 404 |
| PUT | `/:code/apps/:appKey/state` `{state: on\|off\|removed}` | editor | 200 list | 404 language or app |
| PUT | `/:code/apps/:appKey/title` `{title (<=200) \| null}` | editor | 200 list | 404 |
| DELETE | `/:code/apps/:appKey/override` | editor | 204 | 404 |

Since Git Issue #121 the list is the language manifest (section 39) and every write above changes it; since Git Issue
#124 nothing else (21.2). The routes and the `language_apps_*` tools stay editable views of the language manifest (the
Manifests page, section 39, edits the same list and moves pins).

`appKey` is `<engine>` or `<engine>:<book>` (max 200).

### 21.2 Rules

- The list (`language-apps.builder.ts`, `assemble.ts`) is built from the language manifest when the builder has its
  `manifests(langCodes)` port (wired in `buildCms`: game-manifests `publishedManifests`, two reads for all languages):
  `assemblePublishedApps` gives the manifest's games in position order with the versions they pin (state `on`/`off`
  from `enabled`, its title, `order` = position), each pack with `newest { id, version }` (the newest version of that
  part, `pickLiveVersion`), then every app of the automatic list that the manifest does not list, as `removed`,
  not visible, described with no override row (their default title, `order` null; by title then key; Git Issue
  #124). The list carries `manifest { id, version, state }` (null when the language has none). The builder always has
  the port (Git Issue #124).
- The automatic list (`assembleLanguageApps`; used by the start-up change-over, 39.4, and for the games not in the
  manifest): one app per (engine, book) group of language packs. The live version
  of each pack (language, engine, book) is the highest version whatever its channel, ties by id (`pickLiveVersion`).
  An override with no language pack shows no app.
- App fields: `appKey`, `appId` (`<engine>[:<book>]::<lang>`), `engine`, `book`, `packs` (only existing slots, with
  `size` = `packBytes`), `icon` (from the language pack: bytes and SHA-256, or null), engine settings (`orientation`,
  `userType` or null, `cacheable`, `urlTemplate`, `url` with `{lang}` and `{book}` filled), `defaultTitle` (engine or
  book title, else slug), `title` (override or default), `isDefaultTitle`, `order`, `state` (default `on`),
  `problems`, `visible` (state `on` and no problems). The list has `visibleCount`.
- Problems, in order: `missing-runtime` (`engine-record` or `engine-pack`); `invalid-engine-settings` (`userType` not
  child, parent or both; `url` with `{book}` unfilled, an unknown placeholder, or not absolute http(s));
  `missing-book-pack`; `missing-icon`; `pack-not-ready` (a chosen pack with no `packBytes`). A manifest's games
  (section 39) are built by `assembleManifestApps` from the versions they pin, with the same problems and one more,
  `pinned-version-missing` (`kind`, `itemId`: the pinned version no longer exists), in each part's place of the order.
- Sort (automatic list): apps with a saved order first (ascending), then title (shared collation), then key. Removed
  apps stay listed, not visible.
- Writes (Git Issue #121, `LanguageManifestPort { change }`, game-manifests `changeLanguageEntries`, no version
  check; a missing language manifest is made first). Every write first needs the language (404) and, except reorder,
  the app in the list (404 `Language <code> has no app <key>`). Since Git Issue #124 they write the language manifest
  and nothing else (the old override rows are not touched). Reorder must name every app that is not removed exactly
  once (400, nothing changes). `on`/`off` sets the game's
  `enabled`; an app turned on (or off, or reset) that the manifest does not list is added at the end, pinned to the newest
  ready version of each part (else the newest, which then shows its problem), with its default title (Git Issue #124); a
  part with no version at all (a Layout B game's core, when its language pack came first) is left unpinned, no later
  upload fills that pin, and the game stays out of Publish (its problem shows) until an editor pins the core;
  `removed` takes the game out, its title with it; a title on an app that is not a game of the manifest (shown as
  removed) is 404; reorder sets the positions (a game the order does not name keeps its place after them); reset
  switches the game on with its default title and keeps its place. Each write is one locked change of the manifest.
- Ports: builder (`contentItems.findAll`, `engines.findAll`, `engines.findCores`, `overrides.findByLanguages`,
  `manifests`); the service (`builder.build`, `languageExists`, `manifest`). The builder's `buildAll` is used by publish and
  `build` by language assets and the activity library.

## 22. Language assets (R-28)

Folder `src/features/language-assets`. Mount `/api/languages` (signed-in, second router).

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/:code/assets` | any | 200 `LanguageAssets` | 404 'Unknown language "x"' |

- Builds the language's app list (since Git Issue #121 from its language manifest, 21.2) and checks each **visible** app against its requirements (engine plus book scope),
  reading the library once. A check that throws an app error becomes status `check-failed`; other errors propagate.
- The asset set is the union of the keys matched by any successful check (visible apps only) and every grapheme,
  syllable, word and sentence that a live gameplay document of the language points at, whichever app the document
  belongs to; a reference to one sound of a letter counts as the letter. Gameplay documents can point only at
  graphemes, words, sounds, syllables and sentences (`REFERENCE_KINDS` in `src/features/apps/apps.definition.ts`;
  syllables and sentences since Git Issue #114), so phonemes join the set only through a requirements rule. Each key once, sorted by key in code-unit order, with `type` and `size` (bytes of
  its files, or null when unknown). `estimate { bytes, unknownSizes, note }` sums known sizes. For Publish only (no route
  answers it), the set also says which keys each app uses, `uses [{ appId, keys }]`, without the apps whose check failed
  (Git Issue #58).
- Per-app results: `{ appId, engine, book, title, status (complete|warnings|blocking|no-requirements|check-failed),
  message, rules }`.
- `published` is true when the language is `active` and has a visible app.
- Informs only: Publish lists the set in the language file but never refuses because of a check.
- Ports: `language(code)`, `apps.build`, `checkApp` (requirements `checkAssets`), `library.open`. No MCP tools.
- For other features the module also exports `checkOne(app, code)` (one app, whatever its state; the activity
  library) and `checkMany(apps, code)` (several apps, whatever their state, in the given order; the manifests of
  section 39 and the recording worklist of section 42, which passes the library it has already opened). Each opens the
  language's library once (`checkMany` not at all for no apps, or when given one); an app error is
  `check-failed`, any other error is thrown. `checkMany`'s rules also carry `allMustPass`, `filter` and `validations` (Git Issue
  #41), which no route answers.

## 23. v2 format (R-31)

Folder `src/features/v2-format`. JSON Schemas in `src/features/v2-format/schema/` are the contract; examples in
`examples/`. This is the format the Curious Reader app reads (section 32).

### 23.1 `static/v2/index.json`

```json
{
  "schemaVersion": 2,
  "revision": 12,
  "publishedAt": "2026-12-07T10:00:00.000Z",
  "languages": [
    { "code": "en", "name": "English", "nativeName": "English", "englishName": "English",
      "script": "Latin", "direction": "ltr", "appCount": 3 }
  ]
}
```

- `schemaVersion` is the constant 2. `revision` >= 1. `publishedAt` ISO UTC ending in `Z` (real calendar day).
- Language: `code` slug `^[a-z0-9][a-z0-9-]*$`; `name` (= display name), `nativeName`, `englishName`
  (= `languageInEnglishName`), `script` non-empty; `direction` `ltr|rtl`; `appCount` >= 1.
- Order: by `englishName` with `Intl.Collator('en', {sensitivity: 'base'})` (ignores case, accents, width), ties by
  code in code-unit order, no duplicate codes (`v2-format.order.ts`).

### 23.2 `static/v2/languages/<code>.json`

```json
{
  "schemaVersion": 2,
  "revision": 12,
  "langCode": "en",
  "apps": [
    { "id": "crwp:the-cat::en", "engine": "crwp", "book": "the-cat", "title": "The Cat",
      "url": "https://example.org/crwp/?lang=en&book=the-cat", "orientation": "portrait",
      "userType": "child", "cacheable": true,
      "icon": { "path": "static/icons/<langPackId>.png", "size": 1234, "sha256": "<64 hex>" },
      "packs": [ { "kind": "engine", "id": "<itemId>", "size": 100 },
                 { "kind": "core", "id": "<itemId>", "size": 100 },
                 { "kind": "lang", "id": "<itemId>", "size": 100 } ] }
  ],
  "assets": [ { "key": "en.grapheme.a", "type": "grapheme", "size": 2048 } ]
}
```

- App `id` = `<engine>[:<book>]::<langCode>`, unique, equal to `appId(engine, book, langCode)`. `book` slug or null.
  `title` non-empty. `url` matches `^https?://[^\s{}]+$`. `orientation` `portrait|landscape|auto`. `userType`
  `child|parent|both`. `icon.path` `static/icons/<itemId>.png`, `size` >= 1, `sha256` 64 lowercase hex.
- `packs`: exactly one `engine`, exactly one `lang`, one `core` when `book` is set and none otherwise. Pack `id` is an
  item id (`^[A-Za-z0-9][A-Za-z0-9_-]*$`), `size` >= 0.
- `apps` order is the display order.
- `assets` (optional): `key`, `type` (`grapheme|phoneme|syllable|word|sentence`), `size` (>= 0 or null); sorted by key
  in code-unit order, no duplicates. Informational; no download paths.

### 23.3 Pack manifest `static/packs/<id>/manifest.json`

`{ itemId, version (>=1), patchVersion: "2", indexRel (path or ""), files: [{ path, size, md5 (32 hex), sha256
(64 hex) }], totalBytes }`. Files live at `static/packs/<id>/files/<path>`. Written by uploads, never by publish.

### 23.4 Versioning and validation

- Adding an optional field keeps version 2; removing, renaming or changing a field's meaning needs version 3. Readers
  must ignore unknown fields; the writer schemas are strict (`additionalProperties: false`).
- `createV2Validator` compiles the three schemas with Ajv 2020 (strict, all errors) and adds writer checks: real day,
  language order, unique codes, app ids, unique app ids, asset order, unique asset keys. It does not cross-check
  `appCount` or `revision` between files.
- Paths (`v2-format.paths.ts`): `indexPath()`, `languagePath(code)`, `packManifestPath(id)`, `iconPath(id)`,
  `packFilePath`; `assertContentKey` guards every content store key.

## 24. v2 publish generator (R-31, R-32)

Folder `src/features/v2-publish` (no routes). `generateV2Files(snapshot: V2Snapshot, validator: V2Validator = createV2Validator())` (`v2-publish.generate.ts`). The revision number and `publishedAt` come from the snapshot:

- Checks the snapshot (codes are slugs, unique, each app list matches its language).
- Includes a language when `isPublishableLanguage`: status `active`, at least one visible app and, when the list
  carries its language manifest, that manifest not in `development` (Git Issue #122: `qa` and `production` are
  published; a list without `manifest`, from the builder without its manifests port, keeps the old rule). Includes only
  visible apps, in builder order. Since Git Issue #121 the snapshot's lists are the language manifests' (21.2), so each
  language file ships the versions its language manifest pins; other manifests are not published. The output for a
  manifest made from an app list equals the output of that app list (scenarios over the fixtures and 300 seeded random
  sets in `game-manifests.adopt.service.feature`).
- A visible app missing engine settings, URL, user type, icon or a pack size raises `V2GenerateError`.
- Output order: language files in index order, then `index.json`. Every file is validated; the first failure raises
  `V2GenerateError`, which revisions turn into 422 `V2_INVALID_FILE`.
- It returns only the files (`V2Files`). The revisions service works out `summary` = `{ languageCount, appCount }` with `summaryOf(index)`.

## 25. Revisions: publish, preview, rollback (R-28, R-32, R-33, R-34)

Folder `src/features/revisions`. Mount `/api/revisions` (signed-in).

### 25.1 Routes

| Method | Path | Roles | Session-only | Success | Errors |
|---|---|---|---|---|---|
| POST | `/` (body absent or `{}`) | editor | yes | 201, `Location: /api/revisions/<n>`, `Revision` | 415; 409 `PUBLISH_RUNNING`; 422 `V2_INVALID_FILE`, `NOTHING_TO_PUBLISH`, `MISSING_FILES`; 503 `STORAGE_UNAVAILABLE`, `PUBLISH_INTERRUPTED`, `PUBLISH_WRITE_FAILED`, `PUBLISH_NOT_RECORDED`; 409 `PUBLISH_TAKEN_OVER`; 400 body not empty; 500 |
| POST | `/:number/rollback` | editor | yes | 201, `Location` of the new revision | 400 bad number or body not empty; 404; 409 `ROLLBACK_TARGET_NOT_PUBLISHED` `{number, state}`; 409 `ROLLBACK_TARGET_LIVE` `{number}` (live, with nothing attempted after it, 25.4); then the publish errors except `NOTHING_TO_PUBLISH` |
| GET | `/?limit=1-200&offset=` | any | no | 200 `{ items, total, limit, offset }`, newest first | 400 |
| GET | `/live` | any | no | 200 `{ live: Revision \| null, running: {number, startedBy, startedAt, releasesAt} \| null }` | none |
| GET | `/preview` | any | no | 200 `RevisionPreview` (writes nothing) | 422 `V2_INVALID_FILE` |
| GET | `/:number?include=json` | any; `include=json` admin | no | 200 `RevisionDetail` (files in write order) | 400 bad number or `include` value; 403 non-admin with `include=json`; 404 |

`:number` matches `^[1-9]\d{0,8}$`. A body that is present and not JSON is 415. List items return `error` as
`{code, message}` only.

### 25.2 Publish flow (`revisions.service.ts`)

1. **Lock**: in one transaction, running rows older than 10 minutes become `failed` with `PUBLISH_TIMED_OUT`; if a
   running row remains, refuse with 409 `PUBLISH_RUNNING` `{number, startedBy, startedAt, releasesAt}`; else insert
   `max(number) + 1` as `running`. The partial unique index enforces one running row; a unique violation is retried up
   to 3 times.
2. **Snapshot** (`revisions.snapshot.ts`): all languages, every language's app list (`buildAll`), and for each
   publishable language its asset set (a failure is logged and the file goes out without `assets`). Not one
   transaction.
3. **Generate** (section 24) with the new number and `publishedAt` = now. No languages: 422 `NOTHING_TO_PUBLISH`.
4. **Check files exist**: for every app in every language file, each pack's `static/packs/<id>/manifest.json` and the
   icon, in batches of 8. A storage error is 503 `STORAGE_UNAVAILABLE` (nothing written); missing files are 422
   `MISSING_FILES` with entries `{path, kind (lang-pack|engine-pack|core-pack|icon), langCode, appId, engine,
   packId}`. `assets` are not checked.
5. **Write**: first, a publish works out what each language was made from (Git Issue #58): `recordProvenance(langCode, keys,
   by)` (14.2) over the assets its games use. A language or a game it cannot be worked out for adds the warning
   `PROVENANCE_NOT_RECORDED` `{ langCode, message }` and the publish goes on. No snapshot is stored yet (step 7). Then: fence (shutdown aborted: 503 `PUBLISH_INTERRUPTED`; revision no longer held: 409 `PUBLISH_TAKEN_OVER`),
   write every language file, fence again, write `index.json` last. Each file is `application/json` with
   `Cache-Control: public, max-age=60`. A failed write is 503 `PUBLISH_WRITE_FAILED`; language files already written
   stay.
6. **Purge**: `purger.purge([index, ...language paths])`. `src/server.ts` builds the purger with `createCdnPurger`
   (Git Issue #49): the no-op unless `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_CACHE_PURGE_TOKEN` and
   `CONTENT_PUBLIC_BASE_URL` are all set; then `POST https://api.cloudflare.com/client/v4/zones/{zone_id}/purge_cache`
   with `Authorization: Bearer` and `{"files": [base + path, ...]}`, at most 100 URLs per request, one after the
   other, 10 s each, no redirect, no retry; the first request that is not a 2xx with `success: true` ends it. A purge
   error does not fail the publish or rollback: it adds the `CDN_PURGE_FAILED` warning with the fixed message "The CDN
   cache could not be cleared. Apps may see the previous files until the cached copies expire." and logs
   `the CDN cache could not be cleared` with the revision and the reason (request number, status, Cloudflare error
   codes; never the token or Cloudflare's messages).
7. **Record**: set `published`, `finishedAt`, `files` (`[{path, json}]` in write order), `summary`, `warnings`,
   `manifests` (`[{ langCode, manifestId, version }]`, the manifest each written language file came from, in file
   order; null when the lists were not built from manifests; a rollback copies its target's), `provenance` (step 5; a
   rollback copies its target's, null included),
   conditioned on still `running` (else 409 `PUBLISH_TAKEN_OVER`). The library snapshots are stored in the same transaction
   (`unitOfWork`), so a publish that fails at any step, is taken over or cannot be recorded leaves none (Git Issue #58). A
   snapshot that cannot be stored undoes itself alone: its language is left out of `provenance` with the warning of step 5.
   Once recorded, a publish (never a rollback) with
   manifests calls `onPublished({ manifests, by, at })` (Git Issue #122: `markPublished`, 39.6, moves those
   still in QA at the version written to Production); its failure is logged as `the published manifests could not be moved to production` and the publish
   still answers 201. Any error during the attempt records `failed` with
   `{code, message, details}`; unexpected errors are stored as `INTERNAL_ERROR` and answer 500. If this record itself
   fails (every file is written and live), the revision is recorded `failed` once with `PUBLISH_NOT_RECORDED`, its
   files and summary, and the answer is 503 `PUBLISH_NOT_RECORDED` `{revision, written, indexWritten: true,
   liveChanged: true}`. Its message says to publish again; for a rollback to revision N it says to roll back to N
   again instead (that rollback is accepted, 25.4; publishing would put the CMS content back over the rolled-back
   files). If that record fails too, the answer is the same and the row times out by step
   1's rule; if the row turns out `published` after all, the answer is 201 with it; if a take-over failed it meanwhile,
   409 `PUBLISH_TAKEN_OVER` with `indexWritten: true` (Git Issue #71).
8. **Audit** (Git Issue #63, section 40): once the outcome is known (after step 7, or when the attempt is refused or
   fails at any step, the lock's 409 `PUBLISH_RUNNING` included), one entry through the `audit` port: `publish` (or
   `rollback`), `succeeded` or `failed` with the answered error's `{code, message}` (`INTERNAL_ERROR` and "The publish
   failed unexpectedly" for an unexpected error), the person's user id and email, the time (`now`), the revision
   number (null when none was started), `rollbackOf`, the language codes of the files produced (file order) and their
   `manifests`. The port never throws, so it changes no answer. A bearer token that tries `POST /api/revisions` or
   `POST /api/revisions/:number/rollback` (session-only) is refused 403 by the session guard, but first the router
   calls `tokenRefused(kind, user, rollbackOf)`, which records one entry with outcome `refused`, reason
   `TOKEN_NOT_ALLOWED` ("This action requires a signed-in session"), the token owner's user id and email, no revision
   and no languages; the token itself is never stored (decided 2026-12-19). A refusal for a missing role or a bad
   body is not recorded. `publish(by)` and `rollback(number, by)` take the
   signed-in person `{ id, email }`; `startedBy` stays the email.

The live revision is the published revision with the highest number. Each revision records the content target name
(`bucket`: the GCS content bucket, `local` or `memory`).

### 25.3 Preview (R-33)

Loads the snapshot, generates with revision live + 1 and compares with the live revision's files
(`revisions.diff.ts`). Response: `{ comparedTo: {number, rollbackOf} | null, summary, anythingToPublish, changes,
problems }`.

- `changes`: per language (by code) `added`, `dropped` (with `reason`: `deleted`, `not-active`, `no-visible-apps`,
  `manifest-in-development` for an active language whose language manifest is in Development, Git Issue #122) or
  `changed` (fields `name`, `nativeName`, `englishName`, `script`, `direction`, `assets`), each with app changes
  `{appId, title, change, titleChange, packs[{kind, from:{id,version}|null, to}], fields}` and an `order` change when
  the shared apps' order differs. `revision` and `publishedAt` never count.
- `problems`: `{langCode, appId, problem}` for each problem of each app with state `on` in an `active` language.
- `anythingToPublish` = at least one language and at least one change.
- `rollbackWarning` (Git Issue #121), only when the live revision is a rollback and some app present on both sides has
  pinned packs that differ from the live files: `{ code: 'REPUBLISHES_CURRENT_PINS', liveRevision, rollbackOf, message,
  apps [{ langCode, appId, title, packs [{ kind, live, pinned }] }], appsTotal }`, by language code then file order,
  at most `ROLLBACK_WARNING_MAX_APPS` (200). It informs; Publish never refuses because of it.

### 25.4 Rollback (R-34)

- The target must exist and be `published` with files. A rollback of a rollback is allowed.
- The live revision is refused (409 `ROLLBACK_TARGET_LIVE`) only when no revision has a higher number: the service reads
  the newest one with `findPage({ limit: 1, offset: 0 })`. When a later attempt exists, in any state, the rollback is
  accepted and writes the live revision's stored files again as a new revision: files are written before the record, so
  that attempt may have left other files live (Git Issue #182; decided by george, 29 Dec 2026). An attempt that wrote
  nothing allows it too. While the later attempt is `running` the lock still answers 409 `PUBLISH_RUNNING`; past the
  10-minute limit the rollback takes over from it (25.2 step 1).
- A rollback writes the target's files and removes none. A language file only the failed attempt wrote stays in the
  bucket; the restored index does not list it.
- The stored set must be exactly one `index.json` plus `static/v2/languages/<code>.json` files whose `langCode`
  matches the path. Files are restamped (`revision` = new number; `publishedAt` on the index = start time),
  re-validated, existence-checked and written like a publish (language files, then index). The new row has
  `rollbackOf` = target.
- Warning `RESTORED_INACTIVE_LANGUAGE` for each restored language that is no longer `active` or no longer exists.

### 25.5 Ports and exports

`repository`, `contentObjects` (`exists`, `putBytes`), `bucket`, `purger`, `loadSnapshot`, `now`, `shutdownSignal`,
`logger`, `validator`, `languages.findAll`, `packVersion(id)`, `audit` (the audit log's `record` port, required;
section 40), `onPublished` (optional, Git Issue #122), `recordProvenance` (optional, Git Issue #58), `unitOfWork` (step 7 of 25.2). Exports `createShippedVersionReader` (which Publish sent a version and what it was made from, 16.3), `createRevisionPackReferences` (live set and
the 10 highest revisions plus live, used by content-item deletes) and `createV2SnapshotLoader`. `buildCms` builds one
deps object (with one shared `createV2Validator()`) for the routes and the MCP tool.

- MCP tool `revisions_get_status` (read, spec 085, issue #85; section 28.5; `pending.rollbackWarning` follows
  `language` and `maxItems`, with `appsTotal`/`appsTruncated`, and is left out when nothing is left): `revisionsTools({ service, personOf,
  languageExists })` with a service built from the routes' deps. It answers `{ live, running, languages, pending,
  pendingError }`: `live` and `running` as `GET /live` with the person as `{ userId, role, active }` (`personOf` reads
  `users.findByEmail`, removed users included; null for an unknown email), never the email; `languages` = each language
  file of the live revision (`{ revision, appIds }`) and each language the preview adds, by code, with `pendingChange`;
  `pending` = `GET /preview`'s body. A preview `AppError` (422 `V2_INVALID_FILE`) gives `pending: null` and
  `pendingError {code, message}`. `live` is the last successful Publish or rollback; a later failed attempt may have
  left newer language files in the bucket. `pendingChange` is null for no change or when `pendingError` is set.
  Optional `language` narrows `languages`, `changes` and `problems` (`summary`, `anythingToPublish` and `comparedTo`
  stay global); a known language that is neither live nor pending is one entry `{langCode, live: null,
  pendingChange: null}`; a code that is neither in the languages table, nor live, nor in the pending changes is
  `NOT_FOUND` (a deleted language that is still live is answered). Every list (`live.warnings`, `languages`, each `live.appIds`,
  `pending.changes`, each change's `apps` and `order`, `pending.problems`) is capped at `maxItems` (1 to 200, default
  50) with `…Total` and `…Truncated` (Git Issue #85 review). No write tool: Publish and rollback stay session-only.

## 26. Publishing: delivery status (old model) (R-37)

Folder `src/features/publishing`. Mount `/api/publishing` (signed-in). It records state only; it writes no files and
touches no bucket.

| Method | Path | Roles | Session-only | Success |
|---|---|---|---|---|
| GET | `/` | any | no | 200 `DeliveryStatus` |
| GET | `/changes` | any | no | 200 `ChangeReport` (uploads, promotions, demotions, manifest updates, new languages since the last publish; `{since: null, changes: null}` before any) |
| POST | `/rebuild-requests` `{mode: full\|targeted, fresh}` | editor | yes | 202, `Location: /api/publishing`, `RebuildState` |
| POST | `/publish-requests` | editor | yes | 202, `Location: /api/publishing`, `PublishState` |

- `DeliveryStatus` = `{ cms, public (each {backend, artifacts}), baseUrl, publicBaseUrl, cdnEnabled, lastPublishAt,
  daysSincePublish, rebuild, publish }`.
- A rebuild request increments the request id and completes at once (`current`) with made-up result numbers. A
  publish request copies the CMS artifact count to PUBLIC and marks `succeeded`. `pending` is derived when the
  completed rebuild is newer than the published one. Nothing ever sets `running`.
- `scheduleRebuild(reason)` (the `onChange` port of other features) records a targeted rebuild by `system`.
- Base URLs come from the seeded row (`*.mock.invalid`), not from the environment.

## 27. Manifests (old model) (R-36)

Folder `src/features/manifests`. Mount `/api/manifests` (signed-in). No route is session-only.

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/` | any | 200 summaries | none |
| POST | `/validation` `{entries (<=500)}` | any | 200 `{resolved, brokenCount, devCount}` | 400 bad body or more than 500 entries |
| GET | `/:id` (UUID) | any | 200 `Manifest` | 400 id is not a UUID; 404 |
| POST | `/` | editor | 201, `Location` | 400 (language manifest without `langCode`; entry language mismatch); 409 retired language, duplicate language manifest, second `all-development` |
| PATCH | `/:id` | editor | 200 | 404; 409 protected; 400; 409 |
| DELETE | `/:id` | editor | 204 | 404; 409 protected |

- Entry: `{engineSlug, bookSlug ('' for two-tier), langCode, channel (production|development), pinnedVersion, title,
  userType, cacheable}`. Resolution reports unknown engine or language, missing runtime, book or language pack on the
  channel, and pinned versions that are gone or not production on the production channel.
- The protected manifest (type `other`, name `all-development`) cannot be edited or deleted. It is reconciled at
  start-up and on promote, demote, notes and superseded clean-up to list every tile with something in development.
- Deleting a manifest reassigns users' `autoAddManifest` to the protected one, then calls `onChange`.
- `publicUrl` = `<publicBaseUrl>/static/manifests/<id>.json`; nothing writes that file.

## 28. MCP server (R-15, R-38)

Folder `src/features/mcp` plus each feature's `mcp/` folder. Tool reference for clients: `docs/mcp-tools.md`.

### 28.1 Endpoint

- `POST /api/mcp`, access `token`. MCP Streamable HTTP, **stateless**: each POST builds a new SDK `Server` and
  transport with JSON responses (no SSE, no session ids). Server info `{ name: 'cl-cms', version: '1.0.0' }`,
  `tools.listChanged: false`.
- A batch (array body) is 400 (JSON-RPC -32600). Other methods are 405 with `Allow: POST` (-32000).
- Refused credentials: 401 in the REST envelope with `WWW-Authenticate: Bearer realm="cl-cms-mcp",
  resource_metadata="<base>/.well-known/oauth-protected-resource/api/mcp"`, counted per IP.
- `MCP_ENABLED=false` keeps the mount and answers 404, naming the path as an unknown path does (no added trailing slash, Git Issue #200).

### 28.2 Caller context and permissions

- Context: `{ user, role (capped), ownerRole (the owner's own role), tokenId, permission, publicBase, ownerKey (owner
  email, lowercased), touched }`.
- Each tool declares `requires`: `read`, `upload`, `edit` or `admin`. `mayCall`: `read` and `upload` for every token;
  `edit` only for an `edit` token whose capped role is an editor role; `admin` (Git Issue #113) only for an `edit`
  token whose owner's role is `admin`. So an upload token, or an edit token owned by a contributor, sees 33 tools (31
  read, 2 upload); a user's edit token sees 63; an admin's edit token sees all 73.
- `tools/list` hides tools the token may not call. Calling a hidden tool is `FORBIDDEN`; an unknown name is
  `NOT_FOUND` only for a token that may call every tool (an admin's edit token), else `FORBIDDEN`, so nobody else can
  tell a hidden tool from a missing one.

### 28.3 Call path

Refuse U+0000 anywhere in the input (`VALIDATION`, "The input contains the NUL character (U+0000), which text cannot
hold", details as in section 7.2; the handler does not run; Git Issue #149), parse input with the tool's Zod schema
(`VALIDATION` with `[{path, message}]`), run the handler, parse the output
(undeclared fields stripped; mismatch is `INTERNAL`). Every non-read call logs `mcp tool write` with tool, token id,
touched ids and outcome. A non-read call that succeeded is then reported to `McpRegistryDeps.onWrite` (`{ tool, user,
tokenId, ids }`, the ids it touched), awaited before the tool answers; `buildCms` gives the audit log's `toolChangeRecorder`
(section 40.3, Git Issue #118). Registration (`mcp.registry.ts`) refuses duplicate names, names not matching
`^[a-z][a-z0-9_]{0,63}$`, wrong `readOnlyHint`, `<domain>_delete...` without `destructiveHint`, and schemas that do
not convert to a top-level JSON object.

### 28.4 Errors (`mcp.errors.ts`)

| From | Tool error code |
|---|---|
| `VALIDATION_ERROR`, `BAD_REQUEST`, `UNSUPPORTED_MEDIA_TYPE`, `PAYLOAD_TOO_LARGE` | `VALIDATION` |
| `NOT_FOUND` | `NOT_FOUND` |
| `CONFLICT` and any other 409 | `CONFLICT` |
| `REFERENCED` | `REFERENCED` |
| `FORBIDDEN`, `UNAUTHENTICATED` | `FORBIDDEN` |
| anything else | `INTERNAL` ("The tool failed unexpectedly.") |

An error result is `{ isError: true, content: [{ type: 'text', text: JSON.stringify({ code, message, details? }) }] }`
with HTTP 200; each message ends with a next-step hint. The admin tools fit a `NOT_FOUND`'s hint to what was not found
(Git Issue #113): an unknown app names `apps_list`, an unknown revision of an app points to `apps_list`'s
`latestSchemaRevision`; an unknown engine or book names `engines_list` and `engines_list_cores`, an unknown language
`languages_list`, and an unknown requirements version gets no hint, as no tool lists a list's versions. Success returns `structuredContent` plus the same JSON as text.

### 28.5 Tools (76; 73 while `REVIEWERS_ENABLED` is off)

Registered in this order: library, apps (then its admin tools), languages, engines, requirements (then its admin
tools), language-apps, game-manifests, recording-worklist, review-assignments, content-items, developer-spec, revisions. The review-assignments tools are registered only while `REVIEWERS_ENABLED` is on (section 44).
`languages_change_status` is built by `src/shared/state-machine/state-machine.tools.ts`.

| Tool | Feature | Requires | What it does |
|---|---|---|---|
| `library_get_summary` | library | read | Counts per asset type in a language, with missing audio |
| `library_list_assets` | library | read | Filtered, sorted, limited list of one type; audio URLs absolute |
| `library_get_asset` | library | read | One asset by id or key, with type detail and its pending `mediaDrafts` |
| `library_get_asset_usages` | library | read | Live gameplay documents that reference an asset |
| `library_list_ui_text_to_translate` | library | read | What a language still needs of the UI text (missing and out-of-date strings by default), with the English and the rules for a translation |
| `library_list_snapshots` | library | read | A language's snapshots, newest first |
| `library_get_snapshot` | library | read | One snapshot by id, or the latest |
| `library_list_reviews` | library | read | The review states of an asset and its recordings, with the history (section 14.2) |
| `library_add_review` | library | edit | Adds `aiChecked`, a comment or both to an asset or a recording; any other state is FORBIDDEN |
| `library_create_snapshot` | library | edit | Takes a snapshot, or reports unchanged |
| `library_create_asset` | library | edit | Creates a phoneme, grapheme, word, syllable, sentence or UI text (a translation is a draft) |
| `library_update_asset` | library | edit | Changes an asset's fields (id and key fixed) |
| `library_delete_asset` | library | edit | Deletes an unreferenced asset with its picture (destructive); its recordings are kept (Git Issue #39) |
| `library_add_grapheme_sound` | library | edit | Adds a phoneme sound to a letter |
| `library_update_grapheme_sound` | library | edit | Changes a sound's phoneme or order |
| `library_remove_grapheme_sound` | library | edit | Removes a sound (destructive); its recordings are kept (Git Issue #39); FORBIDDEN on a sound whose recording the apps are served |
| `library_set_audio` | library | edit | Sets audio from base64 (word, syllable, sentence, UI text, or a letter's sound); except UI text, a media draft a person accepts (Git Issue #83); optional `note` (Git Issue #39), a VALIDATION error for a UI text, whose recording keeps none |
| `library_remove_audio` | library | edit | Removes audio (destructive, idempotent); FORBIDDEN on audio the apps are served |
| `library_set_image` | library | edit | Sets a letter picture from base64, as a media draft a person accepts (Git Issue #83) |
| `library_remove_image` | library | edit | Removes a letter picture (destructive); FORBIDDEN on a picture the apps are served |
| `library_upsert_assets` | library | edit | Bulk create or update, dry run then apply with a plan hash (section 14.2) |
| `apps_list` | apps | read | Lists schema apps |
| `apps_get_schema` | apps | read | An app's active schema |
| `app_contents_list` | apps | read | An app's gameplay documents and proposed documents, optional language |
| `app_contents_get` | apps | read | One document, whole or at a JSON pointer; an outline above `MCP_MAX_RESULT_BYTES`; `draft` reads the pending draft |
| `app_contents_create` | apps | edit | Creates a proposed document: a pending draft, no content until a person accepts it (section 19, Git Issue #120) |
| `app_contents_update` | apps | edit | Writes a pending draft from new data, or from one existing value at a JSON pointer changed in the pending draft (else in what `app_contents_get` shows); renames |
| `app_contents_delete` | apps | edit | Deletes a proposed document and its drafts (destructive); any other document is `FORBIDDEN` |
| `app_contents_prepare_version` | apps | edit | Prepares a version for another schema revision |
| `app_contents_resolve` | apps | edit | Re-resolves a document's references into a pending draft |
| `app_contents_copy_to_language` | apps | edit | Another language's version of a document, filled from its library: what is missing, or a pending draft (Git Issue #55) |
| `apps_create` | apps | admin | Registers a schema app (name, URL, engine link); its first schema version is saved by a person (Git Issue #83) |
| `apps_update` | apps | admin | Changes an app's name, URL or engine link (`null` unlinks) |
| `apps_delete` | apps | admin | Deletes an app without documents, its schema versions and its proposed documents (destructive) |
| `apps_check_schema` | apps | admin | Checks a definition against the latest version; stores nothing (idempotent) |
| `apps_import_schema` | apps | admin | Converts an uploaded or app-URL JSON Schema to a definition; stores nothing (idempotent) |
| `apps_save_schema_version` | apps | admin | Saves the next schema version, inactive, with `created`; an app's first version is refused (Git Issue #83) |
| `languages_list` | languages | read | Lists languages, optional status filter |
| `languages_get` | languages | read | One language |
| `languages_create` | languages | edit | Creates a draft language, optionally seeded |
| `languages_update` | languages | edit | Changes names, description, script, direction |
| `languages_change_status` | languages | edit | Moves along the status machine |
| `languages_seed_from_template` | languages | edit | Seeds a draft from English |
| `languages_delete` | languages | edit | Deletes a language with no content (destructive) |
| `engines_list` | engines | read | Lists engines |
| `engines_get` | engines | read | One engine |
| `engines_list_cores` | engines | read | An engine's books |
| `engines_update` | engines | edit | Sets orientation or cacheable |
| `engine_slugs_list` | engines | read | Reserved engine slugs |
| `engine_slugs_create` | engines | upload | Reserves an engine slug |
| `core_slugs_list` | engines | read | Reserved book slugs |
| `core_slugs_create` | engines | upload | Reserves a book slug |
| `content_items_list` | content-items | read | Lists versions (kind, engine, language filters) with `newest`, `inLiveRevision` and `pinnedBy` |
| `content_items_get` | content-items | read | One version, with `pinnedBy` |
| `content_items_get_provenance` | content-items | read | Where a version came from and what its Publish was made from (16.3), its lists capped at `maxItems` (1 to 200, default 50) with totals; people as ids and roles |
| `content_items_update_notes` | content-items | edit | Replaces a version's notes |
| `requirements_get` | requirements | read | The list in force for an engine or book |
| `requirements_check` | requirements | read | Checks a language against it |
| `requirements_list_missing` | requirements | read | What a game still needs in a language: the gaps per asset type and per rule (capped), and the language's app entry for the game |
| `requirements_save` | requirements | admin | Saves an engine's or a book's list as the next version |
| `requirements_activate` | requirements | admin | Puts a version in force (idempotent; not served to the apps, section 6.3.1) |
| `requirements_dry_run` | requirements | admin | Checks a language against unsaved rules; stores nothing (idempotent) |
| `requirements_import` | requirements | admin | Imports an `asset-requirements.json` file, with `created` |
| `developer_spec_get` | developer-spec | read | A spec document's Markdown, version, URL and the document list |
| `language_apps_list` | language-apps | read | A language's app list: its language manifest |
| `language_apps_set_state` | language-apps | edit | Sets on, off or removed, in the language manifest |
| `language_apps_set_title` | language-apps | edit | Sets or clears a title, in the language manifest |
| `language_apps_set_order` | language-apps | edit | Reorders the language manifest's games |
| `language_apps_reset` | language-apps | edit | Switches the game back on with its default title, in its place, and deletes its saved title and state (destructive) |
| `game_manifests_list` | game-manifests | read | Manifests as summaries, filtered by language and purpose, capped at `maxItems`; people by id and role |
| `game_manifests_get` | game-manifests | read | One manifest by id or language, with its games and the games available to add, capped at `maxItems`; optional asset checks |
| `recording_worklist_get` | recording-worklist | read | What a language still needs recorded and which games need it (section 42) |
| `review_assignments_create` | review-assignments | edit | With `REVIEWERS_ENABLED` only, as the next two: assigns a range of a language's assets to a person, named by email, by a date (section 44) |
| `review_assignments_list` | review-assignments | read | The review assignments with their progress, those that need work first, at most 100 a page |
| `review_assignments_get` | review-assignments | read | One review assignment with its assets, answers and comments |
| `revisions_get_status` | revisions | read | The live revision (publisher as id and role), the running publish, each live language and the next Publish's preview, with the rollback warning |

Totals: 33 read, 2 upload, 31 edit, 10 admin. No tool uploads packs, publishes, promotes or demotes, reloads a schema
(deprecated), or manages users or tokens; schema apps, schema versions and requirement lists are managed only by the
admin tools, which call the services the admin-only REST routes use, with REST's rules and messages. A definition or
uploaded schema above 5 MB (the `/api/apps` body limit) is `VALIDATION`.

Tool-specific rules:

- Library tools name an asset by exactly one of `id` or `key`; media payloads are base64, size-checked before decoding,
  then go through the same media layer as REST.
- `app_contents_*` writes refuse documents above 5 MB; the apps service's 422 errors are reported as `VALIDATION`.
- `app_contents_*` writes are a token's, so they land as pending drafts (section 19, "Drafts"); no tool accepts or
  discards a draft. A path update starts from the pending draft for the revision when there is one, so changes add up
  in one draft.
- `languages_create` with `seedFromTemplate`: if seeding fails with a client error the language stays created and the
  tool returns `CONFLICT` with a hint to call `languages_seed_from_template`.

## 29. MCP OAuth for the Claude connector (R-39)

Folder `src/features/mcp-oauth`. Mounts `/.well-known/oauth-protected-resource`,
`/.well-known/oauth-authorization-server`, `/api/oauth`; all answer 404 when `MCP_ENABLED=false`. The issuer is
`PUBLIC_API_BASE`, else the request origin. Integrator guide: `docs/claude-connector.md`.

### 29.1 Routes

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/.well-known/oauth-protected-resource[/api/mcp]` | 200 RFC 9728 document: `resource` `<issuer>/api/mcp`, `authorization_servers`, `scopes_supported ['mcp']`, `bearer_methods_supported ['header']` | none |
| GET | `/.well-known/oauth-authorization-server` | 200 RFC 8414 document: endpoints under `/api/oauth`, `response_types ['code']`, grant types `authorization_code`, `refresh_token`, `code_challenge_methods ['S256']`, auth method `none`, `authorization_response_iss_parameter_supported: true` | none |
| POST | `/api/oauth/register` | 201 `{client_id, client_id_issued_at, client_name?, redirect_uris, grant_types, response_types, token_endpoint_auth_method: 'none'}` | 400 `invalid_redirect_uri`, `invalid_client_metadata` |
| GET | `/api/oauth/authorize` | 200 HTML page | 400 HTML error page; 302 to the client with `error` |
| POST | `/api/oauth/authorize` (form) | 303 to the client with `code`, `state`, `iss` (allow) or `error=access_denied` (deny) | 400 page ("That token isn't valid"); 302 with `error` |
| POST | `/api/oauth/token` | 200 `{access_token, token_type: 'Bearer', expires_in: 3600, refresh_token, scope: 'mcp'}`, `Cache-Control: no-store` | 400 `invalid_request`, `unsupported_grant_type`, `invalid_grant`, `invalid_target`; 401 `invalid_client` |
| POST | `/api/oauth/revoke` | 200 `{}` always | 400 `invalid_request` without `token` |

### 29.2 Rules

- Registration issues public clients only. Redirect URIs (1 to 10, each up to 2048): exactly
  `https://claude.ai/api/mcp/auth_callback` or `https://claude.com/api/mcp/auth_callback`, or loopback
  `http://localhost|127.0.0.1|[::1]` on any port; no fragment or userinfo. Clients older than 7 days that never got a
  grant are pruned.
- Authorize: `response_type=code`, PKCE `S256` required (challenge 43 to 128 characters), `resource` is optional; when sent, it must equal
  `<issuer>/api/mcp` in canonical form (trailing slash stripped). The page (own CSP: `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'
  <redirect origin>; frame-ancestors 'none'; base-uri 'none'`) asks the staff member to paste an MCP token. A valid
  token (prefix `crmcp_`, known hash, owner active) gets a code `crmcpac_` + 32 random bytes (hash stored, 5 minutes).
- Token exchange checks client, resource, then takes the code atomically (consumed even if a later check fails), then
  client, redirect URI, PKCE and that the MCP token is still active. Refresh rotates both tokens in one update keyed
  on the old refresh hash; an expired refresh token or inactive MCP token deletes the grant.
- Lifetimes: code 5 minutes; access token `crmcpat_...` 1 hour; refresh token `crmcprt_...` 30 days, reset on each
  rotation. Only SHA-256 hashes are stored. Scope is always `mcp`; a requested scope is ignored.
- An access token acts exactly as the bound MCP token (same permission and role cap) and only at `/api/mcp`.
- Revoke deletes the grant found by the token (unless a different `client_id` is given).
- Every text field of the OAuth requests (`text()` and `required()` in `mcp-oauth.validation.ts`) refuses U+0000
  (Git Issue #149): register answers `invalid_client_metadata` naming the field (`invalid_redirect_uri` for
  `redirect_uris`), the authorize page its 400 error page, token and revoke `invalid_request`. The shared NUL check of
  section 6.1 does not run on these mounts: their form bodies are parsed inside the router.
- Expired codes and grants are purged on register, approve and code exchange.

## 30. Developer spec (R-40)

Folder `src/features/developer-spec`. Mount `/api/public/developer-spec` (public, any origin, `Cache-Control:
no-cache`).

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/` | 200 `{ documents: [{ id, title, version, updated, bytes, url }] }` | none |
| GET | `/:id` | 200 `text/markdown; charset=utf-8`, `Content-Disposition: inline`, ETag and 304 | 400 bad id (`^[a-z][a-z0-9-]{0,63}$`); 404 naming the ids that exist |

- Documents live in `docs/game-developer-spec/` (read from the working directory; the image copies them):
  `game-developer-spec` (`game-developer-spec.md`, the default), `asset-requirements` (`asset-requirements.md`) and
  `parent-app-contract` (`parent-app-contract.md`: how the parent app reads the v2 files of sections 23 to 25).
- Since Git Issue #121 (pull request 3) they describe the manifests of section 39: `game-developer-spec` 2.3 says an
  upload ships only once staff add the game to the language manifest or move its pin (11.1, 11.8 and item 13 of
  section 13), how a pin is moved today (the route `PUT /api/game-manifests/:id/entries/:appKey/pins/:kind`, or
  removing and re-adding the game on the Apps tab, which puts it at the end; the Manifests page is Git Issue #123),
  `newest`, `pinnedBy` and `game_manifests_get` (11.7, 11.9), `VERSION_IS_PINNED`, a missing pinned version and the
  rollback warning (11.8); `parent-app-contract` 1.2 says each language file is made from that language's manifest and
  other manifests are not published (sections 1 and 14), and that a new pack id appears when a pin moves (9.3). The
  files, their fields and the samples are unchanged. The versions are pinned by `developer-spec.service.feature`,
  `developer-spec.api.feature` and `developer-spec.mcp.feature`.
- Each starts with front matter of exactly `id`, `title` (1 to 200), `version` (`major.minor`), `updated`
  (`YYYY-MM-DD`). `loadDeveloperSpec` stops start-up when the folder or a file is missing, the front matter is absent,
  malformed or has other keys, its id differs from the catalogue, a `**Version X · date**` line disagrees with it, or
  the changelog lacks `- **<version> — <updated>**`.
- MCP tool `developer_spec_get` (read).
- Sample files for `parent-app-contract` are in `docs/game-developer-spec/parent-app-samples/`, at their bucket paths:
  `static/v2/index.json`, `static/v2/languages/en.json`, the three pack manifests of `crwp:the-cat::en` and its core
  pack's one file. They are not served by a route; the document shows three of them in `<!-- sample: <path> -->`
  blocks. `developer-spec.samples.feature` rebuilds them from the fixtures (pack backfill, then `POST /api/revisions`)
  and fails when a committed sample or a shown block differs; `UPDATE_PARENT_APP_SAMPLES=1` rewrites the files.

## 31. Health (R-45)

Folder `src/features/health`. Mount `/health` (public, not rate-limited).

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/health`, `/health/live` | 200 `{ status: 'ok', uptime }` | none |
| GET | `/health/ready` | 200 `{ status: 'ready', checks }` | 503 `{ status: 'draining' }` while draining (checks not run); 503 `{ status: 'not-ready', checks }` when a check fails |

Checks run in parallel with a 2 s timeout each: `objectStore` (`exists('health/probe')` on the private store) and, in
Postgres mode, `database` (`select 1`). Each reports `ok` or `failed`; details go to a warning log only. The image's
`HEALTHCHECK` calls `/health/live` every 30 s.

## 32. What outside systems depend on (R-25, R-31, R-41)

| Consumer | Contract |
|---|---|
| Curious Reader app | `CONTENT_PUBLIC_BASE_URL` + `static/v2/index.json`, `static/v2/languages/<code>.json` (section 23), `static/packs/<itemId>/manifest.json` and `files/<path>`, `static/icons/<itemId>.png`. Paths are relative; no file contains the bucket URL. The reading contract for the app team: developer spec document `parent-app-contract` (section 30) |
| Games (from their own origin) | `GET /api/public/contents/<contentId>` (UUID; header `X-Content-Schema-Version`); `GET /api/public/graphemes/<id>/image`, `/api/public/graphemes/<id>/sounds/<soundId>/audio`, `/api/public/words/<id>/audio`, `/api/public/syllables/<id>/audio`, `/api/public/sentences/<id>/audio`. Public URL origin is `PUBLIC_API_BASE` or the request origin |
| Game developers | `GET /api/public/developer-spec[/<id>]`; uploads through `POST /api/content-items` with a staff token |
| MCP clients | `POST /api/mcp` with `Bearer crmcp_...` or `Bearer crmcpat_...`; `docs/mcp-tools.md` |
| Claude connector | OAuth discovery and endpoints (section 29) |
| Web app (`cl-cms-react-app`) | Every REST route; cookie `__session`; `GET /api/me`; `docs/openapi.yaml` |
| Operators and the deploy script | `/health/live`, `/health/ready`; `node dist/db.js migrate|status|rollback`; exit codes (section 33) |

**Id formats**

| Thing | Format |
|---|---|
| Language code, engine slug, core slug, rule key | `^[a-z0-9][a-z0-9-]*$`, max 64 |
| Content item, app, document, version, letter, sound, phoneme, word, syllable, sentence, token record, user id | UUID v4 (fixtures use readable UUIDs) |
| Library asset key | `<language>.<type>.<slug>` |
| Snapshot id | `<language>-<YYYY-MM-DD>.<n>` |
| v2 app id | `<engine>[:<book>]::<language>` |
| Language app key | `<engine>[:<book>]` |
| Revision number, schema revision, requirements revision, content item version | integer >= 1 |
| MCP token | `crmcp_` + 48 hex |
| OAuth code, access, refresh | `crmcpac_`, `crmcpat_`, `crmcprt_` + random base64url |
| Preview token | 43 base64url characters |
| Session id | 32 random bytes base64url (cookie `__session`) |

**Headers**: every response carries `X-Request-Id`; limited responses carry `RateLimit-*`; creates answer 201 with
`Location` unless a section says otherwise; deletes answer 204.

**Error envelope**: section 7.1.

## 33. Migrations and database operations (R-44, R-50)

- **Lock timeout** (Git Issue #200): once `db migrate` holds the migrations lock, each of its statements waits at most
  `MIGRATE_LOCK_TIMEOUT_MS` (a positive number of ms, default 5000, anything else is refused before anything runs) for
  a lock another query holds, so a long query cannot hold the migration and the writes queued behind it. When it runs
  out, the run's one transaction rolls back and the command exits 1 with `db:migrate: failed: gave up after <n> ms
  waiting for a database lock ...`. Waiting for the migrations lock itself is not limited; `rollback` sets no timeout.
- The schema changes only through committed migrations in `drizzle/` (generated by `npm run db:generate -- --name
  <change>`; never edited once applied; never `drizzle-kit push`). 51 migrations exist, `0000_engines` to
  `0050_build-provenance`. `npm test` refuses a journal out of order: a gap in `idx`, a number in the file name that is not the `idx`, a `when` not later than the one
  before it, or a snapshot that does not follow it (`checkMigrations`). `0046_audit-user-access` (Git Issue #178: the nullable
  column `audit_entries.access`; the previous image ignores it; its down is guarded by `-- guard: column
  audit_entries.access`, so a rollback needs `--allow-data-loss` once a change of access was recorded). `0044_user-review-languages` (Git Issue #61:
  the nullable column `users.review_languages`; its down is guarded by `-- guard: column users.review_languages`, so a
  rollback needs `--allow-data-loss` while any reviewer is stored). An image from before it does not know the reviewer
  roles: remove every reviewer before going back to one (`docs/migrations.md`).
  `0047_asset-reviews` (Git Issue #40: the new table `library_reviews`; nothing else changes; its down is guarded by
  `-- guard: table library_reviews`, so a rollback is refused once any review was written, and with `--allow-data-loss`
  the states, comments and who set them are lost).
  `0045_audio-versions` (Git Issue #39: the new tables `library_audio_versions` and `library_grapheme_audio`, and
  `library_media_drafts.note`; the only migration that also fills its tables: it gives a recording stored without a
  fingerprint the one the code derived for it, makes every served recording version 1, with its uploader where an
  accepted draft names one, and keeps what each letter's audio fingerprint is made of; its down is guarded on both tables
  and the column, so with any recording a rollback needs `--allow-data-loss`; files stay).
  `0048_groups` (Git Issue #65: the new tables `groups` and `group_manifests`; nothing else changes; its down is guarded
  on both, so with any group a rollback needs `--allow-data-loss` and loses the groups and their codes).
  `0049_review-assignments` (Git Issue #62: the new tables `review_assignments` and `review_assignment_checks`; nothing
  else changes; its down is guarded on both, so with any assignment a rollback needs `--allow-data-loss` and loses who was
  asked to review what and what was skipped; the review states the answers set are in `library_reviews` and stay).
  `0050_build-provenance` (Git Issue #58: the nullable columns `content_items.sha256`, `content_items.uploaded_role` and
  `revisions.provenance`; the previous image ignores them; its down is guarded on all three, so after an upload or a Publish
  a rollback needs `--allow-data-loss` and loses what was recorded).
  `0043_library-media-drafts` (Git Issue #83: the new table `library_media_drafts`; the asset tables are unchanged; its
  down is guarded by `-- guard: table library_media_drafts`, so a rollback is refused once any media draft was written,
  and with `--allow-data-loss` the drafts and their review history are lost, a pending draft's file staying behind
  unreferenced; content copy leaves the table behind). `0042_audit-log-changes` (Git Issue #118: `audit_entries` gains `via`, `operation`, `path`, `status`, `records`
  (`text[]`, default `'{}'`, a GIN index), `token_id` and the kind `change`; its down deletes the `change` entries, drops the columns
  and restores the four-kind check, guarded by `-- guard: table audit_entries`, so a rollback needs `--allow-data-loss`
  once the log holds any entry). `0041_content-drafts` (Git Issue #120: the new table `app_content_drafts`; `app_content_versions` is unchanged; its
  down is guarded by `-- guard: table app_content_drafts`, so a rollback is refused once any draft was written, and with
  `--allow-data-loss` the drafts and their review history are lost; content copy leaves the table behind).
  `0040_app-schema-proposals` (Git Issue #119) adds the table `app_schema_proposals`; its down is guarded by `-- guard:
  table app_schema_proposals`. `0039_game-manifest-state` (Git Issue #122) adds `game_manifests.state` with its check,
  default `production`, so the previous image's inserts and every manifest that existed are Production; its down is
  guarded by `-- guard: column game_manifests.state default 'production'`. The previous image on 0041 ignores the
  drafts table, so it never sees or serves a draft, and a proposed document (no `app_contents` row) is unknown to it:
  the image can be rolled back without the schema.
- Every migration has a hand-written down `drizzle/down/<tag>.sql`. Downs reverse the up in reverse order, separated by
  `--> statement-breakpoint`. Directives: `-- guard: table <t>`, `-- guard: column <t>.<c> [default '<literal>']`
  (refuse when the object holds data), `-- irreversible: <reason>` plus manual steps. `CASCADE` and `DROP SCHEMA` are
  not allowed. `npm test` fails when a down is missing, malformed or drops something unguarded; `npm run test:db`
  round-trips each migration (up, down, up) and compares the catalog. No current migration is irreversible. A down
  that destroys nothing needs no guard: `0035`'s only moves a column default back.
- Expand/contract: the previous image must keep working on the new schema. Add nullable or defaulted columns, tables
  and indexes in one release; drop or tighten in a later one; never rename in one step (`docs/migrations.md`).
- CLI (`scripts/db.ts` in development via `npm run db:*`, `node dist/db.js <command>` in the image):

  | Command | Does | Limits |
  |---|---|---|
  | `migrate` | Applies pending migrations in one transaction under an advisory lock; marks the deployment when `CMS_DEPLOYMENT` is set | none |
  | `status` | Prints `head:`, applied and pending migrations, the deployment marker | none |
  | `rollback --to <tag>` / `--steps n` | Runs downs newest first in one transaction under the same lock | `--allow-data-loss` to drop data; `--deployment <name>` on a marked database; `--dry-run` |
  | `seed` | Loads fixtures (idempotent) | Local database only, unmarked, not Cloud SQL |
  | `reset` | Returns the local database to the seeded state | Same |
  | `seed:ftm` | Adds Feed The Monster English content and audio | Same |
  | `register-library` | One-off: registry rows for phonics rows written before the registry | `--dry-run`, `--language`, `--deployment` |
  | `backfill-packs` | One-off: extracts packs and icons for older uploads | `--dry-run`, `--deployment` (refuses a marked database without it); content store settings as the API |
  | `copy-export --out <dir>` | Writes the moved content and its files into a bundle (R-50); reads only; warns about links typed under the source's API base | `--exclude-language <code>` (repeatable), `--allow-missing`, `--api-base <url>`; schema at head |
  | `copy-load --bundle <dir>` | Loads a bundle into an empty database and its stores (R-50) | Dry run unless `--apply`; `--deployment` on a marked database; `--uploads-bucket`, `--content-bucket`, `--api-base <url>`; refuses the bundle's own source deployment, buckets or API base, an `--api-base` that is not the target's `PUBLIC_API_BASE`, a `local` store on a marked database or for a store the source kept in GCS, another head, a non-empty target |
  | `copy-verify --bundle <dir>` | Reports the target's rows per table and language and its files against the bundle (R-50); reads only | `--api-base <url>`; exit 1 on any difference |

- Exit codes (`src/shared/db/exit-codes.ts`): 0 done or nothing to do; 1 failed (nothing changed); 2 usage; 3 data
  would be lost; 4 irreversible step; 5 `--deployment` missing or wrong (and, for `copy-load`, the bundle's own source
  deployment, stores not meant for the target, the source's API base given for the target, or an `--api-base` that is
  not the target's `PUBLIC_API_BASE`; also `copy-verify`); 6 the database has a migration this image does not know; 7 schema not at head (`register-library`,
  `backfill-packs` and the copy commands); 8 the target of `copy-load` already holds content or a different file.
- A failure is one line on stderr, `db:<command>: failed|usage|refused: <reason>`, never with a password
  (`describeFailure`). Only the database's own failure gets the start-up's description (section 5.1, step 3;
  `describeDatabaseError`): the error or one of its causes carries a Postgres SQLSTATE `code` (its class starts with a
  digit or with `F`, `H`, `P` or `X`) or a network code (`ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, `EHOSTUNREACH`,
  `ECONNRESET`), is pg-pool's connect timeout, or is drizzle's `DrizzleQueryError` around a failed query, as section
  6.8 counts it (a connection closed while connecting carries no code) (`isDatabaseFailure` in
  `src/shared/db/startup.ts`). Any other failure keeps its own message and is not labelled a database error: a file
  the command cannot read or write (`EACCES` when `copy-export` cannot create its bundle), an object store's refusal
  (an HTTP status), the Cloud SQL connector's own failure (its message names the connector) (Git Issue #152). A
  network code counts whichever client raised it, so a GCS bucket that cannot be reached also reads "cannot reach
  Postgres".
- "Local" means `localhost`, `127.0.0.1` or `::1` (`src/shared/db/local.ts`).

### 33.1 Content copy (R-50)

`src/shared/db/copy/` with the commands in `src/shared/db/copy-commands.ts`; operator guide `docs/content-copy.md`,
cutover steps `docs/prod-cutover-runbook.md`. **Not yet cleared to run against production**: both documents open with
the review findings (a) to (h) of Git Issue #84, each marked fixed by Git Issue #105; the notice stays until the fixes
pass a trial into throwaway databases and buckets and that review accepts them.

- **Plan** (`copy-plan.ts`): 34 moved tables in load order, each with how a row belongs to a language (its column, or
  its parent row: `grapheme_sounds`, `word_segments`, `library_snapshot_items`, `app_content_versions`,
  `app_content_references`, `game_manifest_entries`, `group_manifests` by its own language) and its uploads-store key columns; 19 tables left behind with
  their reasons (users, sessions, MCP tokens and OAuth, upload claims, pending pack deletions, schema proposals (Git
  Issue #119), previews, revisions,
  publishing state, manifests (old model), `game_manifest_steps`, `audit_entries`, `review_assignments` and `review_assignment_checks` (Git Issue #62: they name
  people, who are not copied)). `game_manifests` (every purpose, by `lang_code`)
  and `game_manifest_entries` (through their manifest) move last, after the content items they pin and the overrides
  (Git Issue #121); on the target the start-up step finds each copied language's manifest and makes none. `groups`, which have no language, and `group_manifests` (by `lang_code`) move after them (Git Issue #65). The requirement lists (`engine_requirement_versions`, `requirement_activations`) move after the engines
  and books with no language and no files; their copied `seq` keeps the active version (Git Issue #105). `library_audio_versions`, with every version's file, and
  `library_grapheme_audio` move after the snapshots (Git Issue #39), so a moved snapshot still leads to its recordings; the export leaves behind and reports (`skipped:`) their rows of a language that no longer exists, and an earlier recording's missing file is a warning of the export and the verify, while a served file's is refused. `library_reviews` moves after them (Git Issue #40), with the same rule for a language that no longer exists. A test fails
  when a schema table is in neither list.
- **Files**: uploads-store keys of moved rows; per moved content item `static/packs/<id>/` and
  `static/icons/<id>.png` in the content store. Never `static/v2/`.
- **Bundle** (`bundle.ts`): `bundle.json` (format `cl-cms-content-bundle` **v2**; a v1 bundle is refused, exit 1; Zod-
  validated; source deployment, head, its two stores (`stores.ts`: driver and bucket or folder) and API base,
  excluded languages, tables with rows, SHA-256 and row digest, files with store, key, bytes, content type and
  SHA-256, missing files), `tables/<t>.json`, `files/<store>/<key>`. Keys pass their store's key rule before becoming
  paths. The **row digest** (`digest.ts`) is the SHA-256 of the table's rows as canonical JSON (keys sorted at every
  level), one per line, lines sorted: independent of row order and of key order.
- **Port** (`tables.ts`): `CopyTables` (`read`, `snapshot`, `count`, `transaction` with `insert` and `resetCounters`);
  memory implementation for tests (its snapshot runs no SQL); Postgres (`tables.postgres.ts`): reads run in a
  read-only, repeatable-read transaction with `set local time zone 'UTC'` (`snapshot` reads every table of the export
  or the verify in one, and hands its work the transaction to run other queries in: the export reads the schema head
  and the deployment marker there, before the tables),
  `row_to_json` to read, `json_populate_recordset` with `overriding system value` to write, `setval` on every serial
  or identity sequence, and `pg_try_advisory_xact_lock(hashtext('cl-cms:copy-load'))` for the whole transaction.
- **API base** (`api-base.ts`, finding (a)): the URLs the API made are the non-empty string `...Url` values of
  `app_content_versions.resolved` that `data` does not hold at the same place (`resolved` is `data` with each
  reference replaced by its projection), in every version: `app_content_references` keeps rows only for the newest
  version of each content and schema, so it is not used (review of #106). The export takes `--api-base <url>` or
  `PUBLIC_API_BASE` (`loadPublicApiBase`, the API's own rule), records the source's base and refuses an API-made URL
  that does not start with `<base>/api/` (exit 1) or such URLs with no base (exit 2). The load and the verify need
  the target's base when the bundle holds such URLs (exit 2): on a marked target from `--api-base` only, on an
  unmarked one also from `PUBLIC_API_BASE`. Refused (exit 5), in this order: an `--api-base` that is not the target's
  `PUBLIC_API_BASE` when that is set, on any target (the message names both; review nits); a target base equal to the
  bundle's source base when the bundle's source deployment is set and is not the target's marker. Both compare bases
  with `sameApiBase` (review of #108): scheme, host and port as `new URL()` serialises them (scheme and host
  lowercased, the scheme's default port dropped) and the path with trailing slashes removed (the path keeps its
  case; `http` and `https` differ, except that the source-base refusal also refuses the source's host under the
  other scheme, `sameApiBaseAnyScheme`). With `PUBLIC_API_BASE` set, the base written and expected is its spelling,
  not `--api-base`'s, so a load and a verify typed differently agree (second review of #108). `--api-base` takes
  `PUBLIC_API_BASE`'s rules (no query, fragment, user name or password; a usage error, exit 2, whose message shows
  credentials as `***`), and `targetApiBase` refuses a user name or password first (exit 2), so no document or
  message holds them (third review of #108). A bundle with such URLs but no recorded source base is refused (exit 1) just
  before the missing target base (exit 2). The load replaces `<source base>` with the
  target's at the start of those URLs that start with `<source base>/api/`, and nowhere else (authored URLs stay);
  the verify expects those rows; this prefix match is exact, because `withBase` writes the base as configured and the
  export refuses any API-made URL not under the recorded base byte for byte. Reference fingerprints carry no base, so
  they stay.
- **Typed links** (`typedLinksUnderBase`, review nits): the export lists every `...Url` string in the kept versions'
  `data` that is the source's base or starts with it followed by `/`, `?` or `#`, compared as `sameApiBase` compares
  (review of #108), as
  `warning: typed link under the source's API base, copied unchanged: <version> <path>: <url>` lines of its report,
  before the last line, which counts them (`..., <n> typed link warning(s)`). They are copied unchanged; the exit code
  does not change. Not covered: the other scheme, keys not ending in `Url`, links inside longer text, values that do
  not parse, other tables.
- **Stores** (`stores.ts`, finding (b)): every report names the uploads and content stores. A `local` store is
  refused on a marked target, and on any target for a store the bundle's source kept in GCS (review of #106); with
  `gcs`, `--uploads-bucket` and `--content-bucket` must equal the configured buckets and differ from the bundle's
  source buckets (exit 5). A local-to-local trial may use local folders.
- **Load order of work** (as the code runs it): flags (2); the deployment marker and `--deployment` (5; the marker
  comes first so a wrong database says so, and an unmarked target given `--deployment` is asked whether it is
  migrated yet, Git Issue #84); the settings (the content store's, then `PUBLIC_API_BASE`: an invalid value fails at
  config loading, exit 1, even with `--api-base`; the database and uploads store settings load before the flags); the target's schema head (6/7); the bundle's checksums and table list (1); the
  bundle's source deployment (5); the stores (5); the target's API base (2, 5, 5, then 1, then 2); the target's head equal to the
  bundle's (7); an empty target (8); file conflicts (8). Then (with
  `--apply`) the files, create-only and **outside any transaction** (public ones `public, max-age=31536000,
  immutable`; a file already in a store, before the load or put by another writer meanwhile, counts as present with
  the same bytes, content type and Cache-Control and is a conflict otherwise, exit 8; the Cache-Control is compared on
  every store whose driver is not `local`, a missing value as none, so a GCS file without the immutable cache time is
  a conflict, and not compared on `local`, which does not keep it (review nits); a failed write stops the load before any row, exit 1), then one transaction: empty again, rows in
  chunks of 500 (gameplay documents rebased), counters. A failure rolls the rows back and lists the files written,
  which stay and are skipped by the next load. When the commit's outcome is unknown, the dry run tells: exit 8 naming
  the tables means committed, exit 0 not; if `--apply` then finds another load running, wait and run the dry run
  again (Git Issue #105, finding (f)).
- **Runbook order**: the verify runs straight after the apply, before the API restart and `backfill-packs`, which may
  change copied rows (start-up adoption of documents and schemas an older release wrote; pack and icon values of
  `content_items`); a second verify shows those changes.
- **Verify**: the target read in one snapshot; per table `ok`, `DIFFERS` (count) or `contents DIFFER` (row digest);
  files by SHA-256.

## 34. CI and deploy (R-45)

From `.github/workflows/ci.yml`, `.github/workflows/dev.yml`, `scripts/ci/`, `Dockerfile` and `docs/deploy.md`.

### 34.1 Checks (pull requests into `main` or `develop`, and pushes to `main`)

| Job | Does |
|---|---|
| `gates` | `npm ci`, the spec-documents check (34.5: on a pull request it fetches the base branch and runs `npm run specs:check -- --base FETCH_HEAD`, adding `--require-stamped` when the base is `main`; on a push to `main`, `npm run specs:check -- --require-stamped`), `npm run lint`, `npm run typecheck`, `npm run test:coverage` (80% threshold, JUnit and coverage uploaded 14 days), `scripts/ci/boot-check.sh` (below), `docker build` (not pushed) |
| `test-db-shard` | Four jobs (matrix `shard` 1 to 4, checks `test-db (shard i/4)`), each with its own `postgres:16.14` service container: `npm run test:db -- --shard="$SHARD/4" --coverageThreshold='{}'` (Jest's shard `i` of 4, threshold off), then its `coverage/db/coverage-final.json` uploaded as `test-db-coverage-<i>` (3 days; a later re-run of `test-db` alone fails for want of reports, so re-run all jobs) |
| `test-db` | The Postgres result. Needs `test-db-shard` and always runs, even in a cancelled run; fails unless every shard succeeded (a skipped job, for a failed need or a cancelled run, would read as passing); downloads the four reports and runs `npm run test:db:merge-coverage -- coverage/db-shards 4` (`scripts/merge-db-coverage.ts`: exactly four reports, merged with `istanbul-lib-coverage`, the 80% global threshold read from `jest.db.config.ts`); the merged report uploaded as `test-db-coverage` (14 days) |
| `ci-scripts` | `bash -n` and `shellcheck` on `scripts/ci/*.sh` |
| `workflows` | `actionlint` and `zizmor` on `.github` |

The Postgres suite was one `test-db` job until Git Issue #131 split it (it set the wait: median 21 minutes for 143
files run one at a time). Local `npm run test:db` is unchanged: one run with the threshold on.

These checks are a branch's one full test run (constitution 1.10.0, Git Issue #143): its commits run fast mode
(typecheck, lint and the tests of what each touches), and no full local run comes before the push. A red check is
fixed on the branch, one commit per failure; when the same check is still red after two fix pushes, or the failure is
flaky or in the infrastructure, the agent stops and tells the person. `npm run test:db` runs locally only for a branch that changes anything under
`drizzle/` or any `*.schema.ts` (once before its push), in the release check (one full local run of `develop`, with the migration checks)
and in full local mode, when a person asks for it.

Pull requests into `develop` run the same four checks as pull requests into `main` (`test-db` standing for its four
shards). The four must be green
before a merge into either branch (constitution, Development Workflow; Git Issue #38). GitHub does not enforce this
today: neither `main` nor `develop` has branch protection. Nothing is published or deployed from a pull request or from `develop`:
the jobs of 34.2 run only on a push to `main`. Actions are pinned by commit; workflow permissions default to none.

**Boot check** (`scripts/ci/boot-check.sh`, R-45, constitution Principle VI): runs `npm run build` (the job's only
build), starts `node dist/server.js` with `NODE_ENV=production`, `DATA_SOURCE=mock`, `AUTH_PROVIDER=mock`,
`ALLOW_MOCK_AUTH=true`, `MCP_ENABLED=true`, uploads in a temporary folder and `ENV_FILE` pointing at no file, with
`PORT=$BOOT_CHECK_PORT` (default 5719, at most 65535), from the repository root. It polls `/health/live`, then
`/health/ready`, at `127.0.0.1` every 0.5 s (2 s per request) until each answers 200, giving up after at least
`BOOT_CHECK_TIMEOUT_SECONDS` (default 60; whole seconds, so less than one more) for both; then requires the server
to be still running (`kill -0`), sends SIGTERM and requires exit 0 within `BOOT_CHECK_STOP_SECONDS` (default 15; then
SIGKILL and fail). It fails, printing the server's output, when the build fails, the server exits early (also after
both paths answered), a path is not 200 in time, or the shutdown is not clean or not in time; it always stops the
server and removes its temporary folder. It runs the same way locally.

### 34.2 After a push to `main`

1. `publish-image` (Environment `test`, keyless Workload Identity Federation as a registry-writer-only account):
   `scripts/ci/publish-image-once.sh` builds and pushes `api:<sha>` once per commit and records its digest.
2. `request-test-deploy` (Environment `test`, one at a time, never cancelled): `scripts/ci/request-test-deploy.sh`
   opens a pin pull request on the infrastructure repository (`cl-cms-infra-tofu`). Merging it deploys the test VM,
   runs migrations with the new image, rolls the schema back on failure, and tags the image `tested-<sha>`. That
   deploy logic lives in the infrastructure repository and is not described here.

`dev.yml` is a manual placeholder that fails closed. There is no production pipeline.

### 34.3 Image (`Dockerfile`)

Two stages on `node:22-bookworm-slim`. The runtime stage sets `NODE_ENV=production`, `PORT=3000`, `TRUST_PROXY=1`,
installs production dependencies only, copies `dist/`, `drizzle/` and `docs/game-developer-spec/`, creates a writable
`data/objects`, runs as user `node`, exposes 3000, health-checks `/health/live`, and starts `node dist/server.js`.
Mock auth in the image needs `ALLOW_MOCK_AUTH=true`; production also needs `MCP_ENABLED` set.

### 34.4 Test environment

One Compute Engine VM with Docker Compose (Caddy, the web app, this API, Postgres 16 on the VM, uploads in GCS).
Settings template: `deploy/test-vm.env.example`. The database is marked `test`. Cloud SQL and Cloud Run are a parked
option (`docs/deploy.md`).

### 34.5 Spec documents' numbers (Git Issue #137)

The four documents in `docs/specs/` carry numbers every branch used to edit by hand: the `**Status:**` version and
`**Last updated:**` date, the `**Trace targets:**`, the TESTSPEC's counts (section 1's rows, each section table's
scenario counts and `· N scenarios` headings), section 42's entries and the end of each change log. A script sets
them when a branch is brought up to date for merging.

- **Fragments.** A branch writes each changed document's change-log lines in
  `docs/specs/changes/<issue>-<prd|devspec|uispec|testspec>.md`, lines `- <author> — <one sentence>.` with no date,
  and a TESTSPEC section 42 entry in `docs/specs/changes/<issue>-testspec-42.md`, one paragraph `**<title>.** <text>`
  with no date, next to a line in the same issue's `testspec` fragment (`docs/specs/changes/README.md`). LF line
  endings; a sentence ends with a full stop.
- **`npm run specs:stamp [-- --dry-run] [-- --all] [-- --date YYYY-MM-DD]`** (`scripts/specs.ts`), run by the agent
  in the branch's stamp commit after merging `develop`. It takes only the fragments of the branch's own issue (the
  number its name starts with) and refuses any other unless `--all`. Each document with fragments goes to its next
  version (`v0.36` → `v0.37`, once however many fragments), its Status note becomes `Git Issue #n` (or
  `Git Issues #a, #b`) and its date the stamp date (today in UTC unless `--date`); the fragments' lines are appended,
  in issue order, to its numbered `Change log` section as `- YYYY-MM-DD — <author> — <sentence>`; its section 42
  fragments go to the top of section 42 as `**<title>, YYYY-MM-DD.** <text>`; its `**Trace targets:**` cite the
  current versions; for the TESTSPEC, section 1's count rows (`Feature files`, `Scenario lines`, `Step files`,
  `MCP tools`), each section-table row's count (`N` or `N (k outlines)`, the file's scenario lines: `Scenario:`,
  `Example:`, `Scenario Outline:` and `Scenario Template:`, the last two outlines) and each `· N scenarios` heading
  (the sum of its rows; `· 1 scenario` for one) are written from the code. A document without a fragment is not
  changed; counts that would change with no TESTSPEC fragment are refused. The fragments are removed. Nothing else
  changes, so sections and requirement ids are never renumbered. A second run changes nothing; `--dry-run` prints
  what would be written and removed. Any problem (a malformed fragment or Status line, CRLF line endings, a missing
  count row, change log or section, a feature file with no section-table row, a row naming no file, a bad date) exits
  1 naming it and what to do, and nothing is written.
- **`npm run specs:check [-- --base <git ref>] [-- --require-stamped]`**: exits 1, one line per problem, on a
  malformed fragment; on a feature file with no section-table row or a row naming no file; on a count that differs
  from the code, unless a TESTSPEC fragment is pending (the stamp will write it); given the base branch, on a branch
  with any fragment, on any document whose Status line or change log differs from the base's (edited by hand); and,
  with `--require-stamped`, on any file but `README.md` in `docs/specs/changes/`, the counts always checked. CI runs
  it in `gates` (34.1): against the base on a pull request, with `--require-stamped` when the base is `main` and on a
  push to `main`. CI never writes to a branch.
- **Counted files.** The entry counts only the files git tracks (`git ls-files`); fragments are read from the folder.
  Without `git` on the PATH it stops with "the gate container needs git: …"; where git sees no repository (a
  worktree's `.git` outside a container's mount, or "dubious ownership") it names both causes (`env.README.md` gives
  a command that works from a worktree). A fragment found by `--require-stamped` that already reached `develop` is
  stamped by a fix-up branch from `develop` with `--all`.
- **What stays by hand.** The documents' prose and the TESTSPEC's section-table rows (a new feature file's row, its
  count left to the stamp). Two branches that edit one paragraph, or add rows next to each other in one table, still
  conflict there; they are resolved by keeping both sides. Everything the stamp writes is conflict-free.
- **Settings.** The engine (`scripts/spec-docs.ts`) is the same in every repository; `scripts/spec-docs.config.ts`
  names the documents, the fragments folder, the count rows, the section tables and section 42 (the `npm test` and
  `test:db` step-file selections mirror `jest.config.ts` and `jest.db.config.ts`; a scenario compares them with what
  Jest lists). No dependency.

## 35. Out of scope and not built

- Learner data of any kind (R-43).
- The rest of Git Issue #58 (R-66): a version built from a snapshot (with the one-step build, Git Issue #56) and a route for
  developers (Git Issue #59). Uploads and publishes from before 0050 are not filled in.
- Building games: engines, books and language packs are built elsewhere and uploaded as ZIPs.
- Device-facing API beyond the public files and public routes in section 32.
- A CDN in use (Git Issue #48): the Cloudflare purge (Git Issue #49) is switched off until its settings exist; files
  carry a 60-second cache time.
- Asset checks gating Publish (R-28): informational only.
- Named requests for items the library does not have ("we need the word for sun", R-63): section 42's `toCreate` says
  how many of which kind, worked out from the requirements, and nothing stores one (Git Issue #41, the product owner's choice
  of option A in `specs/175-worklist-recording/spec.md`).
- The rest of Git Issue #62 (R-65), called slices 2 to 4 in `specs/062-review-assignments/plan.md`: games as something to
  review, recordings with a problem on the worklist, an AI first pass (with Git Issue #42), and outside reviewers answering (with Git Issue #61). An overdue
  assignment is marked and listed first; nobody is emailed. Picking assets by hand, other checklists than the three, and
  tools that change, cancel or answer are not built.
- Publishing, promoting, demoting, uploading packs, managing users or tokens, schema versions or requirements versions
  through MCP, and approving UI text.
- Delivering UI text to phones: the export is a file a developer adds to the parent app (R-49).
- OAuth refresh-token reuse detection, and an absolute cap on a session's lifetime (sessions and tokens expire
  server-side since Git Issue #70: section 9.2 and 11.2).
- The rest of Git Issue #118: a history panel per record in the web app (the API's `record` filter is built), and moving
  the `*_by` fields from emails to user ids. Who may see and export the wider audit log, and how long entries are kept
  (Git Issues #63 and #118, to decide; today admins with a session read it and every entry is kept).
- Production and dev environments; only test builds and deploys. The content copy (R-50) is built and tested on
  mocks; its first real run (test into prod) is done by a person.
- Merging content into a target that already has content, or syncing environments: the copy loads into an empty
  target only.
- Removal of the old model (manifests, delivery status, channels) is tracked as CLT-221.
- Planned backends listed in `env.README.md` section 2 (R2, Cloudflare, session secret).

## 36. Behaviour without a matching requirement

- `register-library` and `backfill-packs` (operator one-offs, section 33) now have a home: R-44 names them, with R-10
  (the library registry) and R-18 (packs and icons) for the data they repair.
- `db:seed:ftm` needs no requirement: it is a development seeder that loads Feed The Monster English content into a
  local, unmarked database only (it refuses any other, like `seed` and `reset`), so it ships no product behaviour.
- The copy commands (`copy-export`, `copy-load`, `copy-verify`) have their own requirement, R-50.
- The users' `autoAddManifest` field is old-model behaviour with no requirement beyond R-36.
- `GET /api/publishing/changes` (change report since the last old-model publish) now has a home: R-37 names it.

## 38. Home page summary (R-51)

Folder `src/features/home` (Git Issue #111, `specs/111-home-summary`). Mount `/api/home` (signed-in). A read model: no
table, no repository, no write, no MCP tool (the publish status, the UI text needs and the game checks already have
their tools, R-38). Placed after section 37's number because sections are never renumbered; the change log stays
last.

| Method | Path | Roles | Success | Errors |
|---|---|---|---|---|
| GET | `/summary` | any | 200 `HomeSummary` | none of its own (500 for an unexpected error) |

`HomeSummary` is `{ counts, attention, publish, languages }`:

- `counts`: `languages {draft, active, retired}`; `missingAudio` (over languages that are not retired, the library
  summary's `missingAudio` of the five game types; UI text never counts, section 14.2); `uiTextNotApproved` (missing +
  draft + out of date over the UI text audit's languages, section 14.3); `appsThatCannotPublish` (the length of
  `attention.appProblems`).
- `attention.appProblems`: each app with state `on` and at least one problem in an `active` language (the preview's
  rule, section 25.3), `{langCode, appId, title, problems}`, by language code, then the app list's order. Worked out
  from the app lists, so it is answered even when the preview fails.
- `attention.shortChecks`: each visible app's check (section 22), in languages that are not retired, whose status is
  `blocking` or `check-failed`: `{langCode, appId, title, status, message}`. `warnings` is not short.
- `attention.uiText`: the audit's languages with at least one missing or out-of-date string,
  `{langCode, displayName, missing, outOfDate}`, in the audit's order (a draft alone waits for approval).
- `publish.live`: null before the first publish, else `{number, publishedAt (finishedAt), publishedBy (startedBy, the
  email, as GET /api/revisions/live), rollbackOf, summary}`; `publish.running`: null or `{number, startedBy,
  startedAt}`; `publish.pending`: the preview's `{comparedTo, summary, anythingToPublish, changes}` with each change
  reduced to `{langCode, change, reason, apps}` (`apps` = the number of its app changes), or null with
  `publish.pendingError {code, message}` when the preview answers a client error (an `AppError` below 500: the 422
  `V2_INVALID_FILE`), as `revisions_get_status` does; any other error, a 5xx `AppError` included, propagates (review
  of pull request #126).
- `languages`: one row per language that is not retired, in code order (root collation): `{code, displayName,
  status, library {items, missingAudio} (the five game types), uiText {total, approved, draft, missing, outOfDate} or
  null (English, or a language the audit leaves out), apps {published, total}, checks {complete, warnings, blocking,
  noRequirements, checkFailed}, failed}`. `apps.published` is the number of apps in the language's file of the live revision
  (0 when none); `apps.total` the language's apps that are not removed. Percentages are left to the web app.
- Ports (wired in `buildCms`): `languages` (`repos.languages.findAll`), `librarySummary`
  (`library.services.read.summary`), `uiTextAudit` (`library.services.uiTexts.audit`), `appLists` (the language apps
  builder's `buildAll`), `checks` (language assets' `forList`), `logger`, and from one revisions service built from the routes'
  deps: `publishStatus` (`status`), `preview`, `revisionFiles` (`get(number, true).files`). Retired languages are only
  counted.
- The live revision's stored JSON is read inside the API (`get(number, true)`, which on REST is the admin-only
  `include=json`); the summary answers only the number of apps in each language file, never the JSON itself.
- One language at a time: its library summary, then its checks (as Publish's snapshot, section 25.2), so the reads
  never take the pool's connections all at once (review of pull request #126).
- One bad language never fails the page (review of #126): any error from a language's library summary or checks is
  logged (`langCode`, `part`, the error) and that row says so in `failed` (`library`, `checks`). A failed summary makes
  `library` null and leaves the language out of `counts.missingAudio`; failed checks count each visible app as
  `checkFailed` and list it in `attention.shortChecks` with the message "The library check of this language could not
  run; the error is in the server log". Errors of the one-call sources (languages, app lists, the audit, the live
  status, the live files) still fail the request (500).

## 39. Manifests (R-52, R-53)

Folder `src/features/game-manifests` (Git Issue #121, `specs/121-manifests-api`). Mount `/api/game-manifests`
(signed-in). A manifest is a list of games for one language, each part pinned to one version. Since the second pull request of
#121, Publish, the preview, the language assets and the Apps tab read each language's **language manifest** (21.2,
24, 25): a pinned version ships, and a new upload ships only once a pin moves to it. Study, pilot and other manifests
are not published. The Apps tab and the `language_apps_*` tools write the language manifest (21.2); a pinned version
cannot be deleted (16.3). Since Git Issue #124 the Apps tab and the `language_apps_*` tools no longer keep the old
overrides in step: the previous image (the release of 15 to 18 December, `b6cab01`) publishes from the language
manifests too, so every write here and in 39.1 reaches it. Game teams and the parent app team read this model in the developer
documents (section 30: `game-developer-spec` 2.3, `parent-app-contract` 1.3) and `docs/mcp-tools.md` ("Manifests").
Since Git Issue #122 each manifest has a state (39.6): only language manifests in QA or Production are published.

### 39.1 Routes

| Method | Path | Roles | Does |
|---|---|---|---|
| GET | `/` | any | `{ items: GameManifestSummary[] }`; `language`, `purpose` and `state` filter |
| GET | `/:id`, `/language/:code` | any | One manifest (by UUID, or a language's language manifest): summary, `entries`, `available`; `include=checks` adds each game's asset check |
| POST | `/` | editor | Creates a `study`, `pilot` or `other` manifest, empty, at version 1; 201 with `Location` |
| PATCH | `/:id` | editor | Renames or describes |
| DELETE | `/:id` | editor | Deletes a manifest that is not a language manifest and that no group lists; 204 |
| POST | `/:id/entries` | editor | Adds a game; 201 with `Location: …/entries/<appKey>` |
| PATCH | `/:id/entries/:appKey` | editor | `enabled` and/or `title` |
| PUT | `/:id/entries/:appKey/pins/:kind` | editor | Moves the pin of one part (`engine`, `core`, `lang`) |
| DELETE | `/:id/entries/:appKey` | editor | Removes a game; 200 with the manifest (the editor needs the new version) |
| PUT | `/:id/order` | editor | Puts the games in this order |
| POST | `/:id/promotion` | editor, session only | Development to QA (39.6); 200 with the manifest |
| POST | `/:id/demotion` | editor, session only | QA back to Development (39.6); 200 with the manifest |

Every write takes an optional `expectedVersion` (body, or the query on deletes; promotion and demotion take no body,
`{}` or `{ expectedVersion }`, strict). Edit tokens may call the writes, as
on the other editor routes (nothing reaches phones before a signed-in Publish); whether these REST writes should be
session-only is an open question for the product owner (review of pull request #130).

### 39.2 Rules

- A manifest has `purpose` (`language`, `study`, `pilot`, `other`), `langCode`, `name` (trimmed, 1 to 200
  characters), `description` (at most 2000), `version` and who created and last changed it (emails; `system` for the
  manifests the start-up step and a new language make). Each language has exactly one language manifest (partial
  unique index); it cannot be created by hand or deleted.
- A change that changes something raises the version by one and stamps the manifest and the changed games with who
  and when; a change that changes nothing answers the manifest as it is, at the same version. `expectedVersion` other
  than the current version is 409 `MANIFEST_CHANGED` with `details.version`. Writes run under the repository's lock of
  the manifest (`select … for update` on Postgres, a keyed lock on the mock).
- Games: at most 500. Adding pins each part to its newest ready version (`pickLiveVersion` over the ready versions),
  puts the game at the end, on, with the default title. Removing closes up the positions; switching off keeps the
  place; a title is trimmed and null, empty or blank is the default. An order must name every game exactly once.
- A pin moves only to an existing, ready version of the game's own part (same kind, engine, book and, for a language
  pack, the manifest's language). A new upload changes no pin.
- The view (`game-manifests.view.ts`, pure): each game is assembled by `assembleManifestApps` (section 21.2) from its
  pins, with its problems and `visible`; per part `pinned { id, version, ready }` (null when nothing is pinned or the
  version is gone), `newest { id, version }` (the newest version, ready or not) and `newerAvailable` (the newest is
  another version the live-version rule prefers to the pinned one). `available`: the games with a ready language pack
  in the language that the manifest does not list, with what adding would pin, by default title then key. Counts:
  `entryCount`, `visibleCount`, `problemCount` (games with at least one problem).
- With `include=checks` each game gets `check { status, message }` from the language assets' check (`complete`,
  `warnings`, `blocking`, `no-requirements`, `check-failed`); it informs only, and a check that fails is
  `check-failed`, never an error of the read. The games are checked in one call, so the language's library is read
  once per manifest read, whatever the number of games; when that call fails, every checked game is `check-failed`
  with its message. A read may limit the checks to the first games (`checkLimit`; the MCP tool, 39.5); the others
  carry no `check`.
- The repository refuses a manifest that lists a game twice (insert and write, mock and Postgres alike: an error
  naming the game, nothing stored). On Postgres an insert's unique violation is told apart by its constraint:
  `game_manifests_pkey` is `id-taken`, `game_manifests_one_language_manifest` is `language-taken`, any other is
  thrown.
- Pins and deletes (16.3): on Postgres, `insert` and `write` lock the versions their games newly pin (not those the
  manifest already pinned) through the repository's `lockPins` port (content items' `lockContentItemsIn`,
  `select … for key share` in id order, wired in `src/shared/data/repositories.ts`) inside their transaction; a
  version already gone is 422 `UNKNOWN_VERSION` and nothing is stored. This covers adding a game, moving a pin, the
  Apps tab, the start-up step and its refresh. The content copy loads into an empty database with its content items
  in one transaction, so it locks nothing. The mock checks nothing (its writes never interleave with a delete).
- Groups and deletes (Git Issue #65, section 43): the repository's `remove` gives its check the groups that list the
  manifest, read in the delete's transaction once the manifest's row is locked (option `groupsListing`: on Postgres the
  groups' `groupsListingIn`, wired in `src/shared/data/repositories.ts`). A group's write locks the manifest it newly
  lists with `lockGameManifestIn` (`select … for key share`), so a delete and a give wait for each other. The refusal
  comes after the language manifest, QA and version checks.
- Ports: `repository`, `language(code)`, `slots(langCodes)` (the language apps inputs, `loadLanguageAppsInputs`),
  `findItem(id)` (`contentItems.findById`), `checkApps(apps, code)` (`languageAssets.checkMany`), `qa`, `onStateChange`,
  `logger` (39.6), `now`, `newId`.
- Served to other features (wired in `buildCms`): `publishedManifests(langCodes)` (the language manifests with their
  games and state, for the builder), `markPublished(manifests, by)` (`manifests` with the version Publish wrote; for revisions' `onPublished`, 39.6), `pinnedBy(itemIds)` (which manifests pin these versions, for content items),
  `changeLanguageEntries(code, by, edit)` and `languageManifest(target)` (for the Apps tab; makes a missing language
  manifest). `getLanguage` also makes a missing language manifest, by `system`, so a language whose create failed to
  make it recovers without a restart.

### 39.3 Error codes

| Status | Code | When |
|---|---|---|
| 409 | `MANIFEST_CHANGED` | `expectedVersion` is not the current version (`details.version`) |
| 409 | `LANGUAGE_RETIRED` | Creating a manifest for a retired language |
| 409 | `LANGUAGE_MANIFEST` | Deleting a language manifest |
| 409 | `MANIFEST_IN_GROUPS` | Deleting a manifest a group lists, open or closed (`details.groups [{ id, code, name }]`, section 43). The message says what to do: take it away there first; if a group is closed, reopen it, take the manifest away and close it again |
| 409 | `ENTRY_EXISTS` | Adding a game the manifest lists |
| 409 | `MANIFEST_FULL` | Adding a 501st game |
| 422 | `LANGUAGE_PURPOSE` | Creating a manifest with the purpose `language` |
| 422 | `NO_LANGUAGE_PACK`, `NO_ENGINE_PACK`, `NO_BOOK_PACK` | Adding a game a part of which has no version (the language pack in the manifest's language); REST only: the Apps tab adds it with that part unpinned (section 21.2) |
| 422 | `PACK_NOT_READY` | Adding a game a part of which has no stored version yet, or pinning a version not stored yet |
| 422 | `UNKNOWN_VERSION`, `PIN_WRONG_SLOT` | Pinning an unknown version, or a version of another part |
| 400 | `BAD_REQUEST` | An order that does not name every game once; a book pin on a game without a book |
| 409 | `MANIFEST_IN_QA` | Any change of a manifest in QA, Apps tab and `language_apps_*` writes included (`details.state`) |
| 409 | `MANIFEST_NOT_IN_DEVELOPMENT` | Promoting a manifest in QA or Production (`details.state`) |
| 409 | `MANIFEST_NOT_IN_QA` | Moving back a manifest in Development or Production (`details.state`) |
| 409 | `CROSS_CHECK_FAILED` | Promoting while a game that would ship is `blocking` or `check-failed` (`details.games [{ appKey, status, message }]`) |
| 422 | `NOTHING_TO_PROMOTE` | Promoting a manifest with no game that would ship |
| 503 | `SERVICE_UNAVAILABLE` | Promoting or moving back when the QA location cannot be written; nothing changes |

### 39.4 Start-up change-over and languages

- `ensureLanguageManifests` (`game-manifests.adopt.ts`) runs in `startCms` before anything is served. It reads the
  existing language manifests in one query (`findAll({ purpose: 'language' })`); each language
  without a language manifest gets one at version 1, by `system`, named after the language, with one game per app of
  its automatic app list (section 21, `assembleLanguageApps`, the one reader of the override rows left) that is not
  removed, in the list's order, with the override title (null when default),
  `enabled` = state `on`, and each part pinned to the version the list sends today (a missing part pinned to nothing,
  a pack not ready pinned as it is). It logs `game manifest made` (`langCode`, `manifestId`, `games`) per manifest;
  a language that has one is left alone, so later starts make nothing; a failure stops the start-up. A language
  manifest another instance stored meanwhile (`language-taken`) is kept and the start goes on, so two starts at once
  make one language manifest per language without an error. The fixtures and
  `db:seed` hold no manifests: the step makes them on both data sources.
- One-time refresh (Git Issue #121 T042): after that, if the step `121-refresh-untouched-language-manifests` is not in
  `game_manifest_steps`, every language manifest nobody has edited (`version` 1 and `createdBy` `system`) gets its
  games again from the app list of that moment, as above, and the step is recorded; later starts skip it. A manifest
  someone edited is left alone. This brings the manifests made by the first pull request's image, which nothing kept
  in step, up to date before Publish reads them. After a forced down of 0037 the next start refreshes once more.
- Rolling forward after running an image older than #121's second pull request (review of pull request 2): that
  image's Apps tab writes only `language_app_overrides`, and the manifests, which this image publishes, never take
  those edits in (Git Issue #124: the rows also no longer describe anything here). After the
  roll forward, re-apply by hand every Apps-tab edit made on the previous image. Deleting the
  `121-refresh-untouched-language-manifests` row of `game_manifest_steps` rebuilds only the manifests nobody edited
  (version 1, by `system`); an edited manifest keeps its own list (`docs/migrations.md`, the 0036 and 0037 rows).
- Creating a language makes its empty language manifest (languages port `onCreated`); if that fails, the create
  answers the error and the next start makes the manifest (Git Issue #122: in `development` once the refresh step is
  recorded, the same state a read of the language gives it first; the change-over's own manifests are `production`). Deleting a language deletes its manifests and their games.

### 39.5 MCP

`game_manifests_list` and `game_manifests_get` (section 28.5), any token. People are `{ userId, role, active }` or null
(`system`), never an email. `game_manifests_get` with `includeChecks` checks only the entries its answer keeps
(`maxItems`). Both show `state`; `game_manifests_list` filters by it. No `game_manifests_*` tool changes a manifest or
its state (promotion and demotion are session-only, 39.6); the `language_apps_*` write tools change the language
manifest (21.2), and answer `MANIFEST_IN_QA` while it is in QA.

### 39.6 States, promote and move back (R-55)

Git Issue #122, `specs/122-manifest-states`. `state` is `development`, `qa` or `production` (`GAME_MANIFEST_STATES`).

- **Start**: a created study, pilot or other manifest and a new language's language manifest (also one made later by
  `getLanguage` or `languageManifest`, or by a start-up after the change-over's step is recorded, 39.4) start in
  `development`; the start-up change-over (39.4) makes `production`;
  migration 0039 makes every existing manifest `production`, and the previous image's inserts take the default.
- **Development**: every write of 39.1 works as before; the manifest is never published.
- **Promote** (`service.promote(id, expectedVersion, actor)`, `actor` = `{ userId, email }` of the signed-in person): 409 `MANIFEST_NOT_IN_DEVELOPMENT` from another state;
  `MANIFEST_CHANGED` on a stale version. The view with checks (one library read) must have no visible game whose check
  is `blocking` or `check-failed` (else 409 `CROSS_CHECK_FAILED`; `warnings` and `no-requirements` pass; games that
  are off or have a problem are not checked), and at least one visible game (else 422 `NOTHING_TO_PROMOTE`). Then, under
  the manifest's lock, the version must still be the one checked; the QA file is written first, then `state = 'qa'` is
  stored; the QA index is rewritten after (a failure is logged as `the QA index could not be rewritten`; the promote
  stands and the next one rewrites it). Neither the version nor `updatedAt`/`updatedBy` change.
- **QA**: frozen. Every write (rename, describe, delete, entries, pins, order, `changeLanguageEntries`) is 409
  `MANIFEST_IN_QA`, checked under the lock before the version.
- **Move back** (`service.demote(id, expectedVersion, actor)`): 409 `MANIFEST_NOT_IN_QA` from another state; under the
  lock `state = 'development'` is stored; after the commit the QA file is removed (a failure is logged as `a moved back
  manifest could not be removed from the QA location`; the move back stands, the index no longer lists it and the next
  promote replaces the file) and the index is rewritten. A move back whose commit fails leaves the manifest in QA with
  its file.
- **Promote whose commit fails** after the QA file was written: the manifest stays in Development and its file stays
  behind, unlisted (the index is rewritten only after a stored change); the next promote replaces it.
- **Production**: reached only through Publish. `markPublished(manifests, by)` gets each manifest Publish wrote with
  the version it wrote, and under the lock sets to `production` only one still in `qa` at that version; one moved back,
  or moved back, changed and promoted again, while the Publish ran keeps its state, logged as `a published manifest
  changed since Publish read it: its state is kept` (its current version never passed this Publish, nor, after an
  edit, the cross-check). It removes a moved manifest's QA file (a failure is logged) and rewrites the index; manifests
  in Production and deleted ones are passed over. A Publish ships every language manifest in QA at once, whoever
  promoted it (decision of 2026-12-19; choosing languages per Publish is a later issue). A manifest in Production is
  edited as before and stays in Production; the change ships at the next Publish (decision of 2026-12-19). A rollback changes no state. Study,
  pilot and other manifests are never published (#65), so a promoted one stays in QA.
- **QA location** (`game-manifests.qa.ts`, `createQaLocation`): in the content bucket under a root, default
  `static/qa`, set by `buildCms({ revisions: { qaRoot } })`; `assertQaRoot` refuses at build time a root that is not a
  content key, ends with a slash, holds `.` or `..`, or is `static/v2` or inside it. `<root>/manifests/<id>.json` is the
  manifest as a v2 language file (`generateV2Files` with the language forced active, `revision` = the manifest's
  version, no `assets`); a file that cannot be made is 422 `V2_INVALID_FILE`, no game that would ship 422
  `NOTHING_TO_PROMOTE`. `<root>/index.json` is `{ updatedAt, manifests: [{ id, purpose, langCode, name, version, path
  }] }` from `findAll({ state: 'qa' })`. Both `application/json`, `Cache-Control: no-cache` (no CDN purge). A bucket
  error is 503 `SERVICE_UNAVAILABLE`. Packs are not existence-checked on promote (Publish still checks). The reading
  contract is `parent-app-contract` section 17, to be confirmed with the parent app team, together with whether the QA
  files may stay publicly readable and the index list every manifest in QA (decision of 2026-12-19). A language deleted while
  its manifest is in QA can stay in the index until the next promote, move back or Publish.
- **Events** (`onStateChange`, the port the audit log, Git Issue #63 and section 40, takes; `ManifestStateChange`):
  `{ manifestId, langCode, purpose, version, from, to, action, outcome, actor, reason, at }`. A promote or move back
  (`action` `promote` | `move-back`, `actor` `{ userId, email }`) is told once stored (`outcome` `succeeded`, `reason`
  null), and also when it is refused (a 4xx: `refused`) or fails (a 5xx: `failed`; an unexpected error `failed` with
  `INTERNAL_ERROR`, `Internal server error`), with `reason` `{ code, message }` as the caller got them, never more; `to`
  is then the state asked for and the manifest is still in `from`. An unknown manifest is not told. Publish to
  Production (`action` `publish`) is told once stored, `actor` `{ email }` (Publish names its publisher by email).
  Awaited; its failure reaches the caller (a stored change stays stored). `buildCms` wires it to the audit log's
  recorder (built before the manifests service): each `promote` or `move-back` change becomes `record({ kind:
  'promote' | 'demote', outcome, at, actor, revision: null, rollbackOf: null, languages: [langCode], manifests: [{
  langCode, manifestId, version }], reason })` (`move-back` is `demote`) and skips `publish`, which the Publish's own
  audit entry already covers. The recorder never throws, so a promote or move back waits at most for its tries.
- **A bearer token refused on promote or move back** (session-only, 403; Git Issue #172): before the session guard the
  router calls `tokenRefused(action, id, { userId, email })` with the token's owner and does not await it, as the
  revisions router does (section 40.2), so neither the read of the manifest nor the audit store holds the 403. It reads
  the manifest and tells `onStateChange` of a move with outcome `refused` and reason `TOKEN_NOT_ALLOWED` ("This action
  requires a signed-in session"), whatever the manifest's state, so the audit log gets a `promote` or `demote` entry. An
  unknown manifest, or an id that is not a UUID, is not told; a manifest that cannot be read, or any other failure to record,
  leaves the warning `a token refused on a manifest could not be recorded`. It never throws, and the router ignores a
  rejection all the same, as on Publish.

## 40. Audit log (R-54)

Folder `src/features/audit-log` (Git Issue #63, `specs/063-publish-audit-log`). Mount `/api/audit-log` (session only).
One entry per Publish and per rollback (section 25.2, step 8), and per promote and move back (`demote`) of a manifest, whatever its outcome (section 39.6, Git Issue #122), and one `change` entry per other write that stored something through REST or MCP (section 40.3, Git Issue #118). Entries
are append-only: no route and no repository method changes or deletes one.

### 40.1 Route

| Method | Path | Roles | Does |
|---|---|---|---|
| GET | `/?limit=1-200&offset=&kind=&from=&to=&record=&actor=&recordType=` | admin | 200 `{ items: AuditEntry[], total, limit, offset }`, newest first (ties: the later-stored first); 400 bad query (unknown `kind` or `recordType`, a `from` or `to` that is not an ISO 8601 date-time with an offset or `Z`, `from` after `to`, a `record` or `actor` that is empty or over 200 characters); 403 other roles, and a bearer token of any owner or scope ("This action requires a signed-in session") |

`from` is inclusive, `to` exclusive; `record` keeps the entries whose `change.records` include it (Postgres:
`records @> array[record]`, served by the GIN index `audit_entries_records`); `actor` (Git Issue #171) keeps one
person's entries, by user id, a token's among them; `recordType` (Git Issue #171) one kind of record's. `AuditEntry` is `{ id, kind, outcome,
at, actor: { userId, email }, revision, rollbackOf, languages, manifests, reason, change, recordType, people }`; `change` is `{ via,
operation, path, records, status, tokenId, access }` for `change` entries and null for the other kinds. No spec named who reads audit data, so it is admins only; the project owner decided on 2026-12-19 that it is read by a signed-in person only, so the mount is session-only and an admin's MCP token is refused like on the other session-only routes. No other
method is routed (404). No MCP tool.

**People** (Git Issue #200): `people` is `{ userId, email }[]`, one for each of the entry's records that is a user's
id, in the records' order, and empty when none is (the other kinds of entry hold no records). It is looked up when the
page is read, with one `UsersRepository.findByIds` over the page's records (a removed person's row stays, so their id
still resolves), and never stored: the stored entry and the error log hold ids alone (section 40.3). Only the admins who
may read the log see it.

**Kind of record** (Git Issue #171, `audit-log.record-types.ts`): `recordTypeOf` works an entry's `recordType` out from
its kind and operation, so nothing is stored for it and entries from before are found too. `RECORD_TYPES` is the one
table; Postgres applies the same rules in SQL (`split_part` for the mount, `starts_with` for the tool).

| `recordType` | Kinds | REST mounts (`/api/…`) | MCP tools |
|---|---|---|---|
| `language` | | `languages` (with its apps) | `languages_*`, `language_apps_*` |
| `library` | | `phonemes`, `graphemes`, `syllables`, `words`, `sentences`, `library`, `ui-texts` | `library_*` |
| `app` | | `apps` (with schemas and documents) | `apps_*`, `app_contents_*` |
| `engine` | | `engines`, `engine-slugs`, `core-slugs` | `engines_*`, `engine_slugs_*`, `core_slugs_*` |
| `content-item` | | `content-items` | `content_items_*` |
| `manifest` | `promote`, `demote` | `game-manifests`, `manifests` | |
| `group` | | `groups` | |
| `review-assignment` | | `review-assignments` | `review_assignments_*` |
| `requirements` | | `requirements` | `requirements_*` |
| `publish` | `publish`, `rollback` | `publishing` | |
| `user` | | `users` | |
| `token` | | `mcp-tokens` | |

It is null when no row fits (a route or tool since removed). A new mount or tool prefix that records changes adds itself
here: `audit-log.coverage.feature` fails until it does. Known limit: `actor` and `recordType` have no index of their own.

### 40.2 The `record` port

- `auditLogModule({ repository, logger })` returns `{ router, recorder }`; `buildCms` gives `recorder` to the
  revisions service (`audit`) and, through `onStateChange`, to the manifests service (section 39.6). `recorder.record(input)` takes `{ kind, outcome, at, actor: { userId, email }, revision,
  rollbackOf, languages, manifests, reason }` and adds a random UUID as `id`.
- It is called after the action's own outcome is recorded, and never throws. It tries `append` up to 3 times
  (`RECORD_ATTEMPTS`; an append of an id already stored keeps the first, so a write that succeeded but answered an
  error is not doubled), waiting 200 ms after the first failure and 1 s after the second (the wait is an injected
  `delay`, so tests do not wait). After the third failure it logs `audit entry not recorded` at error level with `entry` (every
  field, `at` as ISO) and `err` (`errorFields`, no stack; a database error's message is left out), and resolves. The
  revision row still holds who, when and the outcome.
- What the log does not promise (found by the independent review of Git Issue #63, and decided: best effort with the
  error-log fallback). The entry is written before the publish answers, so a slow audit store delays the answer by
  the tries and their waits (about 1.2 s of waiting at most, plus the store's own time). An entry can be lost: when the
  process dies between the revision being recorded and the entry being appended, nothing holds it but the revision
  row; and when all three tries fail, it exists only in the error log line `audit entry not recorded`. An alert on
  that log line belongs to the infra repo and is not built here; `docs/deploy.md` ("Lines to alert on", Git Issue #171)
  says what to match.
- A bearer token refused on publish, rollback, promote or move back is answered 403 without waiting for its entry: the
  router starts the record and does not await it (the recorder never throws), so a slow or hung audit store cannot
  hold the refusal.
- Known limits (Git Issue #63): a valid token looping on publish (or on promote or move back) is limited only by the general `/api` limiter (300
  requests a minute), so it could write up to 300 `refused` entries a minute into an append-only table; a stricter
  limit or de-duplication is left for a later issue.
- `outcome` is `succeeded`, `failed` (the action was tried or reached the service and stopped) or `refused` (a guard
  stopped it before it began: a bearer token on publish, rollback, promote or move back, reason `TOKEN_NOT_ALLOWED`;
  for promote and move back also when the service refused it with a 4xx, such as `CROSS_CHECK_FAILED` or
  `MANIFEST_NOT_IN_QA`).
- An entry holds no token, request body, generated file, error `details` or storage error text.
- For Git Issue #122: `promote` (Development to QA) and `demote` (QA to Development) are already allowed kinds; a call
  passes `revision: null`, `rollbackOf: null`, `languages: [<langCode>]` and `manifests: [{ langCode, manifestId,
  version }]`.

### 40.3 Change entries (Git Issue #118)

Every write that stores something is one `change` entry, recorded once per request at two seams every write passes,
so a new route or tool is recorded without feature code.

- **Port**: `auditLogModule` also returns `changes` (`AuditChangeRecorder`): `recordChange({ at, actor, via,
  operation, path, records, status, tokenId, access })` stores kind `change`, outcome `succeeded`, `revision`/`rollbackOf` null
  and `languages`/`manifests` empty, with `record`'s three tries and error-log fallback (one `store` for both; never
  throws). Each try gives up after `RECORD_TRY_TIMEOUT_MS` (2 s) and counts as failed, so a hung store holds a write's
  answer at most 3 × 2 s plus the 0.2 s and 1 s waits, 7.2 s, before the entry goes to the error log (`append` keeps one
  row per id, so a try that finishes late is not stored twice).
- **REST** (`recordChanges` in `audit-log.changes.ts`): `createAppWithCms` puts it after the guards of every mount
  whose access records changes (`recordsChanges(access)` in `src/app.ts`: `signed-in` and `session`; not `public`, and
  not `token`, which is MCP). For POST, PUT, PATCH and DELETE it wraps `res.end`: when the status is 2xx, the route
  matched and its operation is not in `NOT_RECORDED`, the end waits for `recordChange` and then sends the answer. The
  entry holds the caller (`currentUser`: the person, or a bearer token's owner), `via` (`session` or `bearer`, from the
  credential), `operation` (`<METHOD> <mount path><route path>` with `{param}`s, the contract's name for it), `path`
  (the request path without its query, at most 2048 characters), `records` (the path parameters' values, then the last
  segment of a 201's `Location`, left out when it cannot be decoded and for a preview's, `/api/previews/<token>/`, whose
  token is a live capability; Git Issue #57), `status` and `tokenId` (a bearer token's id,
  `CurrentUser.tokenId`, never its value; null for a session). Reads, 4xx and 5xx answers and unmatched routes add
  nothing. A path mounted more than once (`/api/languages`, three mounts) is wrapped by the first mount only
  (`res.locals`), so a request is one entry. While the answer is held, a second answer (a handler that answered and
  then threw, and the error handler's 500) is dropped and nothing changes the held status or headers.
- **Stored only sometimes** (merge-up with #55): a write listed in `RECORDED_WHEN_STORED` (`POST
  /api/apps/{id}/contents/{contentId}/language-version`, and since Git Issue #65 a group's `PATCH /api/groups/{id}` and
  `PUT /api/groups/{id}/manifests/{manifestId}`, which may change nothing) or `RECORDED_WHEN_STORED_TOOLS` (`app_contents_copy_to_language`)
  is not recorded when its handler marks that nothing was stored (`markNothingStored(res)` from
  `src/shared/http/stored.ts`, or the tool context's `nothingStored()`, which reaches `onWrite` as `nothingStored`): a
  dry run, or references missing or needing a choice (200). A stored draft (201) is one entry whose records also hold
  the new document and its draft (`addStoredRecords(res, ids)`; the tool reports `draftId`). The mark counts only for a
  listed write, so another write that sets it is still recorded; `audit-log.coverage.feature` checks every listed
  operation is a documented write on a recording mount and every listed tool a registered write tool, each with its
  reason.
- **People**: for `POST /api/users`, `PATCH` and `DELETE /api/users/{email}` (`BY_EMAIL`) the entry keeps the
  contract's path (`/api/users/{email}`) and, as the record, the id of the row the write stored, which the route gives
  (`addStoredRecords`; users keep their id, spec 037); the entry never holds another person's email (the read names
  them, section 40.1).
- **Access** (Git Issue #178): `access` is `{ before, after }`, each `{ role, reviewLanguages }`, when the change gave or
  took a role or review languages, else null (another write, a user's note or auto-add target, the same values, the
  languages in another order, and entries from before). `before` is null for a person added or added back: they had no
  access. `after` is null for a person removed. The users service builds it from the stored rows (`UsersRepository.update`
  answers the row it replaced, read under the write's own lock, and the row it stored; `deactivate` the row it closed), never from the request, without the note or email; the route
  hands it over with `markAccessChange(res, change)` (`src/shared/http/stored.ts`) and `recordChanges` puts it on the
  entry. It is not in `records`, which `?record=` searches. A refused change of a user is no entry, like any other
  refused change.
- **MCP** (`toolChangeRecorder` in `audit-log.service.ts`, the registry's `onWrite`, section 28.3): a write tool call
  that succeeded and reported ids is an entry `via: mcp`, `operation` the tool's name, `records` the ids, `tokenId` the
  calling token's id, `path` and `status` null. A check-only tool (`NOT_RECORDED_TOOLS`) and a call that touched nothing (a dry run, an apply that
  changed nothing) add nothing.
- **Not recorded** (`audit-log.coverage.ts`, each with its reason): `POST /api/revisions`, its rollback and the
  manifests' promotion and demotion (their own entries); the checks that store nothing (`POST
  /api/manifests/validation`, `/api/apps/{id}/schema/check`, a document's `resolve` and `versions/prepare`, the
  requirements dry runs, `/api/ui-texts/import/preview`; the tools `apps_check_schema`, `app_contents_resolve`,
  `app_contents_prepare_version`, `requirements_dry_run`); the public and token mounts' writes (sign-in and out, the
  OAuth endpoints, `POST /api/mcp`). `audit-log.coverage.feature` fails when a documented write on a mount that records
  nothing is not listed, or a listed operation or tool does not exist.
- An entry holds no request body, token or file. Records are untyped ids: a language code or slug that is a path
  parameter also finds the changes under it (a language's apps) in a record's history.
- Known limits: the entry is written after the change and before the answer, not in the change's transaction (#63's
  best effort), so in rare cases a change exists without its entry (then the error log holds it); a 2xx answer that
  stored nothing (an update to the same values) is still an entry; a slow audit store delays every write's answer, by
  at most 7.2 s; a bulk write records only its path's ids, not each record it changed; deleting a language
  takes it from its reviewers as part of that one change, whose entry names the language and those reviewers' user ids in
  `records`, so it is in each one's history, but holds no `access` (Git Issue #178); an entry's `at` is
  the time of the answer, not of the write, so two close changes to one person can list out of order, while their `before`
  and `after` still chain (Git Issue #178).

## 41. Reviewer reads (R-59)

Folder `src/features/review` (Git Issue #61, `specs/061-reviewer-roles`). Mount `/api/review` (session,
`reviewers: true`). A read model: no table and no write route. Staff are refused; they have the full pages.

| Method | Path | Role | Success | Errors |
|---|---|---|---|---|
| GET | `/languages` | both | 200 `[{ code, displayName }]`, the reviewer's languages | 401, 403 |
| GET | `/assets?language=&type=&limit=&offset=` | `asset-reviewer` | 200 `{ items, total, limit, offset }` by text; `type` is `grapheme`, `word`, `syllable` or `sentence`; `limit` 1 to 200 (default 50) | 400, 401, 403 |
| GET | `/games?language=` | `game-reviewer` | 200 `[{ appKey, title, packs: [{ kind, version }] }]`, the live revision's games, in list order | 400, 401, 403 |

- A reviewer's languages are `users.review_languages`, read at every request. Any other language is 403 "You do not
  review this language", whether or not the CMS has it.
- An asset is `type`, `id`, `text`, `imageUrl` (letters) and `recordings` (`label`, `audioUrl`): one for a word, syllable
  or sentence, one per sound for a letter. It is built from the public projections games get, so its addresses are the
  public ones, and it never carries which games use the asset, staff emails or drafts. An item deleted between the list
  and its projection is left out.
- Games are read from what is live (product owner, 28 Dec 2026: published games only): the live revision's stored file
  `static/v2/languages/<code>.json` (section 25), parsed with a Zod schema, never today's manifest. An edit to a
  manifest shows after the next Publish, a manifest only in QA not at all, and a rollback shows the restored games. The
  file names packs by id; `version` is looked up, and a game with a pack the CMS no longer has is left out whole. The list
  is empty when nothing is live for the language or the language is no longer `active`. A stored file that cannot be read
  is a 500, not an empty list.
- Not built: phonemes and UI text, starting a game (creating a preview is a write, closed to reviewers; a preview's
  address sent by a staff member needs no sign-in), review states (Git Issue #40), assignments and checklists (#62).
- Ports (wired in `src/app.ts`): `languagesOf`, `languages`, `assetPage` (the library's list), `project`
  (`referenceProjector`), `isActive`, `liveLanguageFile` (the revisions service, as Home reads it), `packVersion`.

## 42. Recording worklist (R-63)

Folder `src/features/recording-worklist` (Git Issue #41, roadmap F5, `specs/173-recording-worklist`). Mount
`/api/languages` (signed-in). A read model: no table and no write route.

| Method | Path | Role | Success | Errors |
|---|---|---|---|---|
| GET | `/:code/worklist?type=&neededBy=&limit=&offset=` | any staff role | 200 `{ languageCode, counts, games, toCreate, items, total, limit, offset }`; `type` is `grapheme`, `syllable`, `word` or `sentence`; `limit` 1 to 200 (default 50) | 400, 401, 403 (a reviewer), 404 'Unknown language "x"' |

- **Items**: what the language's library still lacks a recording of (`toRecord()`, section 14.2), read live at each
  request. A letter carries its unrecorded `sounds`, each one recording to upload (none for a letter with no sound yet).
- **Games**: the entries of the language's app list that are switched on (state `on`), publishable or not, since a game
  that cannot be published yet is the one still waiting. Each is checked against its requirements (section 22's
  `checkMany`, on the library already opened). `short` sums, over its rules, how many more items must pass (an upper
  bound when rules overlap; 0 when every rule is met). `toRecord` counts the listed items the game needs; `notInLibrary` sums,
  over its rules, how many items a rule asks for beyond the library items that match its type and filter: an upper bound,
  as one new item can count for several rules. A check that
  cannot run is `check-failed` with its `message`, and the rest is answered.
- **`toCreate`** (`specs/191-worklist-placeholders`): what those rules ask for beyond the matching items, where a new item can
  help, as lines `{ type, upTo, tag, maxTextLength, neededBy }`. The same need (type, tag and longest text) of several rules or
  games is one line, with the largest number and every game, as one new item serves them all; `maxTextLength` is the rule's,
  also when it only warns. An item that fails a blocking `maxTextLength` is taken off `matching`, as a new one can stand in for it;
  with `allMustPass` it is not, as it has to be shortened. No line for a rule about phonemes, nor for one with `usedBy` `any` or an app id, as nothing uses
  a new item yet: `notInLibrary` still counts both. By type, tag, then longest text; `type` and `neededBy` narrow the lines, the
  page does not, and `counts` and `total` leave them out. A line is worked out at each read: it has no id, nothing stores it, and
  no check, asset set or published file knows it. The item is created with its own route (`POST /api/words`, …, sections 13 and
  14, admins and users); the next read asks for one fewer and lists the item, which has no recording.
- **`neededBy`** of an item: the games with a rule that is short (`short > 0`) and names it as failing `audioRequired` as `blocking`
  (one that only warns passes the item without a recording). A
  rule already met needs no more recordings, whatever items still fail it (its status is `warnings`). An item that
  also fails that rule's `maxTextLength` as `blocking` is left out, as no recording can make it pass; one that also fails
  `maxStones` is kept, as splitting the word can still fix it. A phoneme has no recording of its
  own, so a game that fails one needs the letters whose unrecorded sounds use it. Letters that share
  such a sound all count in `toRecord`, though one recording settles the phoneme: an upper bound there too.
- **Order**: items some game needs, then the others; in each, letters, syllables, words, sentences; then text (the shared
  collation), then id. `counts` and `games` describe the whole worklist; `total` counts the items that match the filter.
  `neededBy=any` keeps what some game needs, an `appId` what that game needs; an `appId` that is not one of `games` is
  400 on `neededBy`. A page is of the list as it is at that read: a client that uploads reads again from offset 0, or it
  skips the items that moved up.
- **Upload**: through the item's own audio route (`PUT /api/words/:id/audio`, `/api/syllables/:id/audio`,
  `/api/sentences/:id/audio`, `/api/graphemes/:id/sounds/:soundId/audio`, with a `note`), under those routes' rules. What the web app records in the browser comes the same way, as `audio/webm` or
  `audio/ogg` (13; MP4, all that Safari before 18.4 records, stays 415). A
  person's upload takes the item off the list at the next read; a token's is a draft (R-58), so its item stays, with
  `pendingDraft`, until a person accepts it. Only a waiting recording counts, not a picture: `pendingDraft` is on the item,
  or, for a letter (where the item's is null), on each unrecorded sound.
- **MCP**: `recording_worklist_get` (read) answers what the route answers, at most 100 items a page.
- Ports (wired in `src/app.ts`): `languageExists`, `apps.build`, `library.open`, `checkMany`.

## 43. Groups (R-64)

Folder `src/features/groups` (Git Issue #65, `specs/065-group-access`, slice 1). Mount `/api/groups` (signed-in). A
group is a named audience with a permanent code, and for each language at most one manifest (section 39). **Nothing
published reads groups**: a Publish writes the same files with groups as without them. The files of a group
(`static/v2/groups/…`) and a lock on a study's manifest are slice 2.

| Method | Path | Roles | Does |
|---|---|---|---|
| GET | `/?status=&manifestId=` | any | `{ items: Group[] }`: open groups first, then by name, then the first made; `manifestId` keeps the groups that list that manifest |
| GET | `/:id` | any | One group |
| POST | `/` | editor, session only | Creates an open group `{ code, name, description? }` at version 1; 201 with `Location` |
| PATCH | `/:id` | editor, session only | `{ name?, description?, status?, expectedVersion? }`: renames, describes, closes or reopens; the code is refused as an unknown field |
| PUT | `/:id/manifests/:manifestId` | editor, session only | Gives the group the manifest for the manifest's language, in place of the one it had; body none, `{}` or `{ expectedVersion }` |
| DELETE | `/:id/manifests/:manifestId?expectedVersion=` | editor, session only | Takes it away; 200 with the group (the editor needs the new version) |

- `Group` is `{ id, code, name, description, status, version, manifests, createdAt, createdBy, updatedAt, updatedBy }`;
  each of `manifests`, by language, is `{ langCode, manifestId, name, purpose, state, version, givenAt, givenBy }`, with
  the manifest's name, purpose, state and version read as they are now.
- `code`: 3 to 32 lower-case letters, digits and single hyphens between them. `name`: trimmed, 1 to 200 characters; two
  groups may share one. `description`: at most 2000. Groups hold no member, device or phone number (R-43); the screen
  asks editors not to write people's names.
- A write that changes something raises the version by one and stamps who and when. One that changes nothing (the same
  name, a manifest the group already has) answers 200 at the same version and is no audit entry (`markNothingStored`,
  section 40.3). An entry's records are the group and the manifest given or taken away, and the one it replaced
  (`addStoredRecords`).
- `expectedVersion` is checked before the group's status. A request that would change nothing is 200 on a closed group
  too, and taking away a manifest the group does not list is 404; any other change of a closed group is refused but a
  reopen (a rename in the same request is applied with it).
- Any state of a manifest may be given (the state decides what ships), and any status of its language.
- Repository: `GroupsRepository` (`findAll`, `findById`, `insert`, `write`, `deleteByLanguage`), a mock and Postgres. On
  Postgres `write` locks the group's row, and then the manifest it newly lists; one already gone is 404 and nothing is
  stored. Deleting a language takes its rows out of every group in the delete's transaction (section 12.2), which raises
  no group's version. The delete's audit entry names those groups in its `records`, so a group's history explains a
  manifest that is gone.
- No MCP tool and no fixtures. The content copy moves both tables (section 33.1).

| Status | Code | When |
|---|---|---|
| 409 | `GROUP_CODE_TAKEN` | Creating with a code any group has, open or closed |
| 409 | `GROUP_CHANGED` | `expectedVersion` is not the current version (`details.version`) |
| 409 | `GROUP_CLOSED` | Any change of a closed group but reopening it |
| 422 | `LANGUAGE_PURPOSE` | Giving a language manifest: a group gets normal content by listing nothing |
| 404 | `NOT_FOUND` | An unknown group or manifest, or taking away a manifest the group does not list |

## 44. Review assignments (R-65)

Folder `src/features/review-assignments` (Git Issue #62, `specs/062-review-assignments` and `specs/197-review-assignments-slice2`). Mount
`/api/review-assignments` (signed-in). An assignment asks one person to review a range of one type of a language's assets
by a date. Its checks are fixed when it is made; an answer of Yes or Problem adds an entry to the asset's review history
(section 14.2, R-61), so there is one review state, not two. Nothing served or published reads assignments.

**Off until the review flow is on.** While `REVIEWERS_ENABLED` is off (the default) the feature does not exist for anyone:

- The mount stays in the mount table with `enabled: false`, as MCP's does, and answers 404 `NOT_FOUND` to every method and
  path before any guard, so signed in or not, by session or token, the answer is the one of a path that does not exist,
  its message naming the path the same way (Git Issue #200).
- The three MCP tools are not registered: `tools/list` leaves them out and a call is refused like any unknown name.
- `permissions.canUseReviewAssignments` (section 9.2) is false; the web shows its menu item and pages by it.
- The tables of migration 0049 and what they hold stay, a deleted language still takes its assignments with it, and the
  review states of section 14.2 work as before.

The contract is the same in both states: `docs/openapi.yaml` lists the operations and each one's 404 says it is also the
answer while the setting is off. `contract.feature` checks that the mount has the documented routes with the setting on and
off, and that it is served only when on. `docs/mcp-tools.md` describes all 76 tools and gives the 73 of the off state;
`mcp.contract.feature` builds the app both ways, checks both numbers and that only these three tools are missing. The
tests' app has the setting on, so every other scenario of this section runs against the feature.

| Method | Path | Roles | Does |
|---|---|---|---|
| GET | `/?language=&reviewer=&state=&limit=&offset=` | any | `{ items, total, limit, offset }`; `reviewer` is a user id or `me`, only `me` for who gets no names (403); `limit` 1 to 200, default 50 |
| GET | `/reviewers` | editor, session only | `[{ id, email }]`: the active admins and editors, who can be assigned |
| POST | `/` | editor | `{ language, selection: { type, review?, from, to }, checklist, reviewerId, dueOn, title? }`; 201 `{ assignment, leftOut }` with `Location` |
| GET | `/:id` | any | The assignment with its `items`, not paged (at most 500) |
| PATCH | `/:id` | editor, session only | `{ title?, dueOn?, reviewerId?, cancelled?: true }`, at least one; 409 for cancelling one that is done |
| GET | `/:id/items/:assetId` | any | One asset as it is now: text, gloss, picture, `contentMarker`, `changedSince`, the recordings it serves (each with its own `changedSince`), and its checks |
| PUT | `/:id/checks/:checkId/answer` | editor, session only, the reviewer | `{ verdict, comment?, contentMarker?, audioVersionId? }`; 200 with the assignment |

- `reviewer` (`{ id, email, canReview }`), `createdBy` and a check's `answeredBy` (an email) are null for a caller who is not an editor, and for an `upload`
  token. `canReview` is false once the person was removed or is no longer an editor.
- Selection: `type` is a type that is recorded (`grapheme`, `syllable`, `word`, `sentence`); `from` and `to` count from 1 in
  the library list's order (by text) after the `review` filter, both included, at most 500 assets. `review` is one of R-61's
  states, which holds the assets that changed since too, or `changed`, only those (the library list's own filter, section 14.2). A `to` past the end stops
  at the end; a selection that matches nothing, or leaves nothing to ask about, is 400.
- Checklist: `text` asks about each asset's text, `audio` about each recording it serves (a letter's sounds one by one),
  `text-audio` about both. An asset without a recording is asked about its text only; with `audio` it is left out and
  counted in `leftOut`.
- The reviewer must be an active admin or editor and `dueOn` (`YYYY-MM-DD`) not before today in UTC, when made and when
  changed to another value (400). A title left out or blank is made: `Swahili words 1–200`.
- State, worked out at each read: `cancelled`; `done` when every check is answered; `overdue` when it is not and the due
  day has ended in UTC; else `open`. The list puts what needs work first: overdue and open by due date (then the first made), then
  done, then cancelled, the newest first. `progress` counts assets: `items`, `done`, `problems`. An asset with one of its
  checks open is not done, whatever the others hold; each check is answered on its own and kept.
- `changedSince` on an item is the asset's `review.changedSince` (section 14.2), and on a recording that of its own review:
  true until someone reviews it on the content it has now, here or in the library. It is not in the assignment's `items`.
- Answers: `ok` sets `nativeReviewed`, `problem` sets `problemFound`, on the asset or on the recording version, in the
  reviewer's name; `skipped` sets nothing. `problem` and `skipped` need a comment (400). `contentMarker`, and
  `audioVersionId` for a recording, are required unless skipped (a skip may name the recording, which is checked too); when the content or the served recording is another one
  now, or the asset was deleted, the answer is 409 `REVIEW_CONTENT_CHANGED`, saying which, and nothing is stored. A check may
  be answered again; the same answer again from the same person, while the state it set still stands, stores nothing. One that set a state cannot become `skipped` (409).
- Two copies of one answer at the same moment add one entry: `answer` gets the check's `answeredAt` as the service read it
  (`seenAt`) and, holding the assignment, reports `repeated` when an equal answer was stored since. The unit is undone and
  the answer is looked at again from the start, as one sent twice.
- The review entry and the answer are written in one unit of work: `ReviewsService.prepare` reads and checks before the
  unit opens, `store` and the repository's `answer` write inside it. `answer` locks the assignment's row and checks the
  reviewer and the cancellation again, so a change that lands first refuses the answer and the entry goes too.
- A cancelled assignment takes no change and no answer (409 `CONFLICT`) and cannot be reopened. One that is done cannot be
  cancelled (409 `CONFLICT`, and nothing else of that request is stored; a due date or reviewer that is not valid is a 400 before that): `update` counts its open checks holding its row, so
  the last answer and a cancel run one after the other. Its other changes stay possible. There is no delete.
  Deleting a language deletes its assignments in the delete's transaction (section 12.2).
- Audit (section 40.3): each write is an entry with the assignment's id; an answer's also names the check, the asset and the
  recording version (`addStoredRecords`).
- MCP, when the setting is on: `review_assignments_create`, `_list` and `_get` (section 28.5). The create names the reviewer by email; no tool
  lists who can be assigned, changes, cancels or answers.

## 37. Change log

- 2026-12-07 — george dzavashvili — First draft, describing the code on `main` at `934e6fe`.
- 2026-12-10 — Bernhard Cena — UI text (Git Issue #43): section 14.3, `/api/ui-texts`, table `ui_texts`, the tool
  `library_list_ui_text_to_translate` (54 tools), migration `0033_ui_texts`.
- 2026-12-11 — George Dzavashvili — Tokens can't change app-facing content without Publish (Git Issue #83): rebuild requests, version delete, superseded removal and preview creation are session-only; new section 6.3.1 lists what a token can still change.
- 2026-12-11 — George Dzavashvili — MCP publish status (issue #85): the read tool `revisions_get_status` (55 tools),
  section 25.5 and 28.
- 2026-12-11 — George Dzavashvili — Git Issue #74: section 34.1 describes the boot check of the built server in the `gates` job, and section 36 gives `register-library`, `backfill-packs` and `GET /api/publishing/changes` their requirements and says why `db:seed:ftm` needs none.
- 2026-12-11 — George Dzavashvili — Section 30: the third developer spec document `parent-app-contract`, its sample
  files and their drift scenario; section 32 points the Curious Reader app to it (GitHub issue #87).
- 2026-12-11 — George Dzavashvili — Security and consistency fixes (Git Issue #68): the `Origin` check on signed-in changes (sections 6.1, 6.3, 6.7); languages, engines, slugs and apps sort with the root collation (sections 3.1, 12, 15, 19).
- 2026-12-11 — George Dzavashvili — Content copy (Git Issue #84): `copy-export`, `copy-load` and `copy-verify` in
  section 33, new section 33.1, exit code 8, notes in sections 35 and 36.
- 2026-12-11 — George Dzavashvili — MCP publish status QA (issue #85): section 25.5, a deleted language that is still
  live is answered by code.
- 2026-12-11 — George Dzavashvili — Session and token expiry (Git Issue #70): sessions end 14 days after their last use and renew hourly with a 14-day cookie (sections 6.1, 9.2); tokens end 90 days after creation, the hash is unique and `upload` is described (section 11.2); snapshot authors by token permission (section 14.2); migration `0034_session-token-expiry` (sections 8.2, 33).
- 2026-12-11 — George Dzavashvili — MCP game gaps (issue #86): the read tool `requirements_list_missing` (56 tools),
  sections 20.2 and 28.
- 2026-12-11 — Bernhard Cena — Requirements rules (Git Issue #72): sections 20.1 and 20.2 (reading a list or a version
  and activating one now name an unknown engine or book, like the other requirements routes) and 22 (what gameplay
  documents add to a language's asset set). No new route, table or tool.
- 2026-12-14 — George Dzavashvili — Git Issue #38: section 34.1 says pull requests into `develop` run the same four checks as those into `main`, that the checks are required on `main` only, and that nothing is published or deployed from `develop`.
- 2026-12-14 — George Dzavashvili — Git Issue #38 (review of #101): section 34.1 no longer says the checks are required on `main` by branch protection; it says they must be green before a merge into `main` or `develop` and that GitHub enforces this on neither branch today.
- 2026-12-14 — George Dzavashvili — Review fixes for the work merged on 11 December (Git Issues #68, #70, #74, #83, #84, #85, #86): the `Origin` check compares the scheme and, without an `Origin`, accepts only a `Sec-Fetch-Site` of `same-origin` or `none` (sections 6.1, 6.3, 6.7); public mounts other than `/api/me` do not renew the session (6.1, 9.2); snapshot authors on MCP only for an editor's `edit` token (14.2); uploads and rebuild requests recorded as open token-write decisions (6.3.1); the copy's open findings, check order and requirement lists (33.1); a listen error closes the database and exits 1, and the boot check requires a running server and bounds its stop (5.1, 34.1); `revisions_get_status` caps (its warnings included) and wording (25.5); `requirements_list_missing` without the #72 caveat, with `app`, `allMustPass` and `missingAudio` described (20.2); session and token expiry leave the not-built list (35).
- 2026-12-14 — George Dzavashvili — Content copy review fixes (Git Issue #105): section 33.1 moves the requirement lists (27 moved tables, 12 left behind), describes bundle v2 with stores, API base and row digests, the UTC read snapshot, the API base rewrite of resolved gameplay URLs, the store checks (exit 5), the files written before and outside the row transaction, the unknown-commit check and the verify's `contents DIFFER`.
- 2026-12-14 — George Dzavashvili — Content copy, review of pull request #106 (Git Issue #105): section 33.1 finds the API's URLs in every document version by comparing `resolved` with `data` under `<base>/api/`, requires `--api-base` on a marked target and refuses the source's base there (exit 5), refuses `local` stores for stores the source kept in GCS, compares a present file's content type and Cache-Control, reads the export's head and marker inside its snapshot, and gives the runbook's verify order; section 33's `copy-load` row says what it refuses.
- 2026-12-14 — Bernhard Cena — Small API inconsistencies (Git Issue #73): a language's `status` defaults to `draft`
  (section 8.2; migration `0035_language-status-draft`, section 33); both sign-ins answer 201 with `Location`
  (section 9.1); a slug is cut before its trailing `-` is dropped (section 14.2); an app's schema fetch time follows
  the version in force (sections 8.2, 19). No new route, table or tool.
- 2026-12-15 — George Dzavashvili — Content copy review nits after pull request #106 (Git Issue #105, `specs/106-content-copy-nits`): section 33.1 gives the load's checks in the order the code runs them, compares Cache-Control on every driver but `local` with a missing value as none, refuses an `--api-base` that is not the target's `PUBLIC_API_BASE` (exit 5), and lists typed links under the source's base as export warnings, which section 33's exit codes and its `copy-export` and `copy-load` rows also say; the trace targets cite PRD v0.13 and TESTSPEC v0.18.
- 2026-12-15 — George Dzavashvili — Merge of `develop` (`33899d2`, the API inconsistencies of Git Issue #73) into the content copy review nits branch (Git Issue #105): both sides' changes kept (sections 8.2, 9.1, 14.2, 19 and 33 from #73; sections 33 and 33.1 from the review nits); v0.17, one above both sides' v0.16; the trace targets cite PRD v0.14 and TESTSPEC v0.19.
- 2026-12-15 — George Dzavashvili — Content copy, review of pull request #108 (Git Issue #105): section 33.1 compares API bases as URLs (scheme, host and default port normalised) in the `PUBLIC_API_BASE` check and the source-base refusal, says why the rewrite's prefix match stays exact, counts the typed link warnings on the export's last line and names what the scan does not cover, and adds to the load order the settings check (exit 1) and the bundle without a source API base (exit 1) before exit 2; the trace targets cite TESTSPEC v0.20.
- 2026-12-15 — George Dzavashvili — Content copy, second review of pull request #108 (Git Issue #105): section 33.1 writes and expects `PUBLIC_API_BASE`'s own spelling when it is set, refuses an `--api-base` with a user name or password without it (exit 2), refuses the source's base under either scheme, and gives the load order's API base checks as 5, 2, 5, 1, 2; the trace targets cite TESTSPEC v0.21.
- 2026-12-15 — George Dzavashvili — Content copy, third review of pull request #108 (Git Issue #105): section 4's `PUBLIC_API_BASE` row and section 33.1 refuse a query, a fragment, a user name or password in `PUBLIC_API_BASE` and `--api-base` (exit 2, credentials never shown), and the load order's API base checks are 2, 5, 5, 1, 2; the trace targets cite TESTSPEC v0.22.
- 2026-12-15 — Bernhard Cena — Writes that finish or fail cleanly (Git Issue #71): removal answers 204 when its
  clean-up fails (10.2); an update with nothing to change asks for no rebuild (12.2); the forced version delete answers
  its own `publicFilesKept` (16.1); the app PATCH with `schema` writes both or neither, and a document PATCH checks
  before it adopts (19.3); 503 `PUBLISH_NOT_RECORDED` when a written publish cannot be recorded (25.1, 25.2). No new
  route, table or tool.
- 2026-12-16 — George Dzavashvili — MCP tool count (Git Issue #113): section 28.2 says an upload token, or an edit token owned by a contributor, sees 28 tools (26 read, 2 upload), matching the 56 tools of section 28.5, instead of 27 (25 read); v0.22 after merging `develop` (v0.21, Git Issue #71), and the trace targets cite PRD v0.15 and TESTSPEC v0.24.
- 2026-12-16 — Bernhard Cena — Error codes in the contract (Git Issue #110): the `Error` schema's code enum lists all
  44 codes the API sends, and the contract test checks it both ways against the source (6.2, 7.2); 7.2 names the
  generic code each status of other middleware's errors gets. No route, table or behaviour changes.
- 2026-12-16 — Bernhard Cena — Review of the error codes change (Git Issue #110): 7.2 says a code is written as a
  string where its error is built, because the contract test does not see a code passed through a variable.
- 2026-12-16 — Bernhard Cena — Review of the error codes change (Git Issue #110): 7.2 says the enum also lists the
  generic codes of the paragraph above its table.
- 2026-12-16 — Bernhard Cena — Review of the error codes change (Git Issue #110): 7.2 says which 400s of other
  middleware are `MALFORMED_BODY` (no type, or raised while reading the body) and which `BAD_REQUEST`.
- 2026-12-16 — Bernhard Cena — Review of the error codes change (Git Issue #110): the trace targets cite PRD v0.15.
- 2026-12-16 — Bernhard Cena — Merge of `develop` (`f0b09a8`, the MCP tool count of Git Issue #113) into the error
  codes branch (Git Issue #110): both sides' changes kept (28.2's 28 tools; 6.2's and 7.2's error codes); v0.23, one
  above both sides' v0.22; the trace targets cite PRD v0.16 and TESTSPEC v0.25.
- 2026-12-16 — George Dzavashvili — Home page summary (Git Issue #111, `specs/111-home-summary`): new section 38 for `GET /api/home/summary` (feature `home`, R-51), its mount row in 6.2 and the feature folder list in 3.2; trace targets PRD v0.16 and TESTSPEC v0.25.
- 2026-12-16 — George Dzavashvili — Merge of `develop` (Git Issue #110, error codes in the contract) into the Home page summary branch (Git Issue #111): both sides' changes kept (6.2's and 7.2's error codes; section 38 and the `/api/home` mount row); v0.24, one above both sides' v0.23; the trace targets cite PRD v0.17 and TESTSPEC v0.26.
- 2026-12-16 — George Dzavashvili — Review of the Home page summary (pull request #126, Git Issue #111): section 38 reads one language at a time, keeps a language that cannot be read out of the way (`failed`, `library` null, failed checks counted), turns only a preview's client error into `pendingError`, and says the stored revision JSON is read and only a per-language app count answered.
- 2026-12-16 — George Dzavashvili — A rollback that cannot be recorded (Git Issue #71, `specs/075-rollback-not-recorded`, from the review of #109): 25.2 step 7 says its `PUBLISH_NOT_RECORDED` advises rolling back to the same revision again, not publishing; trace target TESTSPEC v0.27.
- 2026-12-16 — George Dzavashvili — Users list with deactivated users (Git Issue #117, `specs/117-users-status`): section 10's `GET /api/users` takes `status=active|deactivated|all` (default `active`), and every `User` carries `status` and `deactivatedAt`; trace targets PRD v0.18 and TESTSPEC v0.27.
- 2026-12-16 — George Dzavashvili — Merge of `develop` (Git Issue #71, a rollback that cannot be recorded, pull request #127) into the deactivated users branch (Git Issue #117): both sides' changes kept (25.2 step 7's advice to roll back again; section 10's `status` filter and `User` fields); v0.26, one above both sides' v0.25; the trace targets cite PRD v0.18 and TESTSPEC v0.28.
- 2026-12-16 — George Dzavashvili — MCP admin tools (Git Issue #113, `specs/113-mcp-admin-tools`): 28.2 adds the `admin` level (an `edit` token whose owner is an admin, from the new `ownerRole`, read each call) and the unknown-name rule, 28.5 lists 67 tools with the eleven admin tools for schema apps, schema versions and requirement lists, 6.3.1 and 6.4 say what they reach and that REST is unchanged, and 19 and 20 name them; trace targets PRD v0.19 and TESTSPEC v0.29.
- 2026-12-17 — George Dzavashvili — Review of pull request #129 (Git Issue #113): 28.5 marks `apps_activate_schema_version` destructive and idempotent and `requirements_activate` idempotent, 28.4 says how the admin tools fit a `NOT_FOUND`'s next step to what was not found, and 6.4 says a deactivated owner's token is refused before any tool runs.
- 2026-12-17 — George Dzavashvili — Manifests in the API, pull request 1 (Git Issue #121, `specs/121-manifests-api`): new section 39 (`game-manifests`: tables, rules, routes, error codes, the start-up change-over, the two MCP read tools); tables `game_manifests`, `game_manifest_entries` and `revisions.manifests` in 8.2, migration `0036_game-manifests` in 33, the mount in 6.2, 56 error codes in 7.2, `pinned-version-missing` in 21.2, the language create and delete in 12.2, the start-up step in 5.1, 69 tools in 28.2 and 28.5 (with #113's 67 after merging `develop`), the copy leaving the new tables behind for now in 33.1; Publish does not read manifests yet; v0.28, one above `develop`'s v0.27 (#129); trace targets PRD v0.20 and TESTSPEC v0.30.
- 2026-12-17 — George Dzavashvili — Review of pull request #130 (Git Issue #121): section 39 adds the release gate (no release of `develop` to `main` between the two pull requests; the second rebuilds the untouched language manifests first), checks a manifest's games in one call that reads the library once (`checkApps`, `checkLimit`; 22 gains `checkMany`), refuses a game listed twice and tells the insert's unique keys apart, reads the language manifests in one query at start-up and keeps one another instance made, and names the edit-token question; still v0.28.
- 2026-12-17 — George Dzavashvili — Postgres tests in four shards (Git Issue #131, `specs/131-shard-test-db`): 34.1's `test-db` row becomes `test-db-shard` (four Jest shards, each with its own Postgres service, threshold off) and `test-db` (needs every shard, merges their coverage with `npm run test:db:merge-coverage` and applies the 80% threshold of `jest.db.config.ts`); trace target TESTSPEC v0.32.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (Git Issue #121, manifests in the API part 1, pull request #130) into the Postgres shards branch (Git Issue #131): both sides' changes kept (section 39 and its rows of #121; 34.1's `test-db-shard` and `test-db` of #131); v0.30, above `develop`'s v0.28; the trace targets cite PRD v0.20 and TESTSPEC v0.32.
- 2026-12-17 — George Dzavashvili — Review of pull request #135 (Git Issue #131): 34.1's `test-db` always runs, even in a cancelled run, and the shards keep their reports 3 days; the trace targets cite PRD v0.20 and TESTSPEC v0.32; still v0.30, which follows v0.28 because v0.29 is pull request #134's.
- 2026-12-17 — George Dzavashvili — Syllable and sentence references (Git Issue #114, `specs/114-reference-kinds`): section 19 adds the reference kinds `syllable` and `sentence` and the reserved definitions `cms-syllable` and `cms-sentence`, resolved through a projector the library owns; 14 adds their public audio routes, the projection and the `FOR SHARE` lock; 6 and 32 name the new public paths and the audio that reaches games at once; 22 puts referenced syllables and sentences in the asset set; no migration; v0.29 (v0.28 is taken by the work of #121).
- 2026-12-17 — George Dzavashvili — Review of pull request #134 (Git Issue #114): 14 says the reference-guard contract covers syllables and sentences on both data sources, 19 says the composed reference port refuses a kind outside `REFERENCE_KINDS` by name before asking either owner, and that `cms-public-defs.json` holds ftm-cms's four definitions plus this API's two; stays v0.29.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (`2517861`, Git Issue #121 part 1, pull request #130) into the syllable and sentence references branch (Git Issue #114): both sides' changes kept (section 39, migration `0036_game-manifests`, 69 tools and the rest of #121; sections 6, 14, 19, 22 and 32 of #114); the manifests code names pack kinds (`engine`, `core`, `lang`), not reference kinds, and its game checks (`checkMany`) leave the asset set's referenced types, syllables and sentences included, unchanged; stays v0.29, above `develop`'s v0.28; the trace targets cite PRD v0.21 (R-01…R-53) and TESTSPEC v0.31.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (`a779eb5`, Git Issue #131, Postgres tests in four shards, pull request #135) into the syllable and sentence references branch (Git Issue #114): both sides' changes kept (34.1's `test-db-shard` and `test-db` of #131; sections 6, 14, 19, 22 and 32 of #114); this branch's changes, written above as v0.29, now land as v0.33, because `develop` moved past them to v0.30 and v0.31 and v0.32 are held by other open work (#121 part 2); the trace targets cite PRD v0.21 (R-01…R-53) and TESTSPEC v0.35.
- 2026-12-17 — George Dzavashvili — Manifests in the API, pull request 2 (Git Issue #121): Publish, the preview, the language assets and the Apps tab read the language manifests (sections 21, 22, 24, 25, 39); the Apps tab and `language_apps_*` write them; revisions record their manifests and the preview warns after a rollback (25); `VERSION_IS_PINNED` and `pinnedBy` (16.3, 28.5); table `game_manifest_steps` and the one-time refresh of untouched language manifests (8.2, 33, 39.4); the copy moves the manifests (33.1); the release gate between the two pull requests is lifted.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (`63df276`, Git Issue #114, pull request #134) into Manifests in the API part 2 (Git Issue #121): both sides kept (section 19's reference kinds and #121's sections 8.2, 16, 21 to 25, 28.5, 33, 39); v0.34, one above `develop`'s v0.33, replacing the v0.31 this branch first took.
- 2026-12-17 — George Dzavashvili — Review of Manifests in the API part 2 (Git Issue #121, T050 to T056): a pin and the delete of its version are atomic (16.3, 39.2: `deleteUnpinned`, the pin writes' `for key share` locks); rolling forward after the previous image and which edits it publishes (39, 39.4); the Apps tab's separate writes and retitling an app not in the manifest (21.2); still v0.34.
- 2026-12-18 — George Dzavashvili — Manifests in the API, pull request 3 (Git Issue #121): section 30 records the developer documents' manifest model (`game-developer-spec` 2.3, `parent-app-contract` 1.2, samples unchanged) and section 39 points to them and to `docs/mcp-tools.md`; no behaviour change; v0.35.
- 2026-12-18 — George Dzavashvili — Review of Manifests in the API part 3 (Git Issue #121, T059): a game the Apps tab adds before its core has no core pin, which no upload fills, and stays out of Publish until an editor pins the core (21.2); the 422 `NO_BOOK_PACK` row is REST only (39); still v0.35.
- 2026-12-17 — George Dzavashvili — Section 34.5 describes the spec documents' numbers set at merge by script (Git Issue #137): change-log fragments in `docs/specs/changes/`, `npm run specs:stamp` and `npm run specs:check`, and section 34.1 adds the check to the `gates` job.
- 2026-12-17 — George Dzavashvili — Sections 34.1 and 34.5 add, after the review of the branch, the `--require-stamped` check on pull requests into main, section 42 fragments, the section tables' counts written by the stamp, only stamped documents changed, the branch's own fragments, the UTC date, tracked files only, and what still stays by hand.
- 2026-12-17 — George Dzavashvili — Section 34.5 adds, after the second review, the Gherkin synonyms and the singular heading the stamp counts, the message when git sees no repository from a worktree, and the fix-up branch for a fragment already on `develop`.
- 2026-12-18 — George Dzavashvili — CI is the one full test run (Git Issue #143, `specs/143-ci-one-full-run`): section 34.1 says the four checks are a branch's one full test run, its commits run fast mode, a red check is fixed one commit per failure, and `npm run test:db` runs locally only for a migration branch, the release check and full local mode.
- 2026-12-18 — George Dzavashvili — Review of CI is the one full test run (Git Issue #143, T009, T010): section 34.1 makes a change under `drizzle/` or to a `*.schema.ts` the trigger for the local `test:db`, and the agent stops and tells the person when a check stays red after two fix pushes or fails for flaky or infrastructure reasons.
- 2026-12-18 — George Dzavashvili — Merge of `develop` (`f05799b`, Git Issue #137, pull request 146) into the CI-is-the-one-full-run branch (Git Issue #143): both sides kept; this branch started under the old rule, so it adds no fragments, takes v0.37 above develop's stamped v0.36, and keeps every change-log line of both sides.
- 2026-12-19 — George Dzavashvili — Audit log for Publish and rollback (Git Issue #63): section 40 added (the `audit_entries` table, `GET /api/audit-log` for admins, session only, the `record` port that never throws, waits 200 ms then 1 s between its three tries, and what the log does not promise), the publish flow's audit step (a refused token included), the revisions service's `audit` dependency, migration 0038 and the content copy leaving the table behind.
- 2026-12-21 — Bernhard Cena — Input hardening (Git Issue #149): text holding U+0000 is refused with 400 `VALIDATION_ERROR` on every REST mount, as `VALIDATION` over MCP and in the OAuth endpoints' own error shapes (6.1, 7.2, 28.3, 29.2); a database error is logged by its name and codes only, never its message, detail or the query's parameters (6.8); a letter picture's first bytes must match its declared type, as audio's do (13.2).
- 2026-12-21 — Bernhard Cena — Review of the input hardening (Git Issue #149): a multipart text field or file name holding U+0000 is refused too, by `parseMultipart`, as uploads read their fields after the mount's check (6.1).
- 2026-12-21 — Bernhard Cena — Review of the input hardening (Git Issue #149): a session cookie whose decoded value holds U+0000 reads as no cookie, so `__session=%00` is anonymous instead of a 500 (9.2).
- 2026-12-21 — Bernhard Cena — Review of the input hardening (Git Issue #149): the start-up sync's warnings log an error as `errorFields` gives it, and section 6.8 names the lines that still log an error's message, none of which can quote a request value.
- 2026-12-21 — George Dzavashvili — Manifest states (Git Issue #122): new 39.6 (Development, QA and Production, promote with its cross-check, move back, the frozen QA state, Publish to Production, the QA location and its root, publicly readable and to be confirmed, the state-change port with the actor, the outcome and refused or failed moves, and its mapping to the audit log; Publish makes Production only the version it wrote and ships every QA language manifest; move back removes the QA file after its commit; a manifest in Production stays editable); 39.4 makes a language manifest a later start makes in Development; 39.1 adds the promotion and demotion routes and the state filter, 39.2 the ports, 39.3 six error codes, 39.5 the state on the MCP read tools; 24 and 25 publish only language manifests in QA or Production, add the drop reason `manifest-in-development` and the `onPublished` port; 6.3 makes promote and move back session-only; 8.2 and 33 add `game_manifests.state` and migration 0039.
- 2026-12-21 — George Dzavashvili — Manifest states with the audit log (Git Issue #122 after #63): 39.6's `onStateChange` is wired in `buildCms` to the audit log's recorder (promote as `promote`, move back as `demote`, `publish` skipped; a bearer token refused on them is not recorded, left for later); section 40 records promote and demote, gives the recorder to the manifests service and says what `refused` means for them; the out-of-scope list follows.
- 2026-12-21 — George Dzavashvili — The Apps tab and the language app tools write the language manifest and nothing else (Git Issue #124): the dual write and keepOrder are gone, an app added back takes its default title, the games not in the manifest show their default title, the builder always reads the manifests (21.1, 21.2, 39, 39.4), and language_app_overrides is read only by the change-over until a later release drops it (8.2).
- 2026-12-21 — George Dzavashvili — The list builder no longer reads the override rows, the change-over alone does, and the repository's `find`, `put`, `remove` and `putMany` are kept only until the issue that drops `language_app_overrides` (8.2).
- 2026-12-22 — Bernhard Cena — Db command failure lines (Git Issue #152): only the database's own failure (a SQLSTATE, a network code or pg-pool's connect timeout, on the error or one of its causes) gets the start-up's description; any other failure, a file-system error from `copy-export` included, keeps its own message instead of "database error" (33).
- 2026-12-22 — Bernhard Cena — Review of the db command failure lines (Git Issue #152): drizzle's query error around a failed query is the database's own failure too, as section 6.8 counts it, so a connection closed while connecting keeps its "database error" label (33).
- 2026-12-22 — Bernhard Cena — Review of the db command failure lines (Git Issue #152): section 33 says an object store's refusal keeps its own message and a network code counts whichever client raised it, so an unreachable GCS bucket still reads "cannot reach Postgres" (33).
- 2026-12-22 — Bernhard Cena — When a token's upload reaches the apps (Git Issue #152): section 6.3.1 says a new version reaches them only once a language manifest pins it, then at the next Publish, as it has since Git Issue #121 (6.3.1).
- 2026-12-22 — Bernhard Cena — Database errors in the log (Git Issue #152): section 6.8 states as a rule that the database's own message is left out, as it can quote a value (6.8).
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game (Git Issue #119): section 8.2 adds `app_schema_proposals`, section 16.2 reads an engine ZIP's `content-schema.json` strictly before extraction and answers what became of it in `schema`, sections 19.1 and 19.3 add reading and dismissing an app's proposal and its rules, and section 33.1 leaves the new table behind (15 tables).
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game (Git Issue #119): section 33 counts 41 migrations, up to `0040_app-schema-proposals` with its guarded down.
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game, review (Git Issue #119): section 19.3 answers a failure to keep a proposal with a fixed message and logs the failure without values.
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game, review (Git Issue #119): sections 19.1 and 19.3 dismiss a proposal only by the upload it came from, answering 409 `SCHEMA_PROPOSAL_REPLACED` and deleting nothing when a newer upload replaced it.
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game, review (Git Issue #119): section 19.3 ignores a stale proposal, one from an engine the app is no longer linked to, instead of serving it.
- 2026-12-22 — George Dzavashvili — AI pre-fill lands as a draft (Git Issue #120): 19 adds "Drafts" (a bearer token's create, data change and re-resolve store a pending draft in its own table `app_content_drafts`, never a version, never live, served or seen by anything that reads the current version or by the previous image, one per document and schema version with newer ones superseding; a token adopts nothing, may rename but not move a document to another language, delete any document but a proposed one or write data to an app without schema versions; accept and discard, session only, with accept checking and resolving the draft again and storing it as a live version with source `accepted`; `drafts`, `draftStatus`, `reviewedBy`, `reviewedAt` and `?draft=true`; where the audit log would plug in) and "Proposed documents" (a token's new document is a draft with no content row: listed with `?proposed=true`, `proposed: true`, not counted, never blocking an activation, public URL 409 `CONTENT_VERSION_MISSING`, made a content by accepting its draft), the accept and discard routes, `proposed` and the delete refusal in 19.1, and the `accepted` source; 6.3 makes accept and discard session-only; 6.3.1 closes gameplay documents and keeps library media and schema activation open; 8.2 adds the `app_content_drafts` table and 33 migration `0041_content-drafts` with its guarded down, which the previous image can run on; 28.5 says the `app_contents_*` writes land as drafts, `app_contents_create` makes a proposed document and `app_contents_get` reads a draft.
- 2026-12-22 — George Dzavashvili — AI pre-fill lands as a draft, second review (Git Issue #120): 19 says a proposal never blocks a person (a person's document may take its name, and accepting the proposal is then 409; deleting its app deletes it and its drafts in the same transaction), and the app delete and `apps_delete` (28.5) say proposed documents go with the app.
- 2026-12-22 — George Dzavashvili — Create a language version from the library (Git Issue #55, R-57): 19.1 adds `POST /api/apps/:id/contents/:contentId/language-version`, 19.3 its rules (choices, then the same-key match; nothing stored while anything is missing; otherwise a pending draft with source `generated` for every caller, on the target document of that name or a proposed one) and the `matchReferences` port, 14.2 the cross-language match by library key in `library.match.ts`, and 28.2 and 28.5 the tool `app_contents_copy_to_language` (70 tools, 59 for a user's edit token).
- 2026-12-22 — George Dzavashvili — The review of Git Issue #55: 14.2's match lists both texts of every pairing, never matches a key with a collision suffix on either side or a slug several target items share (it needs a choice, with the candidates), strips a phoneme's own slashes and reads each language's sounds once; 19.3's answer adds `matched`, `needsChoice`, `pendingDraft` and `supersededDraftId`, a proposed document's `Location` asks for its draft, and draft summaries carry their `source`; the logging section keeps an MCP tool name readable in the `tool` field.
- 2026-12-23 — George Dzavashvili — Audit log of every change (Git Issue #118): new 40.3 (the `change` entries, recorded once per request by the REST mounts' `recordChanges` and the MCP registry's `onWrite`, with the not-recorded list and its coverage check); 40 and 40.1 add the kind, the `change` field and the `record` filter; 6.1 puts the change handler after the guards; 28.3 reports successful write calls to `onWrite`; 19's draft note says accept, discard and draft writes are entries; 33 counts 43 migrations with `0042_audit-log-changes`; 35 keeps the history panel, the `*_by` move to user ids, export and retention open; after review, 40.3 also has one entry per request on a path mounted more than once, a 2 s limit per try (at most 7.2 s added to an answer), people kept by user id rather than email, the token's id, and the timing edges, and the data model's `audit_entries` row lists the kinds, the change columns and the GIN index. After the merge-up with #55, 40.3 adds the writes recorded only when they store something (the language version route and tool), marked by their handlers.
- 2026-12-23 — George Dzavashvili — Tokens can't change app-facing content without a person, the rest of Git Issue #83 (`specs/161-tokens-and-publish-rest`): 6.3 makes accepting or discarding a library media draft, activating a schema version and the deprecated schema reload session-only; 6.3.1 lists every write a token can make with how it is closed (draft, refused or accepted by decision), with only the rebuild request path left open for Git Issue #45; 6.3.1, 6.4 and 16.1 refuse the upload to a contributor signed in to the CMS while tokens, an `upload` token whoever owns it included, keep uploading; 8.2 adds the `library_media_drafts` table; 13.2 and 14 add media drafts (a token's picture or recording is a pending draft a session editor accepts or discards, a token never removes a served file) with the file, accept and discard routes and `mediaDrafts` on the asset; 19 makes activation a person's act and refuses a token's first schema version; 28.5 has 69 tools without `apps_activate_schema_version`; 33 adds migration `0043_library-media-drafts` with its guarded down; 14 lets any signed-in caller read a pending media draft's file, accepting and discarding staying an editor's session; 14 has propose forget a draft whose asset was deleted meanwhile and remove the file of a draft it could not record, and notes the accept-against-upload race; 14 adds `pendingMediaDrafts` to every library list item and the `mediaDrafts` list filter, counted in one grouped read per list; at the merge of `develop` (#118), 14 says the audit entry of a media draft's accept or discard names the asset as well as the draft.
- 2026-12-28 — George Dzavashvili — Git Issue #173: the introduction's requirement range reads R-01 to R-62.
- 2026-12-28 — George Dzavashvili — Cleanup after the 23 Dec release (Git Issue #172): 39.6 and 40.2 record a bearer token refused on promote or move back (`tokenRefused` in the manifests service, called by the router before the session guard and not awaited); 8's row for `language_app_overrides` says what still uses the table, why it was not dropped, and the two releases that remove it, the first after a read-only check of the live database; 6.2 says the contract test also fails on a key that is not an OpenAPI or JSON Schema keyword (a description cut at an unquoted comma).
- 2026-12-28 — George Dzavashvili — Audit log screen (Git Issue #171): 40.1 adds the `actor` and `recordType` filters, `recordType` on each entry and the table that works it out from the kind and operation (nothing stored, no migration), 40.2 points at the "Lines to alert on" of `docs/deploy.md`, and 6.2 says when the contract test finds a text cut short or a key without a value.
- 2026-12-28 — George Dzavashvili — Reviewer roles (Git Issue #61, `specs/061-reviewer-roles`): sections 6.2 to 6.4 (mounts closed to reviewers by default, their roles, the one place they are let in), 8.2 and 10 (`review_languages`), 11 (no token), 33 (migration 0044 and the rollback rule), and new section 41 for `/api/review`.
- 2026-12-28 — George Dzavashvili — Reviewer roles, after the reviews (Git Issue #61): `REVIEWERS_ENABLED` (sections 4, 6.4, 9.2, 10.2), the conditional role change, token and deleted-language clean-up (10.2), the migration order check (33) and published games only (41).
- 2026-12-28 — George Dzavashvili — Reviewer roles, after the second security review (Git Issue #61): a game reviewer reads the live revision (41); review languages and the active admins are locked in a user write, `expectedRole`, and connector grants are refused rather than deleted (6.4, 10); a migration's number is its journal `idx` (33).
- 2026-12-28 — George Dzavashvili — Reviewer roles, after the third review (Git Issue #61): section 10 gives the one lock of the allowlist and its order, says an add needs a caller who is still an admin, and adds `expectedReviewLanguages`.
- 2026-12-29 — George Dzavashvili — Audio as a managed asset (Git Issue #39, `specs/162-audio-managed-asset`): 14.2 describes the numbered recordings of letter sounds, words, syllables and sentences, which nothing overwrites or deletes, and how a snapshot leads to them; 14.1 adds the three audio version routes, 13.1 and 14.1 the `note` of an upload, 13.2 and the media drafts keep a replaced recording's file, 8.2 and 8.3 list the two new tables and the files' keys, 28.5 the `note` of `library_set_audio`, 12 the refused delete of a language with recordings, 33 the migration `0045_audio-versions` with its backfill, and 33.1 the two moved tables, the rows of a deleted language left behind and the warning for an earlier recording's missing file; 14.2 also says that an upload's or a draft's file stays when its commit is in doubt, and that a version's file route decides by the bytes it reads, with the limit for a recording without a size.
- 2026-12-29 — George Dzavashvili — Audit log of role and language changes (Git Issue #178, `specs/178-audit-user-changes`): 40.3 adds `access`, the role and review languages before and after a change of a user, and how it reaches the entry, and a language's delete whose entry names the reviewers it was taken from; 40.1 and 8 name the field and the column `audit_entries.access`, 33 the migration `0046_audit-user-access`; 6.2 says what the contract test takes for a half-open range and a missing value.
- 2026-12-30 — George Dzavashvili — Review status of assets and recordings (Git Issue #40, roadmap F20, `specs/174-asset-review-status`): 14.2 describes the four states, their history, what a token may set and `changedSince`, of an asset and of a recording; what counts as changed since a review (content only, decided by george on 2026-12-29), the reviews' own content marker and the 409 `REVIEW_CONTENT_CHANGED`; 14.1 adds the three review routes, the paged history and the `review` filter, 6.3.1 what a token can write, 8.2 the table `library_reviews`, 28.5 the tools `library_list_reviews` and `library_add_review` (71 tools), 33 the migration `0047_asset-reviews` and 33.1 its place in the content copy.
- 2026-12-30 — George Dzavashvili — Rolling back to the live revision after a later attempt (Git Issue #182): 25.4 refuses the live revision as `ROLLBACK_TARGET_LIVE` only when no revision has a higher number, and otherwise writes its files again as a new revision; 25.1 and 25.2 step 7 follow; 25.4 also says that a rollback removes no file, so a language only the failed attempt wrote stays in the bucket, unlisted.
- 2026-12-30 — George Dzavashvili — The recording worklist (Git Issue #41, roadmap F5, `specs/173-recording-worklist`): new section 42 (the read model, its route, who needs an item, the order, the ports) with its row in 6.2; 14.2 names the opened library and its `toRecord()`; section 22's `checkMany` takes a library its caller has opened; 28.5 lists `recording_worklist_get` (72 tools); section 35 names what is left of the issue (placeholders for items a game needs, recording in the browser).
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): section 42, a game needs an item only while the rule it fails is short, and `short` per game.
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): section 42, an item whose text is too long for a rule is not needed by it, one that is not split right into stones still is.
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): sections 14.2 and 42, `pendingDraft` says whether a recording waits for review, per sound for a letter; pictures no longer count.
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): section 14.2, an opened library works each list out once for all its pages, so a check of many games does not sort the library again for each page.
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): section 42 says what `notInLibrary` counts and that it is an upper bound.
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): section 42 says `toRecord` is an upper bound when letters share a sound.
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): section 42 says to read again from offset 0 after an upload.
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): section 14.2 names what an opened library answers (`list`, `files`, `wordSegments`, `toRecord`).
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): section 42, the MCP tool's page is at most 100 items.
- 2026-12-30 — George Dzavashvili — The recording worklist after the second review (Git Issue #41): section 42, only a blocking `audioRequired` check makes an item needed.
- 2026-12-30 — George Dzavashvili — A change of a user says which role the admin saw (Git Issue #183, `specs/183-expected-role`): section 10 requires `expectedRole` in every PATCH of a user, with its 400, and says which web releases send it.
- 2026-12-30 — George Dzavashvili — Groups in the API, slice 1 (Git Issue #65, `specs/065-group-access`): new section 43 (`groups`: routes, rules, tables, error codes, nothing published reads them); sections 3.2 and 6.2 (the mount), 6.3.1 (no token changes groups), 7.2 (the code count), 8.2 (tables `groups` and `group_manifests`), 12.2 (a deleted language leaves the groups, and its audit entry names them), 33 and 33.1 (migration `0048_groups`, the content copy moves both tables), 39 (a manifest a group lists is not deleted, 409 `MANIFEST_IN_GROUPS`) and 40 (the record kind `group`, a change that changes nothing is no entry).
- 2026-12-30 — George Dzavashvili — Section 42 says that a recording made in the browser comes through the audio routes as WebM or Ogg, and section 35 that only the placeholders of Git Issue #41 are left, waiting for a decision (`specs/175-worklist-recording`).
- 2026-12-30 — George Dzavashvili — Section 2 gives Vite as `^8.3.8`, raised from `^8.3.1` to take the fixes for the open advisories (Git Issue #184).
- 2026-12-30 — George Dzavashvili — The worklist's `toCreate` (Git Issue #41, slice 3, `specs/191-worklist-placeholders`): section 42 describes the lines worked out from the games' rules, section 22 what `checkMany` tells other features, and section 35 keeps only named requests as not built.
- 2026-12-30 — George Dzavashvili — Review assignments in the API, slice 1 (Git Issue #62, roadmap F17, `specs/062-review-assignments`): new section 44 (the routes, what an assignment holds, its state, and answers that set the review states of section 14.2 in one unit of work), with its mount (6.2), what a token may do (6.3.1), its two tables (8.2, migration `0049_review-assignments` in 33, left behind by the content copy in 33.1), three MCP tools (28.5, now 75), the audit log's kind `review-assignment` (40.1), what is not built (35), and a deleted language that takes its assignments with it (12.2).
- 2026-12-30 — George Dzavashvili — Section 44 after the review of Git Issue #62: who may filter by another reviewer, `answeredBy`, a skip that names a recording, the same answer sent twice, and what the 409 says.
- 2026-12-30 — George Dzavashvili — Review assignments are off until `REVIEWERS_ENABLED` (Git Issue #62, `specs/196-review-assignments-gate`): section 44 says what that means for the mount, the MCP tools, the contract and the tool count, 9.2 adds `canUseReviewAssignments`, and sections 4, 6.2 and 28.5 name the setting.
- 2026-12-30 — George Dzavashvili — Build provenance, first part (Git Issue #58, `specs/058-build-provenance`): what a Publish records and copies on a rollback (25.2, 14.2, 22) with the warning `PROVENANCE_NOT_RECORDED`, what an upload records and `GET /api/content-items/:id/provenance` (16), three columns (8.2, migration `0050_build-provenance` in 33), the tool `content_items_get_provenance` (28.5, 76 tools), a published language that uses its library can only be retired (12.2), and what waits (35).
- 2026-12-30 — George Dzavashvili — Build provenance, after the review (Git Issue #58): a Publish stores its library snapshots in the transaction that records its revision, so a failed one leaves none (14.1, 14.2, 25.2, 25.5), and the refusal to delete a language names its snapshots and says when they are the only reason (12.2).
- 2026-12-30 — George Dzavashvili — Small fixes from the 30 December release review (Git Issue #200): `db migrate` gives up on a lock after `MIGRATE_LOCK_TIMEOUT_MS` (sections 4 and 33), the audit log's read names the people among an entry's records (40.1 and 40.3), a switched-off mount's 404 names the path as an unknown path does (28 and 44), and the requirement range reads R-01 to R-65.
- 2026-12-30 — George Dzavashvili — CDN purge (Git Issue #49): the Cloudflare purger, its three settings, the request and its limits, and the fixed `CDN_PURGE_FAILED` message with the reason in the log.
- 2026-12-30 — George Dzavashvili — CDN purge (Git Issue #49): a zone id that is not letters and digits stops start-up, and one warning says when only one of the two Cloudflare settings is set.
- 2026-12-30 — George Dzavashvili — Section 44, review assignments (Git Issue #62, `specs/197-review-assignments-slice2`): a done one is not cancelled (409), the selection takes `changed`, an item and its recordings carry `changedSince`, progress of a half-answered item, and the same answer twice at once adds one review.
- 2026-12-30 — George Dzavashvili — Merge of `develop` (Git Issues #200, #49 and #62, slice 2) into build provenance (Git Issue #58): the CDN purge stays after every file is written and before the transaction that records the revision with its library snapshots (25.2), and the requirement range reads R-01 to R-66.
- 2026-12-30 — George Dzavashvili — Build provenance, after the second review (Git Issue #58): the latest library snapshot is the one whose library was read last, whatever its number (14.2).
- 2026-12-31 — George Dzavashvili — Draft previews (Git Issue #57): section 17 gives `POST /api/languages/:code/apps/:appKey/previews`, the gameplay document worked out at each read and the storage stand-in; section 6.2 names the router.
- 2026-12-31 — George Dzavashvili — After the security review of Git Issue #57: a draft preview's gameplay document is limited to 60 reads a minute per IP address (sections 6.2, 6.5 and 17), references missing from the language are looked up together (section 14), storing a preview removes the expired ones (section 17), and a change entry never holds a preview's token (section 40.3).
