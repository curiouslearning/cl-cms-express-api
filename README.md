# cl-cms-api

TypeScript Express 5 API for the Curious Learning CMS: a feature-driven layout, repositories on PostgreSQL (Drizzle)
or in-memory mocks, Gherkin-style Jest tests, a Vite build, and Spec Kit for spec-driven development.

## Documentation

What the product does is described in four living documents under [`docs/specs/`](docs/specs/):
[PRD](docs/specs/PRD.md) (why, who and the requirements R-01…), [DEVSPEC](docs/specs/DEVSPEC.md) (how the API behaves),
[UISPEC](docs/specs/UISPEC.md) (points to the web app's screens) and [TESTSPEC](docs/specs/TESTSPEC.md) (how it is
checked). They are the source of truth for behaviour, and every pull request that changes behaviour updates them
(see `CLAUDE.md`, "Spec-driven workflow (SDAD)"). The REST contract is [`docs/openapi.yaml`](docs/openapi.yaml).

## Getting started

```bash
npm ci
cp .env.example .env      # DATA_SOURCE=postgres, DATABASE_URL=postgres://cms:cms@localhost:5432/cms
npm run db:migrate        # create the schema (committed migrations under drizzle/)
npm run db:seed           # load the mock fixtures; running it again changes nothing
npm run dev               # its first start writes the seeded uploads' ZIPs and icons to OBJECT_STORE_DIR
```

Then, from a second terminal while the server runs, give the seeded uploads their public packs and icons:

```bash
npm run db:backfill-packs -- --dry-run   # reads only: what a real run would do
npm run db:backfill-packs                # a second run reports every item skipped
```

