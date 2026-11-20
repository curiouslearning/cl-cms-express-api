# Tasks: Publish v2 content and record revisions

**Jira**: [CLT-209](https://curiouslearning.atlassian.net/browse/CLT-209)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/revisions-api.md](contracts/revisions-api.md), [quickstart.md](quickstart.md)

**Tests**: MANDATORY (constitution Principle III). Each task carries the Gherkin scenarios and step definitions that
cover its code; no task commits failing scenarios.

7 task commits (T001 to T007). One pull request. **Do not start before Miguel has reviewed the spec** (Q1 defaults to
option A; if Miguel picks B, add a task after T005).

- All tasks: `cl-cms-express-api`, `express-api-dev`, worktree `.ai-workspace/cl-cms-express-api-clt209`, branch
  `feature/032-revisions`. One commit per task, subject `<type>(revisions): <TaskID> <summary> (CLT-209)`, body
  `Spec: specs/032-revisions/tasks.md#<TaskID>` and `Refs: CLT-209`, plus the `[X]` for the task.
- Scenarios first, seen to fail (Red). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80%) pass
  before each commit, run one at a time in the gate container; `npm run test:db` too for T001, T002 and T005 (database,
  repository contract, API scenarios on Postgres).

## AC traceability

| AC | Spec | Tasks |
| --- | --- | --- |
| 1 POST, editors, 201 | US1.1, US5.1, FR-001/002 | T003, T005 |
| 2 number = max + 1 | US1.1-2, FR-003 | T001, T003, T005 |
| 3 missing pack/icon → 422, nothing written, failed | US2.1-2, FR-008 | T004, T005 |
| 4 write order, headers | US1.3, FR-009 | T003, T005 |
| 5 dropped language | US1.4, FR-010 | T003, T005 |
| 6 partial write failure | US2.4, FR-011 | T004, T005 |
| 7 purger, warning | US1.5-6, FR-012 | T003, T005 |
| 8 revision record | US1.7, FR-013 | T001, T003, T004 |
| 9 409, stale 10 min | US3, FR-004 | T001, T004, T005 |
| 10 nothing to publish | US2.3, FR-006 | T004, T005 |
| 11 GET live | US4, FR-014 | T003, T005 |
| 12 bucket from config | US1.8, FR-015 | T005 |
| 13 the seven test cases | SC-003 | T005 (API, one scenario each), T003/T004 (service) |
| 14 session only | US5.3-4, FR-001 | T005 |
| 15 credential outline | US5.2 | T005, T007 |
| 16 guard order | US5.3 | T005, T007 |
| 17 negative contract test + mutation record | US5.5-6, FR-016 | T006, T007 |

## Phase 1: Foundation

- [ ] T001 [US3] `revisions` table, migration and repository (mock + Postgres) (AC2, AC8, AC9; FR-003, FR-004,
  FR-013; research R2, R3, R5; data-model.md). `feat`.
  - **Red first** `src/features/revisions/__tests__/revisions.repository.feature` + `revisions.repository.contract.ts`
    (factory-taking steps), bound in `revisions.repository.steps.ts` (mock) and `revisions.repository.db.steps.ts`
    (Postgres):
    1. empty table: `start` → started, number 1, state `running`, `finishedAt` null, warnings `[]`.
    2. after revisions 1 (published) and 2 (failed): `start` → number 3 (failed rows count).
    3. while 3 is running (started 09:25, `staleBefore` 09:20): `start` → not started, `running` = 3, its `startedBy`
       and `startedAt`; no row added.
    4. running 3 started 09:05, `staleBefore` 09:20: `start` → 3 becomes `failed` (`finishedAt` = the new start,
       error code `PUBLISH_TIMED_OUT`), the new revision 4 is `running`.
    5. two `start` calls at once (`Promise.all`) → exactly one started; the other not started naming it.
    6. `finish` stores state `published`, `finishedAt`, `files` (key order of each `json` kept: compare
       `JSON.stringify`), `summary`, `warnings`; `findByNumber` returns them.
    7. `fail` stores state `failed`, `error` (code, message, details), `files` and `summary` (null or set).
    8. `findLive`: published 1 and 3, failed 4, running 5 → 3; no published row → undefined.
    9. records are copies: changing a returned record does not change the stored one (mock and Postgres alike).
  - **Change**: `revisions.schema.ts` (`revisionsTable`, check `revisions_state_check`, `uniqueIndex(
    'revisions_one_running').on(state).where(sql\`state = 'running'\`)`), `revisions.repository.ts`,
    `revisions.repository.mock.ts`, `revisions.fixtures.ts` (`[]`), `revisions.repository.postgres.ts` (transaction
    for `start`; unique violation via `src/shared/db/rows.ts` → re-read the running row), `revisions.types.ts`
    (`REVISION_STATES`), `index.ts` (repository exports and the table only; no router yet),
    `src/shared/db/schema.ts`, `src/shared/data/repositories.ts` (`revisions: RevisionsRepository` in both factories).
  - **Migration**: `npm run db:generate -- --name revisions` → `drizzle/0027_revisions.sql` + meta;
    `drizzle/down/0027_revisions.sql` (`-- guard: table revisions`, `DROP TABLE "revisions";`). Update the head lines
    in `src/shared/db/__tests__/rollback.db.feature` and `scripts.db.feature` (`0026_requirements` → `0027_revisions`
    where they name the head, rolled-back lists gain it at the front, `of 27` → `of 28`; lines that roll back to 0026
    on purpose stay, expectations checked).

