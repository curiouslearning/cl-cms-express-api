# Implementation Plan: Publish v2 content and record revisions

**Branch**: `feature/032-revisions` | **Date**: 2026-11-20 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-209](https://curiouslearning.atlassian.net/browse/CLT-209)

**Input**: Feature specification from `specs/032-revisions/spec.md`. Q1 (partial write) follows recommendation A
unless Miguel picks B.

## Summary

A new feature `src/features/revisions/` adds `POST /api/revisions` (session-only, editor roles) and
`GET /api/revisions/live` (any signed-in user). Publish takes the single `running` slot in a new `revisions` table
(number = max + 1; partial unique index; 10-minute stale rule), loads a snapshot of the CMS (languages + spec 029 app
lists), calls the spec 031 generator, refuses an empty index, checks that every referenced pack manifest and icon
exists in the server-configured content bucket, writes the language files and then `index.json` with
`application/json` and `Cache-Control: public, max-age=60`, calls a `CdnPurger` (new shared port, no-op
implementation), and records the outcome on the revision row. Every refusal after the slot is taken records a
`failed` revision.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22, ES modules

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM (`pg`). No new dependency. Uses `@/features/v2-publish`,
`@/features/v2-format`, `@/features/language-apps`, `@/features/languages` (public `index.ts` only).

**Storage**: PostgreSQL 16 (`revisions` table, migration `0027_revisions`); the content bucket through
`Repositories.contentObjects` (spec 027).

**Testing**: Jest + jest-cucumber (API, service, repository contract on mock and Postgres, contract test)

**Target Platform**: the API server (test VM today)

**Project Type**: web service

**Performance Goals**: one publish in a few seconds for tens of languages: one snapshot load, one validator compile
per process, existence checks at most 8 in parallel, a handful of small writes.

**Constraints**: synchronous in the request; `index.json` written last and only when everything before succeeded;
bearer tokens never publish.

**Scale/Scope**: ~600 lines of source, 4 Gherkin features (+1 contract scenario), 1 migration.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check |
| --- | --- |
| I. Feature-driven | New folder `src/features/revisions/` with `index.ts` as its surface. Other features only through their `index.ts`; the snapshot loader receives repositories from `src/app.ts`. The purger port is cross-cutting infrastructure in `src/shared/cdn/` with no business logic. ✅ |
| II. Strict types | `RevisionRecord = $inferSelect`; json columns typed with `$type<…>()`; request body from `z.infer`; public `Revision` in `revisions.types.ts`. No `any`, no `!`. ✅ |
| III. BDD, test-first | API, service and repository-contract features (mock + Postgres), plus a contract-test scenario; written first, seen red inside each task. ✅ |
| IV. Validated boundaries | Body parsed with a strict Zod schema; errors are `AppError` subclasses (`UnprocessableEntityError`, `CodedConflictError`, feature 503 errors); 201 + `Location` on create. ✅ |
| V. Persistence | Drizzle table, generated migration + guarded down, expand-only; mock and Postgres repositories pass one contract; unique violations via `src/shared/db/rows.ts`. ✅ |
| VI. Green build | typecheck, lint, test:coverage at each task commit; `test:db` for the tasks touching the database. ✅ |
| VII. Simplicity | No new dependency; one table; purger is a one-method interface; clock, store, purger and loader injected. ✅ |
| VIII. Atomic commits | 7 tasks, each green on its own (tasks.md). ✅ |

Re-check after design: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/032-revisions/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/revisions-api.md
├── checklists/requirements.md
├── evidence/session-guard.md      # written by T007 (AC17 mutation record)
└── tasks.md
```

### Source Code

```text
src/shared/cdn/cdn-purger.ts                        # NEW: CdnPurger, createNoopCdnPurger
src/features/revisions/                             # NEW
  index.ts                                          # revisionsModule(deps) → Router; exports repository factories,
                                                    # revisionsTable, createV2SnapshotLoader, types
  revisions.routes.ts                               # POST / (sessionOnly, editorOnly), GET /live
  revisions.service.ts                              # createRevisionsService(deps): publish(by), live()
  revisions.snapshot.ts                             # createV2SnapshotLoader(deps)
  revisions.errors.ts                               # PublishWriteFailedError, StorageUnavailableError (503)
  revisions.repository.ts                           # RevisionsRepository, RevisionRecord, StartResult
  revisions.repository.mock.ts
  revisions.repository.postgres.ts
  revisions.fixtures.ts                             # []
  revisions.schema.ts                               # revisionsTable + revisions_one_running
  revisions.validation.ts                           # publishRequestSchema
  revisions.types.ts                                # REVISION_STATES, Revision, LiveRevision, MissingFile
  __tests__/
    revisions.repository.feature / .contract.ts / .steps.ts / .db.steps.ts
    revisions.service.feature / .steps.ts
    revisions.snapshot.feature / .steps.ts
    revisions.api.feature / .steps.ts
drizzle/0027_revisions.sql (+ meta), drizzle/down/0027_revisions.sql
src/shared/db/schema.ts                             # + revisionsTable
src/shared/data/repositories.ts                     # + revisions
src/app.ts                                          # CmsDeps + cdnPurger, now; mount /api/revisions
docs/openapi.yaml                                   # createRevision, getLiveRevision, schemas
src/shared/http/__tests__/contract.feature/.steps.ts  # AC17 negative scenario
src/features/language-apps/language-apps.live-version.ts (+ .feature)  # guard list + revisions
test/support/api-steps.ts, test/support/test-app.ts # R10 steps, purger fake, fixed clock
src/shared/db/__tests__/rollback.db.feature, scripts.db.feature  # head → 0027_revisions, of 28
```

**Structure Decision**: follow the ticket (`src/features/revisions/`), not spec 031's hand-off (`v2-publish`): spec
031's C-003 test keeps `v2-publish` free of repositories, clocks and the database (research R0, R1).

## Design notes

- **Wiring** (`buildCms`): `revisionsModule({ repository: repos.revisions, contentObjects: repos.contentObjects,
  purger: cdnPurger ?? createNoopCdnPurger(), now: now ?? (() => new Date()), loadSnapshot:
  createV2SnapshotLoader({ languages: repos.languages, contentItems: repos.contentItems, engines: repos.engines,
  overrides: repos.languageAppOverrides }) })`, mounted `{ path: '/api/revisions', access: 'signed-in' }` next to
  `/api/publishing`. `server.ts` needs no change (it passes nothing new; defaults apply).
- **Flow**: research R6. **Status codes**: research R7. **Lock**: research R3.
- **Write order**: the generator's map order is language files in index order, then the index (spec 031 FR-009); the
  service still builds the order explicitly (`[...languagePaths, indexPath()]`) rather than relying on map order.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| T7 code in `src/features/revisions/`, not `src/features/v2-publish/` as spec 031 planned | Spec 031's C-003 test forbids repositories, `Date` and `@/shared/db` in `v2-publish`; the ticket names `revisions`. | Relaxing spec 031's purity test would weaken the guarantee that preview and publish share a pure generator. |
| Failed attempts consume revision numbers | One row per attempt gives the audit trail AC3/AC6/AC8 ask for and a simple lock (the running row). | Allocating the number only on success would need a second counter and leave failed attempts unnumbered. |

## Phase 0 / Phase 1 outputs

- [research.md](research.md): R0 (ticket vs code) to R11.
- [data-model.md](data-model.md), [contracts/revisions-api.md](contracts/revisions-api.md), [quickstart.md](quickstart.md).

## Hand-offs

- **cl-cms-app** (separate ticket): a Publish button calling `POST /api/revisions` (session cookie), showing 201 /
  409 / 422 `MISSING_FILES` list / 503; a live status from `GET /api/revisions/live`. Contract in
  `contracts/revisions-api.md`.
- **CLT-216**: implement `CdnPurger` (real purge) and pass it through `CmsDeps.cdnPurger` in `server.ts`.
- **CLT-220**: history/rollback can read `files` from revision rows (`findByNumber`); restoring language files after a
  partial failure (Q1 option B) fits there.
- **CLT-223**: removing `src/features/publishing` does not affect this feature.
- **Miguel**: Q1 (partial write) — default A.
