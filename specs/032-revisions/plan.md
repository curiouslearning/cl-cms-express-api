# Implementation Plan: Publish v2 content and record revisions

**Branch**: `feature/032-revisions` | **Date**: 2026-11-20 (review applied 2026-11-20) | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-209](https://curiouslearning.atlassian.net/browse/CLT-209)

**Input**: Feature specification from `specs/032-revisions/spec.md`, approved 2026-11-20. Miguel decided Q1 (A),
Q-a (yes), Q-b (email only) and Q-c (yes).

## Summary

A new feature `src/features/revisions/` adds `POST /api/revisions` (session-only, editor roles) and
`GET /api/revisions/live` (any signed-in user: the live revision and any running publish). Publish takes the single
`running` slot in a new `revisions` table (number = max + 1; partial unique index; 10-minute stale rule; the bucket
recorded), loads a snapshot of the CMS (languages + spec 029 app lists via a new `buildAll`), calls the spec 031
generator, refuses an empty index, checks that every referenced pack manifest and icon exists in the
server-configured content bucket, then — fenced by "do I still hold my revision, is the server not shutting down" —
writes the language files and then `index.json` with `application/json` and `Cache-Control: public, max-age=60`,
calls a `CdnPurger` (new shared port, no-op implementation), and records the outcome with a conditional update.
Every refusal after the slot is taken records a `failed` revision.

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
per service, existence checks at most 8 in parallel, a handful of small writes; status reads never load `files`.

**Constraints**: synchronous in the request; `index.json` written last and only when everything before succeeded and
the publish still holds its revision; bearer tokens never publish.

**Scale/Scope**: ~700 lines of source, 6 Gherkin features (+1 contract scenario, +1 builder scenario), 1 migration.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check |
| --- | --- |
| I. Feature-driven | New folder `src/features/revisions/` with `index.ts` as its surface. Other features only through their `index.ts`; the snapshot loader receives the languages repository and the language-apps builder from `src/app.ts`. The purger port is cross-cutting infrastructure in `src/shared/cdn/` with no business logic. ✅ |
| II. Strict types | `RevisionRecord = $inferSelect`, `RevisionHead = Omit<…, 'files'>`; json columns typed with `$type<…>()`; request body from `z.infer`; public `Revision` in `revisions.types.ts`. No `any`, no `!`. ✅ |
| III. BDD, test-first | API, service, repository-contract (mock + Postgres), start-retry, snapshot and builder scenarios, plus a contract-test scenario; written first, seen red inside each task. ✅ |
| IV. Validated boundaries | Body parsed with a strict Zod schema; errors are `AppError` subclasses (`UnprocessableEntityError`, `CodedConflictError`, feature 503 errors); 201 + `Location` on create. ✅ |
| V. Persistence | Drizzle table, generated migration + guarded down, expand-only; mock and Postgres repositories pass one contract; unique violations via `src/shared/db/rows.ts`. ✅ |
| VI. Green build | typecheck, lint, test:coverage at each task commit; `test:db` for the tasks touching the database. ✅ |
| VII. Simplicity | No new dependency; one table; purger is a one-method interface; clock, store, purger, loader, bucket name and shutdown signal injected; the concurrency limit is inline. ✅ |
| VIII. Atomic commits | 9 tasks, each green on its own (tasks.md). ✅ |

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
├── evidence/session-guard.md      # written by T009 (AC17 mutation record)
└── tasks.md
```

### Source Code

```text
src/shared/cdn/cdn-purger.ts                        # NEW: CdnPurger, createNoopCdnPurger
src/features/revisions/                             # NEW
  index.ts                                          # revisionsModule(deps) → Router; exports repository factories,
                                                    # revisionsTable, createV2SnapshotLoader, types
  revisions.routes.ts                               # POST / (sessionOnly, editorOnly), GET /live
  revisions.service.ts                              # createRevisionsService(deps): publish(by), status();
                                                    # checkReferences(files), writeFiles(number, files); STALE_AFTER_MS
  revisions.snapshot.ts                             # createV2SnapshotLoader(deps)
  revisions.start.ts                                # startWithRetry (Postgres race, R3)
  revisions.errors.ts                               # 503 errors: StorageUnavailable, PublishWriteFailed, PublishInterrupted
  revisions.repository.ts                           # RevisionsRepository, RevisionRecord, RevisionHead, StartResult
  revisions.repository.mock.ts
  revisions.repository.postgres.ts
  revisions.fixtures.ts                             # []
  revisions.schema.ts                               # revisionsTable + revisions_one_running
  revisions.validation.ts                           # publishRequestSchema
  revisions.types.ts                                # REVISION_STATES, Revision, RunningRevision, LiveRevision, MissingFile
  __tests__/
    revisions.repository.feature / .contract.ts / .steps.ts / .db.steps.ts
    revisions.start.feature / .steps.ts
    revisions.snapshot.feature / .steps.ts
    revisions.service.feature / .steps.ts
    revisions.access.api.feature / .steps.ts        # T006
    revisions.api.feature / .steps.ts               # T007
src/features/language-apps/language-apps.builder.ts # + buildAll (T002)
src/features/language-apps/__tests__/language-apps.load.feature/.steps.ts  # + buildAll scenario
src/features/v2-publish/index.ts                    # header comment only (T002)
drizzle/0027_revisions.sql (+ meta), drizzle/down/0027_revisions.sql
src/shared/db/schema.ts                             # + revisionsTable
src/shared/data/repositories.ts                     # + revisions
src/app.ts                                          # AppDeps/CmsDeps + revisions?: { purger?, now?, contentTarget? }; mount
src/server.ts                                       # revisions: { contentTarget } from contentConfigOf(env).storeConfig
docs/openapi.yaml                                   # createRevision, getLiveRevision, schemas
src/shared/http/__tests__/contract.feature/.steps.ts  # AC17 negative scenario
test/support/api-steps.ts, test/support/test-app.ts # R10 steps, purger fake, fixed clock
src/shared/db/__tests__/rollback.db.feature, scripts.db.feature  # head → 0027_revisions, of 28
```

**Structure Decision**: follow the ticket (`src/features/revisions/`), not spec 031's hand-off (`v2-publish`): spec
031's C-003 test keeps `v2-publish` free of repositories, clocks and the database (research R0, R1). The folder is not
added to the spec 029 live-version guard (research R1).

## Design notes

- **Wiring** (`buildCms`): `revisionsModule({ repository: repos.revisions, contentObjects: repos.contentObjects,
  bucket: revisions?.contentTarget ?? 'memory', purger: revisions?.purger ?? createNoopCdnPurger(), now:
  revisions?.now ?? (() => new Date()), shutdownSignal, logger, loadSnapshot: createV2SnapshotLoader({ languages:
  repos.languages, apps: createLanguageAppsBuilder({ contentItems: repos.contentItems, engines: repos.engines,
  overrides: repos.languageAppOverrides }) }) })`, mounted `{ path: '/api/revisions', access: 'signed-in' }` next to
  `/api/publishing`. `AppDeps.revisions?: { purger?: CdnPurger; now?: () => Date; contentTarget?: string }` and
  `'revisions'` in the `CmsDeps` `Pick` (no bare `now`: `RateLimits.now` exists). `src/server.ts` passes
  `revisions: { contentTarget }` with `contentTarget` = the GCS bucket name or `local` (research R12).
- **Flow**: research R6 (fence before the first write and before `index.json`; conditional `finish` / `fail`).
  **Status codes**: research R7. **Lock and race**: research R3. **Clock**: app clock only.
- **Write order**: the service builds it explicitly (`[...languagePaths, indexPath()]`) rather than relying on the
  generator's map order.
- **Reuse for CLT-220**: `checkReferences(files)` and `writeFiles(number, files)` are separate service functions.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| T7 code in `src/features/revisions/`, not `src/features/v2-publish/` as spec 031 planned | Spec 031's C-003 test forbids repositories, `Date` and `@/shared/db` in `v2-publish`; the ticket names `revisions`. | Relaxing spec 031's purity test would weaken the guarantee that preview and publish share a pure generator. |
| Failed attempts consume revision numbers (Q-a) | One row per attempt gives the audit trail AC3/AC6/AC8 ask for and a simple lock (the running row). | Allocating the number only on success would need a second counter and leave failed attempts unnumbered. |
| `state` is `text` + check constraint, not `statusColumn` / `assertTransition` (`src/shared/state-machine`) | The only transitions are `running → published \| failed`; they are enforced by conditional SQL (`WHERE number = ? AND state = 'running'`), which is also what makes them safe against a takeover. | A state machine would add an in-memory check that cannot see a concurrent takeover; the SQL condition is needed anyway. |

## Phase 0 / Phase 1 outputs

- [research.md](research.md): R0 (ticket vs code) to R12.
- [data-model.md](data-model.md), [contracts/revisions-api.md](contracts/revisions-api.md), [quickstart.md](quickstart.md).

## Hand-offs

- **cl-cms-app / CLT-211** (Publish UI): a Publish button calling `POST /api/revisions` (session cookie, no body or
  `{}`), showing 201 (and its warning), 409 `PUBLISH_RUNNING` (who, until when) and `PUBLISH_TAKEN_OVER`, 422
  `MISSING_FILES` list (kind, language, app, pack; "Re-upload the pack in the Library"), 422 `V2_INVALID_FILE`
  (language when given, else a generic message), 503 (with `liveChanged`); a live status from `GET
  /api/revisions/live` (`live` and `running`). **CLT-211 AC3 needs the partial-write exception**: when
  `PUBLISH_WRITE_FAILED` has `liveChanged: true`, the UI cannot say "nothing changed"; it must say some languages were
  already updated and to publish again. The public `index.json` address (spec 027's `indexUrl`) is deferred to CLT-211
  / CLT-216. Contract in `contracts/revisions-api.md`.
- **CLT-216**: implement `CdnPurger` (real purge) and pass it as `AppDeps.revisions.purger` in `server.ts`.
- **CLT-217** (copy between environments): never copy the `revisions` table without the bucket's `static/v2/` files,
  or the files without the table; each revision's `bucket` names where its files are.
- **CLT-220** (history, rollback): rollback = a **new** revision that copies an old revision's `files` (a nullable
  `rolled_back_from` column added then), re-running `checkReferences` before `writeFiles`; refuse a revision whose
  `bucket` is not the configured one. Restoring language files after a partial failure (Q1 option B) fits there.
- **CLT-223**: removing `src/features/publishing` does not affect this feature.
- **Miguel**: Q1, Q-a, Q-b, Q-c decided (defaults accepted, 2026-11-20).