- [ ] T002 [US1] Snapshot loader (FR-005; research R4). `feat`.
  - **Red first** `src/features/revisions/__tests__/revisions.snapshot.feature` + `.steps.ts` (plain in-memory fakes of
    the four read ports):
    1. two languages (`es` active, `fr` draft) → the snapshot has both, each with its language fields and its spec 029
       app list (`apps.langCode` = the code), plus the given `revision` and `publishedAt`.
    2. the app-list inputs are loaded once for all languages (the content-items fake counts `findAll` calls: 3, one
       per kind), not once per language.
    3. a language without packs → its entry is present with an empty app list.
  - **Change**: `revisions.snapshot.ts` (`createV2SnapshotLoader`), export from `index.ts`;
    `src/features/language-apps/language-apps.live-version.ts`: add `'src/features/revisions'` to
    `LIVE_VERSION_GUARDED_FOLDERS` (doc comment too) and `language-apps.live-version.feature`: `And the guarded folders
    should include "src/features/revisions"`.

## Phase 2: The publish service

- [ ] T003 [US1, US4] Publish happy path, purger and live status (AC1, AC2, AC4, AC5, AC7, AC8, AC11; FR-002, FR-003,
  FR-005, FR-009, FR-010, FR-012 to FR-014; research R5, R6 steps 1-2 and 6-8). `feat`.
  - **Red first** `src/features/revisions/__tests__/revisions.service.feature` + `.steps.ts` with fakes: the mock
    repository, an in-memory content store that records `putBytes` calls (key, content type, cache control) and
    answers `exists` from a set, a recording purger, a fixed clock (`2026-11-20T09:30:00.000Z`), and a snapshot loader
    returning a snapshot built with the spec 031 test builders' shape (one visible ftm app per language unless the row
    says otherwise; all referenced files present):
    1. (AC13 first publish) no revision; `es` publishable → result number 1, state `published`, summary
       `{ languageCount: 1, appCount: 1 }`, `startedBy`, `startedAt` = clock, `finishedAt` = clock; the store holds
       `static/v2/languages/es.json` and `static/v2/index.json`, both `revision: 1` and the index `publishedAt` =
       the start time.
    2. (AC13 normal publish) revisions 1 (published), 2 (failed) exist → number 3; files carry `revision: 3`.
    3. (AC4) `en` and `es` publishable → writes in order `languages/en.json`, `languages/es.json`, `index.json`; each
       with `application/json` and `public, max-age=60`; bytes equal the generator's text.
    4. (AC5) the store already holds `static/v2/languages/fr.json` (old); `fr` is draft now → the index lists only
       `es`; `fr.json` bytes unchanged; no write to it.
    5. (AC7) the purger is called once, after the last write, with `static/v2/index.json` and the written language
       paths.
    6. (AC7, AC13 purger failure) the purger rejects ("boom") → result state `published`, warnings
       `[{ code: 'CDN_PURGE_FAILED', message: 'The CDN cache could not be cleared: boom' }]`; the stored revision has the
       same warning.
    7. (AC8) the stored revision has `files` = the written files in write order (`path` and parsed `json`), summary,
       warnings, `error` null.
    8. (AC11) `live()` → undefined before any publish; after publishes 1 (published), 2 (failed) → revision 1 mapped to
       the public `Revision` shape.
    9. the snapshot loader is called with `{ revision: <number>, publishedAt: <start ISO> }`; the validator is compiled
       once per service (a counting factory, two publishes → one compile).
  - **Change**: `src/shared/cdn/cdn-purger.ts` (`CdnPurger`, `createNoopCdnPurger`, with a one-scenario
    `src/shared/cdn/__tests__/cdn-purger.service.feature`: the no-op resolves for any list), `revisions.service.ts`
    (`createRevisionsService(deps)`: `publish(by)`, `live()`, `toRevision(record)`), `revisions.types.ts` (`Revision`,
    `LiveRevision`), `index.ts` exports.

