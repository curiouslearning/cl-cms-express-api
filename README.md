# cl-cms-api

TypeScript Express 5 API with a feature-driven layout, Drizzle ORM, Gherkin-style Jest tests,
a Vite build, and Spec Kit for spec-driven development.

## Getting started

```bash
npm install
cp .env.example .env
npm run dev
```

The server listens on `PORT` (default 3000). Migrations in `drizzle/` run automatically at startup.
Configuration: `.env` (or `ENV_FILE`) is read at start-up, and real environment variables win over it. Every variable
is annotated in `.env.example`; where to get each value (local and production) is in [`env.README.md`](env.README.md).

### Operations

- **Logs**: one JSON object per line on stdout (`LOG_LEVEL`). Every response carries `X-Request-Id` (a valid
  incoming one is reused), and request lines include it. Tokens, preview URLs, query strings and headers are never
  logged.
- **Health**: `GET /health/live` (and `/health`) is liveness. `GET /health/ready` checks the database and object
  store, and answers 503 while draining.
- **Rate limits** (per IP per minute, per instance): 300 for `/api/*` (previews exempt); 10 for sign-in plus token
  creation. Responses carry `RateLimit-*` headers; over the limit the answer is 429 with `Retry-After`.
- **Shutdown**: SIGTERM/SIGINT drains (readiness 503, `Connection: close`), lets in-flight requests finish within
  `SHUTDOWN_TIMEOUT_MS`, then closes the database. A second signal exits at once.
- **Container**: `docker build -t cl-cms-api .` then `docker run -p 3000:3000 -e ALLOW_MOCK_AUTH=true cl-cms-api`.
  The image is multi-stage on `node:22-bookworm-slim` and runs as `node`, with a `HEALTHCHECK` on `/health/live`.
  Mock auth must be allowed explicitly because the image runs with `NODE_ENV=production`.

| Script                 | Purpose                                         |
| ---------------------- | ----------------------------------------------- |
| `npm run dev`          | Run with watch mode (tsx)                       |
| `npm test`             | Run Gherkin scenarios (Jest + jest-cucumber)    |
| `npm run test:coverage`| Tests with 80% coverage threshold               |
| `npm run typecheck`    | `tsc --noEmit` with strict settings             |
| `npm run lint`         | ESLint (typescript-eslint strictTypeChecked)    |
| `npm run build`        | Typecheck + Vite SSR build → `dist/server.js`   |
| `npm start`            | Run the built server                            |
| `npm run db:generate`  | Generate a migration from schema changes        |
| `npm run db:studio`    | Browse the database with Drizzle Studio         |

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
implementation (`<feature>.repository.mock.ts`). To use real API calls or a database:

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
  shared/db, shared/http   # Drizzle client + aggregated schema, errors, CORS, security headers
  shared/auth, shared/data # roles + auth middleware; the mock ↔ real repository swap point
  features/<feature>/      # routes, service, repository (+ .mock), fixtures, validation, __tests__/
test/support/              # test app factory, shared Gherkin API steps
drizzle/                   # generated SQL migrations
.specify/                  # Spec Kit (constitution, templates, scripts)
```

## Spec-driven workflow

Principles live in [.specify/memory/constitution.md](.specify/memory/constitution.md).
In Claude Code: `/speckit-specify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-implement`.
