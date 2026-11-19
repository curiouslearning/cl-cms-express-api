# Implementation Plan: Build a language's app list

**Branch**: `feature/029-language-apps` | **Date**: 2026-11-19 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-206](https://curiouslearning.atlassian.net/browse/CLT-206)

**Input**: Feature specification from `specs/029-language-apps/spec.md`

## Summary

A new feature folder `src/features/language-apps/` holds: `pickLiveVersion` (the single version chooser), a pure
builder `createLanguageAppsBuilder({ contentItems, engines, overrides }).build(langCode)` that groups a language's
language packs into apps, chooses each slot's version, applies overrides, computes problems, `visible`, order and the
visible count; and the `language_app_overrides` table with a read-only repository (mock + Postgres + fixtures +
contract). Engines gain `cacheable` (migration, record, API type, PATCH body, OpenAPI). Overrides are removed with
their language through the languages repository's existing `deleteDependents` hook (no FK, spec Q3).

## Technical Context

**Language/Version**: TypeScript (strict), Node.js 22, ES modules

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM + drizzle-kit on `pg`; no new dependency

**Storage**: PostgreSQL 16 (`DATA_SOURCE=postgres`), in-memory mocks (`mock`); two migrations `0024`, `0025`

**Testing**: Jest + jest-cucumber (Gherkin), supertest; `npm run test:db` for the contract and migrations

**Target Platform**: Linux server (Cloud Run)

**Project Type**: web service (REST API)

**Performance Goals**: one `build` = 6 parallel reads + in-memory work; well under 100 ms on the seeded catalogue

**Constraints**: no side effects in `build`; expand-only migrations; no feature imports another's internals

**Scale/Scope**: tens of engines, hundreds of packs, tens of languages

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Status |
| --- | --- | --- |
| I. Feature-driven | New folder `src/features/language-apps/` with `index.ts`; reads other features only via their public `index.ts` (types `ContentItemsRepository`, `EnginesRepository`, `ContentKind`, `Orientation`; `appKey`, `appId`, `iconPath` from `v2-format`). Cross-feature wiring (deleteDependents) in `src/shared/data/repositories.ts`. | Pass |
| II. Strict types | Record = `$inferSelect`; result types in `language-apps.types.ts`; engine PATCH input = `z.infer`. No `any`. | Pass |
| III. BDD, test-first | Service features for `pickLiveVersion` and the builder; repository contract (mock + Postgres); engines API/service/contract scenarios extended. **No `language-apps.api.feature`**: no route in this ticket (Complexity Tracking). | Pass with justified deviation |
| IV. Validated boundaries | PATCH body parsed with Zod; 400/403/404 via `AppError`s. | Pass |
| V. Typed persistence | Drizzle schema, generated migrations with downs and guards, expand-only, repository-only access, mock and Postgres pass one contract. | Pass |
| VI. Green build | Every task commit passes typecheck, lint, test:coverage (and test:db where it touches the DB). | Pass |
| VII. Simplicity | Builder deps are injected ports; no route or wiring before a consumer exists (YAGNI). | Pass |
| VIII. Atomic commits | 7 tasks, each green on its own, one commit each. | Pass |

Re-check after Phase 1: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/029-language-apps/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── language-apps-builder.md
│   └── engines-api.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
drizzle/
├── 0024_engine_cacheable.sql            + down/0024_engine_cacheable.sql
├── 0025_language_app_overrides.sql      + down/0025_language_app_overrides.sql
└── meta/ (journal + snapshots, generated)

src/features/engines/                    # changed: schema, types, validation, repository (+mock, +postgres),
                                         #   service, routes (unchanged shape), fixtures, __tests__/*
src/features/content-items/content-items.uploads.ts   # new engine row sets cacheable: true

src/features/language-apps/              # new
├── index.ts
├── language-apps.live-version.ts        # pickLiveVersion
├── language-apps.builder.ts             # createLanguageAppsBuilder, assemble, byListOrder
├── language-apps.types.ts
├── language-apps.schema.ts              # languageAppOverridesTable
├── language-apps.repository.ts          # LanguageAppOverridesRepository, record, byAppKey
├── language-apps.repository.mock.ts
├── language-apps.repository.postgres.ts # + deleteLanguageAppOverrides(tx, code), seedLanguageAppOverrides
├── language-apps.fixtures.ts
└── __tests__/
    ├── language-apps.live-version.feature / .steps.ts
    ├── language-apps.builder.feature / .steps.ts         # service-level, with mock repositories
    ├── language-apps.repository.feature
    ├── language-apps.repository.contract.ts
    ├── language-apps.repository.steps.ts
    └── language-apps.repository.db.steps.ts

src/shared/data/repositories.ts          # languageAppOverrides in Repositories; deleteDependents composes
src/shared/db/schema.ts, seed.ts         # table + seed
docs/openapi.yaml                        # Engine.cacheable, PATCH body
```

**Structure Decision**: one new feature folder following the `languages` / `engines` layout, without routes.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| No `language-apps.api.feature` (Principle III) | The feature has no HTTP route in this ticket; T12 adds routes and their API scenarios. Behaviour is covered by service-level scenarios over the mock repositories and a repository contract on both implementations. | Adding a route just to test it would decide T12's URL, roles and shape now (YAGNI, and a contract T12 might have to break). |

## Phase 0 / Phase 1 outputs

- [research.md](research.md): R1 to R13 (versions, AC3 guard, app key/id, slots, readiness, titles, ordering, no FK,
  repository surface, `cacheable`, no wiring, reads, seed).
- [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md).

## Hand-offs

- **cl-cms-app** (route via orchestrator): `Engine` gains `cacheable: boolean`; `PATCH /api/engines/:slug` accepts
  `cacheable`. Nothing breaks if the app ignores it.
- **T6 / T12 / T19**: wire `createLanguageAppsBuilder` in `src/app.ts` with `repos.contentItems`, `repos.engines`,
  `repos.languageAppOverrides`.