- [ ] T004 [US2, US3] Refusals: nothing to publish, invalid file, missing files, storage and write failures, running
  publish (AC3, AC6, AC9, AC10; FR-004, FR-006 to FR-008, FR-011; research R6 steps 1-5, R7). `feat`.
  - **Red first** more scenarios in `revisions.service.feature`:
    1. (AC9, AC13 concurrent) a running revision by `admin@…` started 09:25 → `CodedConflictError` 409
       `PUBLISH_RUNNING`, message names `admin@curiouslearning.org`, details `{ number, startedBy, startedAt }`; no new
       revision; nothing written.
    2. (AC9) a running revision started 09:15 (clock 09:30) → it becomes `failed` (`PUBLISH_TIMED_OUT`), the publish
       succeeds as the next number.
    3. (AC10, AC13 nothing to publish) only draft languages / an active language with no visible app → 422
       `NOTHING_TO_PUBLISH`, message "Nothing to publish: no active language has a visible app", details
       `{ revision }`; nothing written; revision `failed` with that error; the purger not called.
    4. (FR-007) an active language with an empty native name → 422 `V2_INVALID_FILE`, details `{ revision, file:
       'static/v2/index.json', issues: [{ path: '/languages/0/nativeName', … }] }`; nothing written; revision `failed`.
    5. (AC3, AC13 missing pack) the store lacks `static/packs/<lang pack id>/manifest.json` of `es` → 422
       `MISSING_FILES` with `missing: [{ path, langCode: 'es', appId: 'ftm::es' }]`; nothing written; revision `failed`
       with the same details and the generated `files` and `summary`.
    6. (AC3) a missing icon, and one engine pack missing that two languages use → three entries (icon once, engine
       manifest once per app), sorted by language, app id, path; each distinct path checked once (the fake counts
       `exists` calls).
    7. (FR-011) `exists` throws → 503 `STORAGE_UNAVAILABLE`, details `{ revision }`; nothing written; revision `failed`.
    8. (AC6, AC13 partial write failure) `en`, `es` publishable; the 2nd write fails → 503 `PUBLISH_WRITE_FAILED`,
       details `{ revision, failedPath: 'static/v2/languages/es.json', written: ['static/v2/languages/en.json'] }`;
       `index.json` not written; revision `failed`; `live()` still the previous published revision; purger not called.
    9. an unexpected error from the snapshot loader → the revision is `failed` with `INTERNAL_ERROR` and the error is
       rethrown unchanged.
  - **Change**: `revisions.service.ts` (refusal paths, existence check with a concurrency limit of 8),
    `revisions.errors.ts` (`StorageUnavailableError`, `PublishWriteFailedError`: `AppError` 503 with their codes and
    details), `revisions.types.ts` (`MissingFile`).

## Phase 3: HTTP

