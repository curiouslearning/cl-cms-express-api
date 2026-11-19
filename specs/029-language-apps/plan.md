# Implementation Plan: Build a language's app list

**Branch**: `feature/029-language-apps` | **Date**: 2026-11-19 (review fixes 2026-11-19) | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-206](https://curiouslearning.atlassian.net/browse/CLT-206)

**Input**: Feature specification from `specs/029-language-apps/spec.md`

## Summary

A new feature folder `src/features/language-apps/` holds:

- `pickLiveVersion` (the single version chooser) and `LIVE_VERSION_GUARDED_FOLDERS` (folders a test keeps free of other
  version choosers);
- a thin loader `loadLanguageAppsInputs(deps, langCodes?)` (six parallel reads) and a pure assembler
  `assembleLanguageApps(inputs, langCode)` that groups a language's packs into apps, chooses each slot's version, fills
  the game URL, checks the user type, applies overrides, computes problems, `visible` (= "the generator will publish
  it"), order and the visible count; `createLanguageAppsBuilder(deps).build(code)` wraps both;
- the `language_app_overrides` table (CHECK on state, no FK) with a read-only repository (mock + Postgres + mock-only
  fixtures + contract).

Engines gain `cacheable` (migration, record, API type, PATCH body, OpenAPI). Overrides are removed with their language
through the languages repository's existing `deleteDependents` hook (no FK, spec Q3).

## Technical Context

**Language/Version**: TypeScript (strict), Node.js 22, ES modules

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM + drizzle-kit on `pg`; no new dependency

**Storage**: PostgreSQL 16 (`DATA_SOURCE=postgres`), in-memory mocks (`mock`); two migrations `0024`, `0025`

**Testing**: Jest + jest-cucumber (Gherkin), supertest; `npm run test:db` for the contract and migrations

**Target Platform**: Linux server (Cloud Run)

**Project Type**: web service (REST API)

**Performance Goals**: one load = 6 parallel reads; assembling is in memory; an all-languages run loads once

**Constraints**: no side effects; expand-only migrations; no feature imports another's internals; ordering independent
of the host locale

**Scale/Scope**: tens of engines, hundreds of packs, tens of languages

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Status |
| --- | --- | --- |
| I. Feature-driven | New folder `src/features/language-apps/` with `index.ts`; reads other features only via their public `index.ts` (types `ContentItemRecord`, `ContentItemsRepository`, `EngineRecord`, `CoreRecord`, `EnginesRepository`; `appKey`, `appId`, `iconPath`, `USER_TYPES`, `PackKind`, `UserType`, `Orientation` from `v2-format`). Cross-feature wiring (deleteDependents) in `src/shared/data/repositories.ts`; ordering uses the shared `compareText`. | Pass |
| II. Strict types | Record = `$inferSelect`; result types in `language-apps.types.ts`; engine PATCH input = `z.infer`. No `any`. | Pass |
| III. BDD, test-first | Service features for `pickLiveVersion`, the assembler (plain inputs) and the loader (mock repositories); repository contract (mock + Postgres); engines API/service/contract scenarios extended. **No `language-apps.api.feature`**: no route in this ticket (Complexity Tracking). | Pass with justified deviation |
| IV. Validated boundaries | PATCH body parsed with Zod; 400/403/404 via `AppError`s. | Pass |
| V. Typed persistence | Drizzle schema, generated migrations with downs and guards (0024 default-aware), expand-only, repository-only access, mock and Postgres pass one contract. | Pass |
| VI. Green build | Every task commit passes typecheck, lint, test:coverage, and test:db where it touches the DB (the head-migration assertions move with each migration). | Pass |
| VII. Simplicity | Builder deps are injected ports; no route or wiring before a consumer exists (YAGNI). | Pass |
| VIII. Atomic commits | 8 tasks, each green on its own, one commit each. | Pass |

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
                                         #   service, fixtures, __tests__/*
src/features/content-items/content-items.uploads.ts   # new engine row sets cacheable: true

src/features/language-apps/              # new
├── index.ts
├── language-apps.live-version.ts        # pickLiveVersion, LIVE_VERSION_GUARDED_FOLDERS
├── language-apps.inputs.ts              # LanguageAppsInputs, loadLanguageAppsInputs
├── language-apps.assemble.ts            # assembleLanguageApps, byListOrder, fillUrl
├── language-apps.builder.ts             # createLanguageAppsBuilder (load + assemble)
├── language-apps.types.ts
├── language-apps.schema.ts              # languageAppOverridesTable (+ CHECK)
├── language-apps.repository.ts          # LanguageAppOverridesRepository, record
├── language-apps.repository.mock.ts
├── language-apps.repository.postgres.ts # + deleteLanguageAppOverrides(tx, code)
├── language-apps.fixtures.ts            # mock-only
└── __tests__/
    ├── language-apps.live-version.feature / .steps.ts
    ├── language-apps.assemble.feature / .steps.ts        # plain inputs
    ├── language-apps.load.feature / .steps.ts            # mock repositories
    ├── language-apps.repository.feature
    ├── language-apps.repository.contract.ts
    ├── language-apps.repository.steps.ts
    └── language-apps.repository.db.steps.ts

src/shared/data/repositories.ts          # languageAppOverrides in Repositories; deleteDependents composes
src/shared/data/__tests__/language-references.*   # cascade scenarios
src/shared/db/schema.ts                  # table
src/shared/db/__tests__/rollback.db.feature, scripts.db.feature   # head migration moves to 0024, then 0025
docs/openapi.yaml                        # Engine.cacheable, PATCH body
```

**Structure Decision**: one new feature folder following the `languages` / `engines` layout, without routes.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| No `language-apps.api.feature` (Principle III) | The feature has no HTTP route in this ticket; T12 adds routes and their API scenarios. Behaviour is covered by service-level scenarios and a repository contract on both implementations. | Adding a route just to test it would decide T12's URL, roles and shape now (YAGNI). |

## Phase 0 / Phase 1 outputs

- [research.md](research.md): R1 to R17.
- [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md).

## Hand-offs

- **cl-cms-app** (route via orchestrator): `Engine` gains `cacheable: boolean`; `PATCH /api/engines/:slug` accepts
  `cacheable`. Nothing breaks if the app ignores it.
- **cl-cms-app, T008 (tracked in [CLT-238](https://curiouslearning.atlassian.net/browse/CLT-238))**: a language pack
  upload (`POST /api/content-items`, `kind=lang`) now needs the `icon` file and is refused with 400 "A language pack
  needs its icon. Attach a PNG as the "icon" field." without it. The upload form still marks the icon optional; it
  should require it and block the submit, because the API only refuses after the whole ZIP has been streamed.
- **T6 (generator) / T12 / T19**: wire the loader/assembler in `src/app.ts` with `repos.contentItems`, `repos.engines`,
  `repos.languageAppOverrides`. T6 loads once per run and publishes exactly the visible apps. **T6 and T19 add their
  feature folders to `LIVE_VERSION_GUARDED_FOLDERS`.**
- **T6 go-live depends on CLT-205**: until pre-028 packs are backfilled, their apps are invisible (Q4).
- **T12**: override writes lock the language (`lockLanguageForShare` on Postgres, `lockLanguage` in the mock) like
  phonics and app-content writes; titles are trimmed; Zod limits state to `APP_STATES`.
- **T13**: shows problems by code with their detail, and unknown codes generically (the union is open); labels the
  default title; shows `off` in the main list and `removed` apart (spec "State").
- **Jira**: if Miguel accepts Q2 and Q3, AC3 ("v2 code") and AC12 ("deleted with the language, no FK") are reworded on
  the ticket.
