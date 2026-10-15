# Implementation Plan: App management

**Branch**: `010-app-management` | **Date**: 2026-10-13 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/010-app-management/spec.md`; cross-project contract
[contracts/app-management-contract.md](contracts/app-management-contract.md) (section 2 and the seed); the API as
implemented: [contracts/apps-api.md](contracts/apps-api.md)

## Summary

A new `apps` feature owns two tables (`apps`, `app_contents`) behind one repository port with a mock and a Postgres
implementation that pass the same contract scenarios. Its service validates app schemas and content documents with
Ajv 8 `Ajv2020` (strict, `x-schema-version` keyword), caching compiled validators. Routes live under `/api/apps`
(signed-in; app writes admin, content writes editors) and `/api/public/contents/{id}` (public, any-origin CORS, no
store). Two ports are wired in `app.ts`/`repositories.ts`: apps asks "does this language exist?" (atomically, with
the language row locked), and languages counts app contents in its delete guard. The mount table learns two generic
options: `jsonLimit` (5 MB for `/api/apps`, parsed after authentication) and `anyOrigin`. `PUBLIC_API_BASE` becomes a
server variable for `publicUrl`. The seed adds Feed The Monster with its schema and an English starter content.

**v2 (contract §4)**: an injectable `SchemaFetcher` (the real one over the platform `fetch`: 10 s, 5 MB, 3 redirects,
no credentials) lets `POST /api/apps` omit `schema` and adds `POST /api/apps/{id}/schema/reload`; a nullable
`schema_fetched_at` column (migration `0012`); full apps add the derived `schemaUrl` and `schemaFetchedAt`; fetch
problems are 422 `SCHEMA_FETCH_FAILED` through a generic `UnprocessableEntityError`.

## Technical Context

**Language/Version**: TypeScript 6 on Node.js ≥ 22 (ES modules)

**Primary Dependencies**: Express 5, Zod 4, drizzle-orm 0.45.3 / pg 8.23.0; new: `ajv` ^8.20.0 (research R1); the
schema fetcher uses the platform `fetch` (no new dependency, research R9)

**Storage**: PostgreSQL 16 (local) or in-memory mocks

**Testing**: Jest + jest-cucumber + supertest; `npm test` (mocks), `npm run test:db` (Postgres)

**Target Platform**: Node server (Cloud Run when deployed), developer machines

**Project Type**: web service (REST API)

**Performance Goals**: a 2 MB document validated and stored in well under a second; compiled validators reused

**Constraints**: no DB foreign keys; contract behaviour, project form; no native builds

**Scale/Scope**: 1 feature, 2 tables, 12 operations, 1 env variable, 2 generic mount options, 1 injected fetcher

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I. Feature-Driven | Everything in `src/features/apps/`; languages ↔ apps through ports wired in `app.ts` and `repositories.ts`; body-limit and any-origin CORS are generic mount options in `app.ts`/`src/shared/http/cors.ts` | PASS |
| II. Strict Types | Records `$inferSelect`; inputs `z.infer`; Ajv results narrowed from `unknown`; no `any` | PASS |
| III. BDD, test-first | `apps.api.feature` (every route and status), `apps.service.feature`, `apps.repository.feature` (mock + Postgres), `apps.schema-fetcher.service.feature` (stubbed `fetch`, no network), language-references and CORS scenarios; Red first in every task | PASS |
| IV. Validated boundaries | Params, query, bodies with Zod; `PUBLIC_API_BASE` in `loadEnv`; fetched schemas parsed as `unknown` and narrowed; errors via `AppError` (new `UnprocessableEntityError`, 422, carrying `CONTENT_INVALID` or `SCHEMA_FETCH_FAILED`) | PASS |
| V. Typed persistence | Drizzle schema + generated migrations `0011_apps` and `0012_apps_schema_fetched_at` (0011 is never edited); access only in the repository | PASS |
| VI. Green build | Every task commit passes typecheck, lint, test:coverage ≥ 80 % and test:db | PASS |
| VII. Simplicity | `ajv` justified below; no format plugin (YAGNI) | PASS (see Complexity Tracking) |
| VIII. Atomic commits | 15 tasks (T001–T015), one commit each | PASS |

Post-design re-check: PASS.

## Project Structure

### Documentation (this feature)

```text
specs/010-app-management/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md  tasks.md
├── contracts/app-management-contract.md   # cross-project contract (copy)
├── contracts/apps-api.md                  # the API as implemented (for cl-cms-app)
└── checklists/requirements.md
```

### Source Code (repository root)

```text
src/features/apps/
  index.ts                       # appsModule(deps) → { apps, publicContents, countForLanguage }; exports
  apps.schema.ts                 # appsTable, appContentsTable
  apps.repository.ts             # port, records, outcomes, comparators
  apps.repository.mock.ts        # in-memory (languageExists + lockLanguage options)
  apps.repository.postgres.ts    # Drizzle; countAppContentRows; seedApps
  apps.fixtures.ts               # FTM app + English starter content (fixed ids)
  fixtures/ftm-content-schema.json, fixtures/ftm-english-starter.json
  apps.json-schema.ts            # Ajv: checkSchema, createValidatorCache, issue mapping
  apps.schema-fetcher.ts         # v2: schemaUrlOf, SchemaFetchError, createHttpSchemaFetcher
  apps.validation.ts             # Zod: params, query, bodies
  apps.types.ts                  # AppSummary, App, AppContentSummary, AppContent
  apps.service.ts                # rules, DTO mapping
  apps.routes.ts                 # /api/apps router, /api/public/contents router
  __tests__/                     # api, service, json-schema, repository (contract + mock + db)