Until it has run, every seeded pack is not ready: adding a seeded game to a manifest, or pinning one of its versions,
answers `422 PACK_NOT_READY`, and Publish cannot ship it. Run before the server's first start, it reports every seeded
item `missing`. Details: [Backfilling packs](#backfilling-packs-clt-205).

The server listens on `PORT` (default 5713, the standalone API's local port; the image sets `PORT=3000`). Development
runs in WSL with Docker: PostgreSQL 16 is a `postgres:16` container and the gates run in `node:22-bookworm-slim`
containers, as described in [`env.README.md`](env.README.md#local-postgres). To run without any database, set `DATA_SOURCE=mock`: every
repository is then an in-memory mock seeded from the fixtures (what `npm test` and CI use; data is lost on restart).
`npm ci` needs no C++ build tools.
Configuration: `.env` (or `ENV_FILE`) is read at start-up, and real environment variables win over it. Every variable
is annotated in `.env.example`; where to get each value (local and production) is in [`env.README.md`](env.README.md).

### Operations

- **Logs**: one JSON object per line on stdout (`LOG_LEVEL`). Every response carries `X-Request-Id` (a valid
  incoming one is reused), and request lines include it. Tokens, preview URLs, query strings and headers are never
  logged.
- **Health**: `GET /health/live` (and `/health`) is liveness. `GET /health/ready` checks the object store and, with
  `DATA_SOURCE=postgres`, the database (`select 1`, 2 s timeout), and answers 503 when one fails or while draining.
- **Rate limits** (per minute, per instance): 300 per IP for `/api/*` (previews, `/api/mcp` and the OAuth client
  calls exempt: they have their own); 10 per IP for sign-in, token creation and the token paste on the OAuth authorize
  page; 60 per IP for OAuth client registration, token and revocation (`RATE_LIMIT_OAUTH_MAX`); `/api/mcp` 120 POSTs
  and 30 write tool calls per token owner (refused tokens still count per IP against the 300). Responses carry
  `RateLimit-*` headers; over the limit the answer is 429 with `Retry-After`.
- **Shutdown**: SIGTERM/SIGINT drains (readiness 503, `Connection: close`), lets in-flight requests finish within
  `SHUTDOWN_TIMEOUT_MS`, then exits. A second signal exits at once.
- **Container**: `docker build -t cl-cms-api .` then `docker run -p 127.0.0.1:5713:3000 -e ALLOW_MOCK_AUTH=true cl-cms-api`.
  The image is multi-stage on `node:22-bookworm-slim` and runs as `node`, with a `HEALTHCHECK` on `/health/live`.
  Mock auth must be allowed explicitly because the image runs with `NODE_ENV=production`.
- **CI/CD**: GitHub Actions (`.github/workflows/`) runs the gates on every pull request into `main` or `develop`
  (the same four checks, which must be green before a merge into either; GitHub does not enforce this today, as
  neither branch has branch protection), including `scripts/ci/boot-check.sh`, which builds, boots `dist/server.js` on
  the mock data source and checks `/health/live` and `/health/ready` (run it locally the same way; `BOOT_CHECK_PORT`
  defaults to 5719). A push to `main` publishes the image and asks cl-cms-infra-tofu to pin it for the test VM, whose
  merge deploys it; nothing is published or deployed from a pull request or from `develop`. Dev and prod are
  placeholders. How it fits: [`docs/deploy.md`](docs/deploy.md) and cl-cms-infra-tofu `docs/ENV-PIPELINE.md`.

| Script                 | Purpose                                         |
| ---------------------- | ----------------------------------------------- |
| `npm run dev`          | Run with watch mode (tsx)                       |
| `npm test`             | Run Gherkin scenarios (Jest + jest-cucumber)    |
| `npm run test:coverage`| Tests with the 80% coverage threshold (the gate) |
| `npm run test:db`      | Repository contracts and every API scenario on Postgres (throwaway database; needs the local server) |
| `npm run db:migrate`   | Apply pending migrations to `DATABASE_URL`      |
| `npm run db:seed`      | Load the fixtures (local database only; idempotent) |
| `npm run db:reset`     | Drop and recreate the schema, migrate, seed, remove the local phonics files (local database only) |
| `npm run db:seed:ftm`  | Load the Feed the Monster English tiles, words and audio (`FTM_SOURCE_DIR`; local database only; idempotent) |
| `npm run db:status`    | The schema's head, applied and pending migrations, deployment marker |
| `npm run db:rollback`  | Roll migrations back with their downs (`-- --to <tag>` or `-- --steps <n>`; [`docs/migrations.md`](docs/migrations.md)) |
| `npm run db:register-library` | One-off catch-up for a deployed database: register existing phonics rows with the library registry (`-- --dry-run` first; [`env.README.md`](env.README.md)) |
| `npm run db:backfill-packs` | One-off catch-up: put the packs and icons of items uploaded before spec 028 in the content store and set their pack values (`-- --dry-run` first; [Backfilling packs](#backfilling-packs-clt-205)) |
| `npm run db:generate`  | Generate a migration from the schema code (`-- --name <change>`); write its down in `drizzle/down/` |
| `npm run typecheck`    | `tsc --noEmit` with strict settings             |
| `npm run lint`         | ESLint (typescript-eslint strictTypeChecked)    |
| `npm run build`        | Typecheck + Vite SSR build → `dist/server.js` and the db CLI `dist/db.js` (`node dist/db.js migrate`) |
| `npm start`            | Run the built server                            |


### Backfilling packs (CLT-205)

Content items uploaded before spec 028 (CLT-204) have their ZIP and icon only in the private uploads store: no pack
under `static/packs/<id>/` in the content store, no public icon, and no `packBytes`, so the app list treats them as not
ready and Publish cannot ship them. `backfill-packs` gives each of them what a new upload gets, with the upload's own
code (`extractPack`, `storePackIcon`): versions and history stay as they are (spec
[034](specs/034-pack-backfill/spec.md)).

```
node dist/db.js backfill-packs [--dry-run] [--deployment <name>]     # in the image
npm run db:backfill-packs -- [--dry-run] [--deployment <name>]      # from a checkout (tsx)
```

- For every content item, each step runs only when it is missing: **extract** the stored ZIP (when the item has no
  `manifest.json` in the content store), **copy the icon** (language items with a stored icon and no public icon), and
  **set the row** (`packBytes`, `packFileCount`, `iconBytes`, `iconSha256`, only where empty). A complete pack is never
  rewritten. A half-written pack (files without a manifest, from a run or upload that stopped half-way) is deleted and
  extracted again. So it can be run again at any time; a second run reports every item `skipped`.
- It never writes or deletes in the uploads store, never deletes outside an item's own pack folder, and changes no
  other column. Writes are create-only and immutable, as at upload.
- `--dry-run` reads only and prints what a real run would do (it does not open the ZIPs, so a ZIP a real run would
  refuse shows as "would extract").
- The report: one line per item (`<id> lang ftm/es v1: done (extracted the pack, copied the icon, set the row)`,
  `skipped (already complete)`, `failed: <reason>`, `missing: the stored ZIP "…" is not in the uploads store`), then the
  **language packs with no icon** (the app list hides them until they get one; CLT-238), then
  `done: n, skipped: n, failed: n, missing: n`.
- Settings: the database (`DATABASE_URL` or Cloud SQL), the uploads store (`OBJECT_STORE_DRIVER`, `OBJECT_STORE_DIR`,
  `GCS_CMS_BUCKET`), the content store as the API uses it (`data/content`, or `GCS_CONTENT_BUCKET`), and
  `PACK_MAX_FILES`/`PACK_MAX_BYTES` (an item over them fails naming the setting; raise it for the run, e.g.
  `-e PACK_MAX_FILES=4000`, and run again).
- Exit codes: `0` every item done or skipped; `1` an item failed or is missing its stored ZIP or icon (the others are
  still backfilled; the report is printed; a rerun retries them); `2` usage; `5` `--deployment` missing, not the
  marker, or given for an unmarked database; `6` the database has a migration this image does not know; `7` a
  migration is pending (run migrate first). `2`, `5`, `6` and `7` change nothing.
- Run one at a time per environment. Items are done one after the other; each stored ZIP is held in memory and in a
  temporary file while it is extracted.

**On test (an operator with access to the test VM: it needs the VM's database and buckets).** After deploying an image that has the command
and migrating, run it in the stack's one-off `migrate` container, which has the API's settings and the VM's
credentials. The database is marked, so both runs carry `--deployment test`. Dry run first, read the report, then the
real run:

```sh
cd /mnt/data/stack && sudo docker compose --project-directory . -f compose.yaml --env-file versions.env --env-file /run/cl-cms/stack.env --profile migrate run --rm --no-deps -T migrate node dist/db.js backfill-packs --dry-run --deployment test
cd /mnt/data/stack && sudo docker compose --project-directory . -f compose.yaml --env-file versions.env --env-file /run/cl-cms/stack.env --profile migrate run --rm --no-deps -T migrate node dist/db.js backfill-packs --deployment test
```

Expected: every item `done` (or `skipped`), exit 0, and a second run all `skipped`. Items reported `missing` have lost
their stored ZIP or icon (re-upload them); items `failed` name the reason (a ZIP spec 028 now refuses: fix and
re-upload as a new version).

**Locally**: inside the gates container (see "Local Postgres" in [`env.README.md`](env.README.md#local-postgres)), on a
migrated and seeded database: `npm run db:backfill-packs -- --dry-run`, then `npm run db:backfill-packs`. The seeded
items' ZIPs are written to `OBJECT_STORE_DIR` when the API first starts (otherwise they are reported `missing`).

## API

The CMS backend extracted from `Curious-Learning-Deploy/server`. **The contract is
[`docs/openapi.yaml`](docs/openapi.yaml)** (OpenAPI 3.1, decision D1). Both this API and `cl-cms-app` follow it, and
a test fails when the mounted routes and the document diverge. The SPA's `CmsApi` → endpoint mapping is in
`specs/002-cms-api-contract/contracts/spa-cmsapi-mapping.md`.

**Credentials.** Routes are *public*, *signed in* (a session cookie, or a personal access token sent as
`Authorization: Bearer crmcp_…`), or *session only* (token and user management refuse bearer tokens). An `edit`
token acts as role `user`, an `upload` token as `contributor`, never above the owner's current role. The allowlist
is re-checked on every request.

**Roles.** `admin` (everything), `user` = editor (everything except user and token administration),
`contributor` (read, reserve slugs, own tokens).

| Area | Paths | Notes |
| ---- | ----- | ----- |
| Health | `GET /health` | public |
| Session | `GET /api/me`, `POST`/`DELETE /api/session` | public; POST (mock sign-in) only with `AUTH_PROVIDER=mock` |
| Users | `/api/users[/{email}]` | admin, session only |
| Engines | `/api/engines[/{slug}[/cores|/schema]]` | PATCH orientation: editor; `/schema`: the engine's gameplay data schema (spec 040) |
| Slugs | `/api/engine-slugs[/{slug}]`, `/api/core-slugs[/{engineSlug}/{slug}]` | permanent reservations, any role |
| Languages | `/api/languages[/{code}]` | writes: editor; counts of games per channel |
| Content | `/api/content-items[/{id}[/promotion|/demotion]]`, `/api/content-items/superseded` | lifecycle: editor |
| Manifests | `/api/manifests[/{id}]`, `POST /api/manifests/validation` | writes: editor; all-development is protected |
| Publishing | `GET /api/publishing[/changes]`, `POST /api/publishing/{rebuild,publish}-requests` | requests: editor, 202 |
| Tokens | `/api/mcp-tokens[/{id}]` | session only; `?scope=all` for admins |
| Claude connector | `/.well-known/oauth-protected-resource[/api/mcp]`, `/.well-known/oauth-authorization-server`, `/api/oauth/{register,authorize,token,revoke}` | OAuth for `/api/mcp` with a pasted MCP token (spec 025); install guide [`docs/claude-connector.md`](docs/claude-connector.md) |
| Phonics | `/api/graphemes[/{id}[/image|/usages|/sounds[/{soundId}[/audio|/usages]]]]`, `/api/phonemes[/{id}]`, `/api/words[/{id}[/audio|/usages]]` | `?language=` on lists; writes and file `PUT`/`DELETE`: editor (spec 009); referenced items cannot be deleted (409 `REFERENCED`, spec 017) |
| Apps | `/api/apps[/{id}[/schema[/versions[/{revision}[/activate|/readiness]]|/activations|/check|/import]|/contents[/{contentId}[/versions[/prepare|/{versionId}]|/resolve]]]]` | apps and schemas: admin; contents: editor (specs 010, 017) |
| Public | `/api/public/contents/{id}`, `/api/public/graphemes/{id}/image`, `…/sounds/{soundId}/audio`, `/api/public/words/{id}/audio` | no credential, any origin |
| Developer spec | `/api/public/developer-spec[/{id}]` | public Markdown (CLT-131); see "Game developer spec" below |

Collections are JSON arrays, and absent values are `null`. Creates return `201` with `Location`, deletes `204`,
and background work `202`. Errors use `{ "error": { "code", "message", "details?" } }`.

### Apps, schema versions and content versions (spec 017)

The CMS owns each app's content schema. An admin designs it in the schema builder as a **definition** (contract
`specs/017-schema-builder/contracts/schema-builder-contract.md` §2), checked live (`POST …/schema/check`: errors,
depth warnings, the suggested next version and the breaking changes against the latest version) and saved as an
immutable, numbered **schema version** (`POST …/schema/versions`), compiled to an authoring and a public JSON Schema.
Creating an app never fetches anything: `POST /api/apps` takes `{ name, url, definition }` (revision 1, active) or
`{ name, url }` (no schema yet: `schemaStatus: needs-import` until an admin saves or imports a first version). A JSON
Schema can be imported (`POST …/schema/import`, an upload or a one-time fetch of `<app url>/content-schema.json` on
an admin's request); import never saves.

- **Activation.** Each app has exactly one **active** version (`GET …/schema`, `app.schema`). Saving never activates
  (except an app's first version). An admin activates a version (`POST …/schema/versions/{revision}/activate`),
  refused with 409 `ACTIVATION_BLOCKED` while a content has no content version for it (`GET …/readiness` lists them),
  and may switch back to an older one; every activation is recorded (`GET …/schema/activations`).
- **Content versions.** Every write of a content document stores an immutable content version for a target schema
  version (`schemaRevision`, default the active one), validated against it, with its grapheme, word and sound
  references (`{ type, id }`) checked in the content's language and resolved into a snapshot. The newest per schema
  version is live; the live one for the active version is served by `GET /api/public/contents/{id}` (the game and
  the CMS launch preview), with `X-Content-Schema-Version`; it never serves an unresolved reference (409
  `CONTENT_NOT_RESOLVED` / `CONTENT_VERSION_MISSING`). Editors prepare a version for another schema version by copying
  one (`POST …/versions/prepare`), see outdated references per live version, and re-resolve one content at a time
  (`POST …/resolve`). Referenced graphemes, sounds and words cannot be deleted; their usages are listed.
- **Deprecated** (still working, answering `Deprecation` and `Link` headers): `POST /api/apps` with `schema`,
  `PATCH /api/apps/{id}` with `schema` and `POST …/schema/reload` import the schema and save it as a version; after an
  app's first version they never activate anything.
- **One schema per engine** (spec 040, CLT-133). A game's gameplay data schema belongs to its engine: an admin links
  a schema app to at most one initialized engine (`engineSlug` on `POST /api/apps` and `PATCH /api/apps/{id}`; `null`
  unlinks; 409 `ENGINE_ALREADY_LINKED` when another app holds the engine), and anyone signed in reads it at
  `GET /api/engines/{slug}/schema` (the linked app and its active version, or nulls). Existing apps keep their ids,
  versions, documents and public URLs and start unlinked, as do the fixtures; an admin links each once. Cores (books)
  have no schema of their own, and asset requirements (spec 030) stay a separate list.
- **Start-up sync.** At start-up the API sweeps orphaned rows, imports and activates the stored schema of each app
  without a version (`source: legacy`, by `system`), imports a schema the previous release wrote as a new, inactive
  version, and adopts the contents the previous release wrote as content versions (their references resolved with
  `PUBLIC_API_BASE`). It is idempotent and never fails the start-up; an app that cannot be imported shows
  `schemaStatus: needs-import` with `schemaProblems`.

### Data sources and mock data

Every feature's fixtures (`src/features/<feature>/<feature>.fixtures.ts`) are the starting data: `npm run db:seed`
loads them into Postgres (`DATA_SOURCE=postgres`, where changes persist), and `DATA_SOURCE=mock` serves them from
memory (state resets on restart). Mock users:
`admin@curiouslearning.org`, `editor@curiouslearning.org` (role `user`),
`contributor@curiouslearning.org`. Sign in as one with `POST /api/session`
(`{"email": "..."}` or `{"role": "admin" | "user" | "contributor"}`), which sets an httpOnly session
cookie, and sign out with `DELETE /api/session`. The `X-Mock-User` header only works in tests.
The full contract is `docs/openapi.yaml`.

| Test account | Role |
| ------------ | ---- |
| `admin@curiouslearning.org` | admin |
| `editor@curiouslearning.org` | user (editor) |
| `contributor@curiouslearning.org` | contributor |

**Files (ZIPs, icons, phonics images and audio)** go through the `ObjectStore` port
(`src/shared/storage/object-store.ts`). `OBJECT_STORE_DRIVER` picks the driver: `local` (default) keeps them under
`OBJECT_STORE_DIR` (default `data/objects`, git-ignored); `gcs` keeps them in the bucket `GCS_CMS_BUCKET` with
Application Default Credentials (deployed environments). The seeded packages are written there once:
tiny but real HTML5 packages that preview and show which engine, book and language they were built from, plus a
PNG icon per language pack. Tests use the in-memory store.

**Public content (spec 027)** has its own store, `contentObjects`, separate from the uploads: the v2 files, packs and
icons the app reads without credentials. With `local` it is the fixed folder `data/content` (git-ignored); with `gcs`
it is the public bucket `GCS_CONTENT_BUCKET`, readable at `CONTENT_PUBLIC_BASE_URL` (both required with `gcs`, set
per environment by OpenTofu). Two things write to it: uploads (each pack extracted under `static/packs/<id>/` and the
language pack icon under `static/icons/`, spec 028) and Publish or rollback (the v2 files under `static/v2/`, spec
032), plus the one-off `backfill-packs` below, which writes what an upload would.

**Uploads** go to `POST /api/content-items` (multipart, `kind=engine|core|lang`, optional `Idempotency-Key`
header). **Phonics files** are `PUT` as the multipart field `file` (≤ 5 MB; images PNG/JPEG/WebP, audio
MP3/WAV/OGG/WebM) and served by authenticated `GET`s with `Cache-Control: private, no-cache`. **Previews** come from `POST /api/content-items/{id}/previews`, whose `entryUrl` is a 30-minute
capability URL served in a CSP sandbox. See `specs/003-content-uploads-assets/quickstart.md`.

**Phonics data.** The fixtures include English letters a–z (a grapheme, a phoneme and a sound each). For real
content, `npm run db:migrate && npm run db:seed && npm run db:seed:ftm` loads the Feed the Monster English tiles
(88 graphemes, a–z reused), the spell words (80) with their segments, and their audio from
`FTM_SOURCE_DIR` (default: the POC's `bundled-content/engines/ftm/lang/english`, read only). See
`specs/009-phonics/quickstart.md`.

Each feature defines a repository interface (`<feature>.repository.ts`) with two implementations: an in-memory mock
(`<feature>.repository.mock.ts`, seeded from `<feature>.fixtures.ts`) and Postgres
(`<feature>.repository.postgres.ts`, on the tables in `<feature>.schema.ts`). `DATA_SOURCE` (`mock` | `postgres`)
selects one set for the whole app in `src/shared/data/repositories.ts`; `createRepositories` also takes per-feature
`overrides`. Both implementations pass the same contract scenarios (`__tests__/<feature>.repository.feature`: the
mock in `npm test`, Postgres in `npm run test:db`). Real auth plugs in the same way: add an `AuthStrategy`
(`src/shared/auth/auth.ts`) and compose it in `buildCms` (`src/app.ts`).

**Schema changes**: edit `<feature>.schema.ts` (re-export a new table from the feature's `index.ts` and from
`src/shared/db/schema.ts`), then `npm run db:generate -- --name <change>` and commit the new file under `drizzle/`.
Applied migrations are never edited, and the schema is never pushed (`drizzle-kit push`).

## Structure

```
src/
  app.ts, server.ts        # app factory / process entry
  config/                  # Zod-validated env
  shared/http, shared/runtime # errors, CORS, security headers, logging, rate limits; env file, shutdown
  shared/storage           # ObjectStore port (memory and local-directory mocks)
  shared/auth, shared/data # roles + auth middleware; the mock ↔ Postgres repository swap point
  shared/db                # Postgres client, schema aggregator, migrate/seed/reset, start-up hints
  features/<feature>/      # routes, service, repository (+ .mock, .postgres), schema, fixtures, validation, __tests__/
test/support/              # test app factory, shared Gherkin API steps, the test:db database
drizzle/                   # generated SQL migrations (committed)
scripts/db.ts              # entry for db:migrate | db:seed | db:reset | db:seed:ftm
docs/openapi.yaml          # the API contract (checked by a test)
docs/deploy.md             # CI/CD: the GitHub Actions jobs, the test VM, migrations
docs/claude-connector.md   # adding the CMS to Claude as a custom connector (spec 025)
.github/, scripts/ci/      # GitHub Actions workflows and their scripts
deploy/                    # the API settings for the test VM (test-vm.env.example)
.specify/                  # Spec Kit (constitution, templates, scripts)
```

## Adding a feature

The layout is explained with a **made-up feature, `widgets`**. It does not exist in `src/`; copy the shape, not the
names. Real features to read alongside it: `engines`, `languages` and `mcp-tokens`.

```
src/features/widgets/
  index.ts                     # widgetsModule(deps): Router, the composition root; re-exports the public API
  widgets.routes.ts            # HTTP only: parse params/body/query with Zod, guard roles, call the service
  widgets.service.ts           # business rules; deps injected (repository, ports, clock, id generator)
  widgets.repository.ts        # async interface: WidgetsRepository and its WidgetRecord
  widgets.repository.mock.ts   # createMockWidgetsRepository(): in-memory implementation
  widgets.fixtures.ts          # seed records for the mock (fresh copy per repository)
  widgets.validation.ts        # Zod schemas + z.infer input types
  widgets.types.ts             # public API types (what the routes send back)
  __tests__/
    widgets.api.feature        # Gherkin through HTTP (supertest against the whole app)
    widgets.api.steps.ts       # just: bindApiFeature(__dirname, 'widgets.api.feature')
    widgets.service.feature    # business rules with fakes
    widgets.service.steps.ts   # loadFeature(featurePath(__dirname, 'widgets.service.feature'))
```

What goes where:

- **`index.ts`** exports `widgetsModule({ repository, onChange })`, which builds the service and returns its
  router. It also exports `createMockWidgetsRepository` and the `WidgetsRepository` and `Widget` types.
  Nothing outside the feature imports any other file of it; the architecture test enforces this.
- **`widgets.routes.ts`**: `router.get('/:id', …)` parses `req.params` with a schema from `widgets.validation.ts`,
  calls `service.get(id)` and sends JSON. Writes add `requireRole(EDITOR_ROLES)` from `@/shared/auth/auth`. Creates
  answer `201` with `Location`, deletes `204`. Errors are thrown as `AppError` subclasses, never sent by hand.
- **`widgets.service.ts`**: `createWidgetsService({ repository, onChange })` holds the rules ("a widget name is
  unique", "deleting a published widget is a conflict") and never sees `req` or `res`.
- **`widgets.repository.ts` / `.mock.ts` / `.fixtures.ts`**: the interface and its `WidgetRecord` (the table row,
  `typeof widgetsTable.$inferSelect`). The mock keeps records in a `Map`, seeded from the fixtures.
- **`widgets.schema.ts` / `.repository.postgres.ts`**: the Drizzle table(s) and
  `createPostgresWidgetsRepository(db)` plus `seedWidgets(db)` (fixtures, "do nothing on conflict"). Lists are sorted
  with the same comparator as the mock, so order matches exactly.
- **`__tests__/widgets.repository.feature`**: the repository contract, bound to the mock
  (`widgets.repository.steps.ts`) and to Postgres (`widgets.repository.db.steps.ts`, `npm run test:db`).
- **Cross-feature needs** (for example "does this engine exist?") are ports in the service deps, such as
  `engineExists: (slug) => Promise<boolean>`. `src/app.ts` wires them; `widgets` never imports `@/features/engines`
  internals.

Wiring it in:

1. **Register the repository** in `src/shared/data/repositories.ts`: add `widgets: WidgetsRepository` to
   `Repositories`, `createMockWidgetsRepository()` to `createMockRepositories()` and
   `createPostgresWidgetsRepository(db)` to `createPostgresRepositories()`. Add the table to `src/shared/db/schema.ts`,
   `seedWidgets` to `src/shared/db/seed.ts`, and generate the migration (`npm run db:generate -- --name widgets`).
2. **Mount it** in `buildCms` (`src/app.ts`) by adding a row to the mount table, with an access level:
   `{ path: '/api/widgets', access: 'signed-in', router: widgetsModule({ repository: repos.widgets, onChange }) }`.
   The levels are `public` (no credential), `signed-in` (session or bearer token) and `session` (session only).
   Role checks stay on the routes (`requireRole`).
3. **Document it** in `docs/openapi.yaml`. Add each operation with its `operationId`, `security` matching the
   access level (`[]` for public; `cookieAuth` only for session-only) and `x-roles` matching the route's
   `requireRole`. Add a `400` response on every operation with a path parameter, and its schemas. The contract test
   (`src/shared/http/__tests__/contract.feature`) fails until the mounted routes, their security and their roles
   all match the document.
4. **Test it**: write the scenarios first, run them and see them fail (red), then implement. Run
   `npm run typecheck`, `npm run lint` and the tests for the files you touched before committing (fast mode); CI on
   the pull request runs `npm run test:coverage` (≥ 80%), `npm run build` and `npm run test:db`.

### Game developer spec

The spec for teams (and their AI agents) building games for Curious Reader and this CMS is Markdown in
[`docs/game-developer-spec/`](docs/game-developer-spec/): the main spec and the `asset-requirements.json` reference.
Engineers own it. The API reads it at start-up (a malformed front matter stops start-up) and serves it publicly at
`GET /api/public/developer-spec` and `GET /api/public/developer-spec/{id}`, and to MCP clients as `developer_spec_get`.
**A feature that changes how games are built, packaged, uploaded, checked or delivered updates the spec in the same pull
request**, with a version bump and a changelog line (the spec's section 15).

## Spec-driven workflow

Principles live in [.specify/memory/constitution.md](.specify/memory/constitution.md).
In Claude Code: `/speckit-specify` → `/speckit-clarify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-analyze` →
`/speckit-implement`, one commit per task with typecheck, lint and its tests green before each (fast mode); CI on the
pull request is the full run. Read the
relevant sections of [`docs/specs/`](docs/specs/) first and update them in the same pull request; a feature folder takes
its GitHub issue's number (constitution, "Living Specs (SDAD) and Spec Kit"). Work branches are cut from `develop` and
their pull requests target `develop`; only `develop` is merged into `main` (constitution, "Development Workflow &
Quality Gates").

## Licence

MIT. See [LICENSE](LICENSE).
