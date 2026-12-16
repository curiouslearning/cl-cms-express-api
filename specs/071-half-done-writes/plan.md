# Implementation Plan: Writes that finish or fail cleanly

**Branch**: `issue-71` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/071-half-done-writes/spec.md` (Git Issue #71)

## Summary

Six small fixes in five features, each reusing a pattern the code already has. Publish and rollback record a revision
whose files went live but whose record failed as `failed` with the new code `PUBLISH_NOT_RECORDED` and answer 503
saying the files are live (research R1). Removing a user catches a failed clean-up as a re-add does and answers 204
(R2). The deprecated app PATCH with a schema writes the version and the app's change in one repository transaction,
like `insertApp` (R3). The gameplay document PATCH runs its checks before adopting the previous release's write (R4).
The forced version delete forwards the service's `publicFilesKept` (R5). An empty language PATCH answers the language
without asking for a rebuild (R6).

## Technical Context

**Language/Version**: TypeScript 6 (strict), Node 22

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM (existing); no new dependency

**Storage**: PostgreSQL 16, unchanged; no migration (head `0034_session-token-expiry`)

**Testing**: Jest with `jest-cucumber`: service scenarios on fakes, the apps repository contract on the mock and
Postgres, API scenarios on the mocks and on Postgres

**Target Platform**: the CMS API container (Linux)

**Project Type**: web service (REST and MCP)

**Performance Goals**: none new. The document PATCH adds one read (the names in the resulting language) before the
adoption; the app PATCH holds the app row lock across both of its writes.

**Constraints**: no change to the web app, infra, the published files or any table

**Scale/Scope**: six code tasks of a few to some tens of lines each, two document tasks

## Constitution Check

| Principle | Check |
|---|---|
| I. Feature-driven architecture | Changes stay inside `revisions`, `users`, `apps`, `content-items` and `languages`; `src/app.ts` only rewords a log line it wires. No new cross-feature import. ✅ |
| II. Strict types | The new repository write uses `AppPatch`, `NewSchemaVersion`, `InsertSchemaVersionOptions` and `SchemaVersionWrite`; the new error is an `AppError` subclass. ✅ |
| III. BDD, test-first | Every task's scenarios fail first on `develop` (research R8); the apps repository contract gains scenarios both stores pass. Scenarios go in existing files (no service-level file is renamed here; Git Issue #73 renames some). ✅ |
| IV. Validated boundaries | No new input. The new answer is a typed `AppError` (503, like the other storage failures). ✅ |
| V. Typed persistence | No schema change. The combined write is atomic in Postgres (one transaction) and in the mock (one tick), and both pass the same contract. ✅ |
| VI. Green build gate | The gates at every task commit (Principle VIII), with the arrangement Bernhard picks (research R10). ✅ |
| VII. Simplicity | Reuses `failRevision`'s write, `PUBLISH_TAKEN_OVER`'s fields, `reactivate`'s catch, `insertApp`'s transaction, `writeSchemaVersion`, and the apps feature's empty-patch rule. ✅ |
| VIII. Atomic task commits | One commit per task (T001 to T006 code, T007 DEVSPEC, T008 TESTSPEC), each with its `[X]`; each code task carries its own `docs/openapi.yaml` lines (research R7). ✅ |

Post-design re-check: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/071-half-done-writes/
├── spec.md
├── plan.md
├── research.md
├── quickstart.md
├── contracts/
│   └── answers.md
├── checklists/
│   └── requirements.md
└── tasks.md
```

No `data-model.md`: no table or column changes. The one new value (a `failed` revision's error code) is in
[contracts/answers.md](contracts/answers.md).

### Source Code (repository root)

```text
src/features/users/
├── users.service.ts                         remove catches the clean-up (T001)
└── __tests__/users.service.feature, .steps.ts   (T001)
src/app.ts                                   the clean-up warning names removal and re-add (T001)
src/features/content-items/
├── content-items.routes.ts                  forwards publicFilesKept (T002)
└── __tests__/content-items.delete.*         (T002)
src/features/languages/
├── languages.service.ts                     empty patch: no write, no rebuild (T003)
└── __tests__/languages.service.feature, languages.api.feature   (T003)
src/features/revisions/
├── revisions.errors.ts                      PublishNotRecordedError (T004)
├── revisions.service.ts                     run: the record failure (T004)
└── __tests__/revisions.service.feature, .steps.ts   (T004)
src/shared/http/__tests__/contract.feature   the revisions codes list (T004)
src/features/apps/
├── apps.repository.ts                       the combined write's signature (T005)
├── apps.repository.postgres.ts              one transaction, writeSchemaVersion reused (T005)
├── apps.repository.mock.ts                  one tick, insertSchemaVersion reused (T005)
├── apps.schema-versions.service.ts          rule 1 and the outcome mapping shared (T005)
├── apps.service.ts                          updateApp (T005); updateContent's order (T006)
└── __tests__/apps.repository.feature, .contract.ts, apps.api.feature, apps.startup.api.feature   (T005, T006)
docs/openapi.yaml                            deleteUser (T001), publicFilesKept (T002), PUBLISH_NOT_RECORDED (T004)
docs/specs/DEVSPEC.md, TESTSPEC.md           living documents (T007, T008)
```

**Structure Decision**: no new feature folder; each fix stays in the feature that owns the write.

## Living documents

| Document | Change | Task |
|---|---|---|
| `PRD.md` | unchanged: R-03, R-06, R-19, R-22, R-24, R-32 and R-34 already say what this makes true | none |
| `DEVSPEC.md` | 10.2 remove; 12.2 empty update; 16.1 forced delete's answer; 19.3 app PATCH and document PATCH order; 25.1 the new 503; 25.2 step 7 the record failure | T007 |
| `TESTSPEC.md` | counts of the touched features (sections 8, 11, 15, 18, 24, 31), section 1's totals, 39 if a row gains a feature, 42's pass count | T008 |
| `UISPEC.md` | unchanged: no page the API serves changes | none |

## Complexity Tracking

| Item | Why | Simpler alternative rejected because |
|---|---|---|
| A new repository write for the app PATCH | The version and the change must share one transaction (FR-008) | Checking more before the two writes still leaves the gap between them |
| A name read before the document PATCH's adoption | A taken name is the likeliest refusal of a rename, and today it comes after the adoption (FR-010) | Leaving it to the database alone keeps the adopted version on every such refusal |
| A read of the revision when the fallback record finds it finished | The answer must say what happened (FR-003) | Answering `PUBLISH_NOT_RECORDED` regardless could tell the editor a published revision wasn't recorded |
| `docs/openapi.yaml` in code tasks, not the DEVSPEC task | `contract.feature` ties the revisions codes to the Error schema's list | A code task without it fails its gates |
