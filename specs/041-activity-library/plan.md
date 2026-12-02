# Implementation Plan: Activity library, three tiers (engine / core / lang)

**Branch**: `claude/clt-132-activity-library-971ce7` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/041-activity-library/spec.md` (CLT-132, F6)

## Summary

A new read-only feature, `src/features/activity-library/`, builds the three-tier tree (engine → book → language) from
engines, cores, slug reservations, content items and language names, and two details: one engine (versions, settings,
requirements) and one lang tier (versions, the language app and its library check). It has no table, no repository,
no migration and no write route. It reaches other features only through ports wired in `src/app.ts`. The
language-assets feature gains one function, `checkOne(app, langCode)`, that runs and shapes one app's check exactly as
its asset set does. The web page is a hand-off in the spec.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node.js 22

**Primary Dependencies**: Express 5, Zod (existing); no new dependency

**Storage**: none of its own (reads through other features' repositories and services)

**Testing**: Jest + jest-cucumber: a service feature with fakes, an API feature through the whole app (mock data), the
contract test against `docs/openapi.yaml`, the architecture test

**Target Platform**: the existing API server

**Project Type**: web service (one feature folder)

**Performance Goals**: the tree is built from one read of each source (engines, cores, two reservation lists, content
items, languages); the lang detail opens one language's library once

**Constraints**: expand only: no existing route, answer or rule changes (FR-031); fast mode gates (see tasks.md)

**Scale/Scope**: tens of engines and books, hundreds of lang tiers, thousands of versions

## Constitution Check

| Principle | Check |
|---|---|
| I. Feature-driven architecture | New folder with `index.ts` as its composition root; cross-feature reads are ports (`engines`, `contentItems`, `languageNames`, `language`, `requirementsOf`, `appOf`, `checkApp`) wired in `app.ts`; only public `index.ts` types are imported. ✅ |
| II. Strict types | Public types in `activity-library.types.ts`; params and query parsed with Zod; input types from `z.infer`. ✅ |
| III. BDD, test-first | Service and API `.feature` files written first and seen failing; language-assets gets a service scenario for `checkOne`. ✅ |
| IV. Validated boundaries | Engine/book slugs and the language code parsed with the same rules as the engines and languages features; 400/404 via `AppError`s. ✅ |
| V. Typed persistence | No schema change, no migration. ✅ (N/A) |
| VI. Green build gate | Fast mode (agreed by George): typecheck, lint on changed files, targeted tests per commit; full suite and `test:db` in CI. Recorded in each commit body. ✅ (temporary deviation, agreed) |
| VII. Simplicity | Pure functions build the tree; no cache; no new dependency. ✅ |
| VIII. Atomic task commits | One commit per task with its tests and `[X]`. ✅ |

Post-design re-check: unchanged, no violation.

## Project Structure

### Documentation (this feature)

```text
specs/041-activity-library/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/activity-library-api.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/features/activity-library/
  index.ts                         # activityLibraryModule(deps): Router; public types
  activity-library.types.ts        # ActivityLibrary, ActivityEngine, ActivityBook, ActivityLanguage, TierSummary, TierVersion, details
  activity-library.tree.ts         # pure: buildTree(sources) and the slot/version helpers
  activity-library.service.ts      # createActivityLibraryService(deps): tree(), engine(slug), lang(engine, book, code)
  activity-library.validation.ts   # params/query schemas
  activity-library.routes.ts       # three GET routes, no role guard
  __tests__/
    activity-library.service.feature / .steps.ts
    activity-library.api.feature / .steps.ts
src/features/language-assets/      # + checkOne(app, langCode) on the service and the module
src/app.ts                         # wire the ports; mount /api/activity-library (signed-in)
docs/openapi.yaml                  # three operations and their schemas
```

**Structure Decision**: one new feature folder without repository files (a read model, like `language-assets`).

## Complexity Tracking

None.
