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

The CMS backend extracted from `Curious-Learning-Deploy/server`. Every `/api/*` route except
`/api/learners` requires an allowlisted user. Roles: `admin` (everything), `user` = editor
(everything except user management), `contributor` (read + reserve slugs + own tokens).

| Method | Path | Who | Description |
| ------ | ---- | --- | ----------- |
| GET | `/health` | anyone | Liveness check |
| GET | `/api/me` | signed in | Current user and permissions |
| GET, POST | `/api/users` | admin | Allowlist; POST `{email, role?, note?, autoAddManifest?}` |
| GET, PATCH, DELETE | `/api/users/:email` | admin | One user |
| GET | `/api/engines`, `/api/engines/:slug`, `/api/engines/:slug/cores` | signed in | Engines and their cores |
| PATCH | `/api/engines/:slug` | editor | `{orientation}` |
| GET, POST | `/api/engine-slugs` | signed in | Reserve permanent engine slugs `{slug, confirmed: true}` |
| GET, POST | `/api/engine-slugs/:engineSlug/core-slugs` | signed in | Reserve core slugs |
| GET, POST | `/api/languages` | read: all, write: editor | Languages with game counts |
| GET, PATCH, DELETE | `/api/languages/:code` | read: all, write: editor | Delete only without content |
| GET | `/api/content-items?kind&status&engineSlug&langCode` | signed in | Inventory, newest first |
| GET, PATCH | `/api/content-items/:id` | read: all, write: editor | PATCH `{versionNotes}` |
| POST | `/api/content-items/:id/promotion` | editor | Promote to production |
| POST | `/api/content-items/:id/demotion?dryRun=true` | editor | Demote (engine/core cascade) |
| GET, DELETE | `/api/content-items/superseded` | read: all, delete: editor | Preview / remove old dev versions |
| GET, POST | `/api/manifests` | read: all, write: editor | Curated manifests |
| GET, PATCH, DELETE | `/api/manifests/:id` | read: all, write: editor | Entries resolved against the inventory |
| POST | `/api/manifests/validation` | signed in | Dry-run resolve `{entries}` |
| GET, POST | `/api/mcp-tokens` (`?scope=all` for admins) | signed in | Personal MCP tokens; raw token shown once |
| DELETE | `/api/mcp-tokens/:id` | owner or admin | Revoke |
| GET | `/api/publishing`, `/api/publishing/changes` | signed in | Status; changes since last publish |
| POST | `/api/publishing/jobs` | editor | `{kind: "rebuild" | "publish"}` → 202 + `Location` |
| GET | `/api/publishing/jobs/:id` | signed in | Job state |

Creates return `201` with a `Location` header, deletes return `204`. Errors use
`{ "error": { "code", "message", "details?" } }` with codes `VALIDATION_ERROR`, `BAD_REQUEST`,
`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`.

### Mock data and swapping in real data

All CMS data currently comes from in-memory mocks seeded per feature
(`src/features/<feature>/<feature>.fixtures.ts`); state resets on restart. Mock users:
`admin@curiouslearning.org`, `editor@curiouslearning.org` (role `user`),
`contributor@curiouslearning.org`. Sign in as one with `POST /api/session`
(`{"email": "..."}` or `{"role": "admin" | "user" | "contributor"}`), which sets an httpOnly session
cookie, and sign out with `DELETE /api/session`. The `X-Mock-User` header only works in tests.
The full contract is `docs/openapi.yaml`.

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
