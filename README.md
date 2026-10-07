# cl-cms-api

TypeScript Express 5 API for the Curious Learning CMS: a feature-driven layout, mock repositories (no database
yet), Gherkin-style Jest tests, a Vite build, and Spec Kit for spec-driven development.

## Getting started

```bash
npm ci
cp .env.example .env
npm run dev
```

The server listens on `PORT` (default 3000). It needs no database: all CMS data comes from mock repositories
(`DATA_SOURCE=mock`), and `npm ci` needs no C++ build tools.
Configuration: `.env` (or `ENV_FILE`) is read at start-up, and real environment variables win over it. Every variable
is annotated in `.env.example`; where to get each value (local and production) is in [`env.README.md`](env.README.md).

### Operations

- **Logs**: one JSON object per line on stdout (`LOG_LEVEL`). Every response carries `X-Request-Id` (a valid
  incoming one is reused), and request lines include it. Tokens, preview URLs, query strings and headers are never
  logged.
- **Health**: `GET /health/live` (and `/health`) is liveness. `GET /health/ready` checks the object store (there is no
  database yet), and answers 503 while draining.
- **Rate limits** (per IP per minute, per instance): 300 for `/api/*` (previews exempt); 10 for sign-in plus token
  creation. Responses carry `RateLimit-*` headers; over the limit the answer is 429 with `Retry-After`.
- **Shutdown**: SIGTERM/SIGINT drains (readiness 503, `Connection: close`), lets in-flight requests finish within
  `SHUTDOWN_TIMEOUT_MS`, then exits. A second signal exits at once.
- **Container**: `docker build -t cl-cms-api .` then `docker run -p 3000:3000 -e ALLOW_MOCK_AUTH=true cl-cms-api`.
  The image is multi-stage on `node:22-bookworm-slim` and runs as `node`, with a `HEALTHCHECK` on `/health/live`.
  Mock auth must be allowed explicitly because the image runs with `NODE_ENV=production`.
- **CI/CD**: CircleCI (`.circleci/config.yml`) runs the gates on every branch, deploys `main` to the test Cloud Run
  service, and releases `vX.Y.Z` tags to prod after an approval. Jobs, CircleCI contexts, GCP roles and the release
  steps: [`docs/deploy.md`](docs/deploy.md). Runtime settings per environment are in `deploy/<env>.env.yaml`.

| Script                 | Purpose                                         |
| ---------------------- | ----------------------------------------------- |
| `npm run dev`          | Run with watch mode (tsx)                       |
| `npm test`             | Run Gherkin scenarios (Jest + jest-cucumber)    |
| `npm run test:coverage`| Tests with the 80% coverage threshold (the gate) |
| `npm run typecheck`    | `tsc --noEmit` with strict settings             |
| `npm run lint`         | ESLint (typescript-eslint strictTypeChecked)    |
| `npm run build`        | Typecheck + Vite SSR build → `dist/server.js`   |
| `npm start`            | Run the built server                            |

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
| Engines | `/api/engines[/{slug}[/cores]]` | PATCH orientation: editor |
| Slugs | `/api/engine-slugs[/{slug}]`, `/api/core-slugs[/{engineSlug}/{slug}]` | permanent reservations, any role |
| Languages | `/api/languages[/{code}]` | writes: editor; counts of games per channel |
| Content | `/api/content-items[/{id}[/promotion|/demotion]]`, `/api/content-items/superseded` | lifecycle: editor |
| Manifests | `/api/manifests[/{id}]`, `POST /api/manifests/validation` | writes: editor; all-development is protected |
| Publishing | `GET /api/publishing[/changes]`, `POST /api/publishing/{rebuild,publish}-requests` | requests: editor, 202 |
| Tokens | `/api/mcp-tokens[/{id}]` | session only; `?scope=all` for admins |

Collections are JSON arrays, and absent values are `null`. Creates return `201` with `Location`, deletes `204`,
and background work `202`. Errors use `{ "error": { "code", "message", "details?" } }`.

### Mock data and swapping in real data

All CMS data currently comes from in-memory mocks seeded per feature
(`src/features/<feature>/<feature>.fixtures.ts`); state resets on restart. Mock users:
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

**Files (ZIPs, icons)** go through the `ObjectStore` port (`src/shared/storage/object-store.ts`). In development they
live under `OBJECT_STORE_DIR` (default `data/objects`, git-ignored). The seeded packages are written there once:
tiny but real HTML5 packages that preview and show which engine, book and language they were built from, plus a
PNG icon per language pack. Tests use the in-memory store.

**Uploads** go to `POST /api/content-items` (multipart, `kind=engine|core|lang`, optional `Idempotency-Key`
header). **Previews** come from `POST /api/content-items/{id}/previews`, whose `entryUrl` is a 30-minute
capability URL served in a CSP sandbox. See `specs/003-content-uploads-assets/quickstart.md`.

Each feature defines a repository interface (`<feature>.repository.ts`) with a mock
implementation (`<feature>.repository.mock.ts`). To use real API calls or a database (Postgres arrives with
B-LATER-1; see `env.README.md`):

1. Implement the interface (e.g. `<feature>.repository.api.ts`).
2. Register it in `src/shared/data/repositories.ts`: add a data source to `DATA_SOURCES` and a
   factory, or pass per-feature `overrides` to `createRepositories` to swap one feature at a time.
3. Select it with `DATA_SOURCE`. Real auth plugs in the same way: add an `AuthStrategy`
   (`src/shared/auth/auth.ts`) and compose it in `buildCms` (`src/app.ts`).

## Structure

```
src/
  app.ts, server.ts        # app factory / process entry
  config/                  # Zod-validated env
  shared/http, shared/runtime # errors, CORS, security headers, logging, rate limits; env file, shutdown
  shared/storage           # ObjectStore port (memory and local-directory mocks)
  shared/auth, shared/data # roles + auth middleware; the mock ↔ real repository swap point
  features/<feature>/      # routes, service, repository (+ .mock), fixtures, validation, __tests__/
test/support/              # test app factory, shared Gherkin API steps
docs/openapi.yaml          # the API contract (checked by a test)
docs/deploy.md             # CI/CD and Cloud Run: jobs, contexts, IAM, releases
.circleci/, scripts/ci/    # CircleCI pipeline and its scripts
deploy/                    # Cloud Run runtime settings per environment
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
- **`widgets.repository.ts` / `.mock.ts` / `.fixtures.ts`**: the interface is what a real implementation (Postgres,
  B-LATER-1) will implement later. The mock keeps records in a `Map`, seeded from the fixtures.
- **Cross-feature needs** (for example "does this engine exist?") are ports in the service deps, such as
  `engineExists: (slug) => Promise<boolean>`. `src/app.ts` wires them; `widgets` never imports `@/features/engines`
  internals.

Wiring it in:

1. **Register the repository** in `src/shared/data/repositories.ts`: add `widgets: WidgetsRepository` to
   `Repositories` and `widgets: createMockWidgetsRepository()` to `createMockRepositories()`.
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
   `npm run typecheck`, `npm run lint` and `npm run test:coverage` (≥ 80%) before committing.

## Spec-driven workflow

Principles live in [.specify/memory/constitution.md](.specify/memory/constitution.md).
In Claude Code: `/speckit-specify` → `/speckit-clarify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-analyze` →
`/speckit-implement`, one commit per task with typecheck, lint and test:coverage green before each.