src/features/languages/          # countAppContents port; 409 message
src/shared/data/repositories.ts  # apps repository; language lock + reference count include app contents
src/shared/http/errors.ts        # UnprocessableEntityError (422, code given)
src/shared/http/cors.ts          # anyOriginPaths
src/app.ts                       # Mount.jsonLimit, Mount.anyOrigin, publicApiBase, schemaFetcher; mounts
test/support/test-app.ts         # a stub schema fetcher per test context (served schemas, failures)
src/config/env.ts, app-options.ts # PUBLIC_API_BASE
docs/openapi.yaml                # every apps operation
```

**Structure Decision**: single project, feature-driven layout; one new feature folder.

## Design notes

- **Service**: `createAppsService({ repository, languageExists, now, generateId, validators })`. App create/update:
  `checkSchema(schema)` → version or 400. Content create: app (404) → `languageExists` pre-check (400) → validate
  (422) → insert (outcomes: no-app 404, no-language 400, taken 409). Content PATCH: content of this app (404) →
  merged document → validate against the app's current schema (422) → update with `schemaVersion` stamped.
- **Schema discovery (v2)**: app create without `schema`: name pre-check (409) → `fetchSchema(schemaUrlOf(url))`
  (`SchemaFetchError` → 422 `SCHEMA_FETCH_FAILED`) → `checkSchema` (400) → insert with `schemaFetchedAt = now()`.
  Reload: app (404) → fetch → check → `updateApp` with schema, version, `schemaFetchedAt`, `updatedAt`. Uploads set
  `schemaFetchedAt: null`.
- **Presentation**: `publicUrl` needs an origin; routes compute `publicBase(req)` (`PUBLIC_API_BASE` or
  `req.protocol://req.host`) and pass it to the service's content methods.
- **Body limit**: `Mount.jsonLimit` (R4). **CORS**: `Mount.anyOrigin` → `createCors({ anyOriginPaths })` (R5).
- **Language guard**: languages' `remove` checks lang content, then phonics, then `countAppContents` → 409
  "has app contents"; the repository's in-use fallback message names both.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| New runtime dependency `ajv` (VII) | The contract fixes Ajv 8 `Ajv2020` strict as the validator for app schemas and contents | Hand-written JSON Schema validation is out of the question; Zod cannot validate arbitrary user-supplied JSON Schemas |
| Admin regex patterns without a time limit (ReDoS, accepted MVP risk) | Contract §4: app schemas are arbitrary JSON Schemas compiled by Ajv | A linear-time engine (`re2`) needs a native build (constitution V); a safe-regex check or worker time budget is deferred (research R10) |
| Unrestricted outbound fetch (SSRF, accepted MVP risk) | Contract v2 §4: the API fetches `<app url>/content-schema.json` | Destination allowlists or private-range blocking are deferred by the contract; mitigated by admin-only access, GET only, no credentials, 10 s / 5 MB / 3 redirects |
| Repository outcome strings (`'taken'`, `'no-app'`, `'no-language'`, `'in-use'`) | References without foreign keys must be atomic with the write (FR-009, FR-010) | Check-then-write in the service races |