- [ ] T005 [US1-US5] Routes, mount, OpenAPI and API scenarios (AC1-AC16 end to end; FR-001, FR-002, FR-014 to FR-016;
  research R8, R10; contracts/revisions-api.md). `feat`.
  - **Red first** `src/features/revisions/__tests__/revisions.api.feature` + `revisions.api.steps.ts`
    (`bindApiFeature`), with the shared steps of research R10 added to `test/support/api-steps.ts` and
    `test/support/test-app.ts` (recording purger by default, fixed clock `2026-11-20T09:30:00.000Z`):
    1. (AC13 first publish, AC1, AC2, AC4) editor session; `es` publishable with `ftm` → 201, `Location`
       `/api/revisions/live`, body number 1, state `published`, summary 1/1, warnings `[]`; the content store holds
       `static/v2/index.json` and `static/v2/languages/es.json` typed `application/json` with Cache-Control
       `public, max-age=60`, both revision 1.
    2. (AC13 normal publish) publish twice → second answer number 2; the files carry revision 2.
    3. (AC5) publish with `en` and `es` publishable; then `en` is retired (`POST /api/languages/en/status`) and publish
       again → index lists only `es`; `static/v2/languages/en.json` still holds
       revision 1.
    4. (AC13 missing pack, AC3) `es` publishable but its lang pack manifest is missing → 422 `MISSING_FILES` listing
       `static/packs/<id>/manifest.json`, `es`, `ftm::es`; the content store does not hold `static/v2/index.json`;
       revision 1 is `failed`.
    5. (AC13 partial write failure, AC6) publish once (revision 1 live); then `en` and `es` publishable, "the content
       store fails its 2nd write" → 503 `PUBLISH_WRITE_FAILED`; `index.json` still revision 1;
       `GET /api/revisions/live` → number 1.
    6. (AC13 purger failure, AC7) the CDN purger fails → 201 with warning `CDN_PURGE_FAILED`; `GET
       /api/revisions/live` shows the warning. Plus: a working purger was asked to clear `static/v2/index.json` and
       `static/v2/languages/es.json`.
    7. (AC13 concurrent, AC9) a publish started by `admin@curiouslearning.org` is running → 409 `PUBLISH_RUNNING`,
       message mentions `admin@curiouslearning.org`; no new revision. And: one started 11 minutes ago → 201, the old
       revision is `failed`.
    8. (AC13 nothing to publish, AC10) fixture data (no publishable language) → 422 `NOTHING_TO_PUBLISH`; the content
       store holds no `static/v2/` file.
    9. (AC11) `GET /api/revisions/live` before any publish → `{ "live": null }` for a contributor; after a publish →
       number, `startedBy`, `startedAt`, `finishedAt`, summary, warnings, for a contributor and for a bearer `upload`
       token; anonymous → 401.
    10. (AC12) body `{ "bucket": "other-bucket" }` → 400 `VALIDATION_ERROR`; nothing written; no revision. Body `{}` →
        201.
    11. (AC1) a contributor session → 403 `FORBIDDEN`; no revision.
    12. (AC15) Scenario Outline over credentials, each: status, error code, and "there should be no revision":
        | credential                                               | status | code             |
        | an `upload` bearer token owned by the editor             | 403    | FORBIDDEN (session message) |
        | anonymous                                                | 401    | UNAUTHENTICATED  |
        | an editor session plus an `edit` bearer token (bearer wins) | 403 | FORBIDDEN (session message) |
    13. (AC16) a bearer `upload` token owned by `contributor@curiouslearning.org`, and an `upload` token owned by an
        admin → 403 with the session message ("requires a signed-in session"), not the role message.
    14. (AC14) a bearer `edit` token owned by an admin → 403 session message; no revision.
  - **Change**: `revisions.routes.ts` (`sessionOnly` then `editorOnly` on `POST /`, body via `publishRequestSchema`,
    201 + `Location`; `GET /live`), `revisions.validation.ts`, `index.ts` (`revisionsModule(deps)`), `src/app.ts`
    (`CmsDeps` + `cdnPurger?`, `now?`; build the loader and the module; mount row next to `/api/publishing`),
    `docs/openapi.yaml` (tag `revisions`; `createRevision` with `security: [cookieAuth]`, `x-roles: [admin, user]`,
    responses 201/400/401/403/409/422/503; `getLiveRevision` with `x-roles: [admin, user, contributor]`, 200/401;
    schemas `Revision`, `RevisionSummary`, `RevisionWarning`, `LiveRevision`, `MissingFile`). The existing contract
    and access scenarios must pass (the mount is `signed-in` with a route-level session guard).

- [ ] T006 [US5] Negative contract test: bearer security on `POST /api/revisions` fails the check (AC17; FR-016;
  research R9). `test`.
  - **Red first** `src/shared/http/__tests__/contract.feature`: Scenario Outline "Documenting a session-only operation
    with bearer security fails the contract check" — `Given the contract documents "POST /api/revisions" with
    <security>` (a deep copy of the loaded contract), `Then the security check should report "POST /api/revisions"`;
    examples `bearerAuth, cookieAuth` and `bearerAuth`. Red: the step does not exist yet.
  - **Change**: `contract.steps.ts`: extract the comparison of "each operation's security should match the access
    level of its mount" into `securityMismatches(contract)` (same result for the real document), use it in both
    scenarios.

- [ ] T007 [US5] Record that the AC15-AC17 scenarios fail without the session guard (AC17 last sentence; SC-004;
  research R9). `docs`.
  - In the working tree only, never committed: (a) remove `sessionOnly` from `POST /api/revisions`; run
    `npx jest src/features/revisions/__tests__/revisions.api.steps.ts src/shared/http/__tests__/contract.steps.ts`;
    note which scenarios fail (expected: AC15 rows 1 and 3, AC16, AC14, and the existing contract scenario "Each
    operation's security matches its mount's access level"); (b) restore it; change the openapi entry of
    `createRevision` to the global security; run again and note the failures; (c) restore; run again, all green.
  - **Commit**: `specs/032-revisions/evidence/session-guard.md` with the commands, the commit SHA they ran on, and the
    failing/passing scenario names for (a), (b), (c), plus the `[X]` for T007. `git status` clean of source changes
    before committing.

## Dependencies

- T001 → T002 → T003 → T004 → T005 → T006 → T007 (shared files; run in order).
- T005 depends on T001-T004; T006 needs the openapi entry from T005; T007 needs T005 and T006.

## Before the PR (not tasks)

- QA agent pass (spec ACs, gates, commit hygiene, the evidence file); findings become tasks T008+.
- Jira comment with the plan and decisions (orchestrator step).
