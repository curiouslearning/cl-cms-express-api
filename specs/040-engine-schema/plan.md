# Implementation Plan: One gameplay data schema per engine

**Branch**: `claude/clt-133-engine-schema-790297` (from `origin/main` at `7e04829`) | **Date**: 2026-12-02 |
**Spec**: [spec.md](spec.md)

**Jira**: [CLT-133](https://curiouslearning.atlassian.net/browse/CLT-133) · Roadmap Stage 2, F9

**Input**: [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/engine-schema-contract.md](contracts/engine-schema-contract.md), [quickstart.md](quickstart.md).

## Summary

A nullable, unique `apps.engine_slug` links a schema app to one engine (expand-only migration with a guarded down).
The apps feature accepts `engineSlug` on create and patch (admin), checks the engine through an `engineExists` port and
refuses a second link with 409 `ENGINE_ALREADY_LINKED`; every app response and the MCP `apps_list` carry it. The engines
feature answers `GET /api/engines/{slug}/schema` through a `gameplaySchemaOf` port wired in `src/app.ts` to the apps
module. No change to schema versions, contents, validation, the public endpoint or requirements.

## Technical Context

**Language/Version**: TypeScript (strict, `exactOptionalPropertyTypes`), Node.js >= 22

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM; nothing added

**Storage**: PostgreSQL 16 (one nullable column and one unique constraint on `apps`), or the in-memory mocks

**Testing**: Jest + jest-cucumber: API scenarios (supertest), service scenarios, the apps repository contract (mock in
`npm test`, Postgres in `npm run test:db`), the OpenAPI contract test, the MCP scenarios, the migrations/down-file check

**Target Platform**: the CMS API (`cl-cms-express-api`)

**Project Type**: web service

**Performance Goals**: none new; the engine read is one app lookup by engine plus the existing active-version read

**Constraints**: expand/contract (the previous image ignores the column); no feature imports another's internals; the
engine slug check runs before any write

**Scale/Scope**: one column, two body fields, one route, one MCP output field

**Fast mode** (temporary, agreed by George for this card): each task commit runs `npm run typecheck`,
`npx eslint <changed files>` and targeted `npx jest <paths>` on the host (Node 22, `DATA_SOURCE=mock`); the full suite,
coverage and `npm run test:db` run in CI on the PR. Recorded in every commit body.

## Constitution Check

| Principle | Status |
|---|---|
| I. Feature-driven | PASS. The link lives in the apps feature; the engine read lives in the engines feature and gets the schema through a port (`gameplaySchemaOf`) wired in `src/app.ts`; engines imports only the `SchemaVersion` type from `@/features/apps` (public index, as `content-items` imports `EnginesRepository`) |
| II. Strict types | PASS. `AppRecord` stays `$inferSelect`; inputs from Zod (`z.infer`); no `any` |
| III. BDD, test-first | PASS. Each task writes its scenarios first and sees them fail |
| IV. Validated boundaries | PASS. `engineSlug` parsed by Zod; unknown engine 400, link conflict 409 via `CodedConflictError` |
| V. Typed persistence | PASS. Generated migration with a guarded down; mock and Postgres pass one repository contract; the unique constraint makes the link atomic |
| VI. Green build | Fast mode per task (above); full gates in CI before merge |
| VII. Simplicity | PASS. A link instead of moving schemas; no new dependency |
| VIII. Atomic commits | PASS. One commit per task |

## Project Structure

### Documentation (this feature)

```text
specs/040-engine-schema/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/engine-schema-contract.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
drizzle/0032_app_engine_link.sql (+ meta snapshot, journal) and drizzle/down/0032_app_engine_link.sql
src/shared/db/rows.ts                         # uniqueViolationConstraint(error)
src/features/apps/
  apps.schema.ts                              # engineSlug column + apps_engine_slug_unique
  apps.repository.ts / .mock.ts / .postgres.ts # 'engine-taken' outcome, findAppByEngine
  apps.fixtures.ts                            # engineSlug: null (fixtures stay unlinked)
  apps.validation.ts                          # engineSlug on create/patch
  apps.service.ts                             # engineExists port, link rules, engineSchema(slug)
  apps.types.ts                               # AppSummary.engineSlug, EngineGameplaySchema
  index.ts                                    # deps + export of the engine-schema reader and types
  mcp/apps.tool-schemas.ts, mcp/apps.tools.ts # engineSlug in apps_list
  __tests__/…                                 # repository contract, service, API, MCP scenarios
src/features/engines/
  engines.service.ts / engines.routes.ts / engines.types.ts / index.ts  # GET /:slug/schema via the port
  __tests__/engines.api.feature, engines.service.feature
src/app.ts                                    # the two ports
docs/openapi.yaml, docs/mcp-tools.md, README.md
```

**Structure Decision**: extend the existing apps and engines features (ENHANCE, per Miguel's code recommendation); no new
feature folder.

## Migration numbering

`main` was at `0029` when this branch started, so the migration was first generated as `0030_app_engine_link`. After
CLT-220 (#28, `0030_revision_rollback_of`) and CLT-185 (#30, `0031_user_ids`) merged, T011 regenerated it as
`0032_app_engine_link` (`npm run db:generate`, no hand edits to the drizzle meta). The down file and its guard kept their
content.

## Complexity Tracking

None.
