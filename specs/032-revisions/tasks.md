# Tasks: Publish v2 content and record revisions

**Jira**: [CLT-209](https://curiouslearning.atlassian.net/browse/CLT-209)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/revisions-api.md](contracts/revisions-api.md), [quickstart.md](quickstart.md)

**Tests**: MANDATORY (constitution Principle III). Each task carries the Gherkin scenarios and step definitions that
cover its code; no task commits failing scenarios.

9 task commits (T001 to T009). One pull request. TL, PM/analyst and architect review applied (2026-11-20). Spec approved by
Miguel on 2026-11-20 (Q1 A, Q-a yes, Q-b email only, Q-c yes).

- All tasks: `cl-cms-express-api`, `express-api-dev`, worktree `.ai-workspace/cl-cms-express-api-clt209`, branch
  `feature/032-revisions`. One commit per task, subject `<type>(revisions): <TaskID> <summary> (CLT-209)`, body
  `Spec: specs/032-revisions/tasks.md#<TaskID>` and `Refs: CLT-209`, plus the `[X]` for the task.
- Scenarios first, seen to fail (Red). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80%) pass
  before each commit, run one at a time in the gate container; `npm run test:db` too for T001, T006 and T007
  (database, repository contract, API scenarios on Postgres).

## AC traceability

| AC / rule | Spec | Tasks |
| --- | --- | --- |
| 1 POST, editors, 201 | US1.1, US5.1, FR-001/002 | T003, T006, T007 |
| 2 number = max + 1 | US1.1-2, FR-003 | T001, T003, T007 |
| 3 missing pack/icon → 422, nothing written, failed | US2.1-2, FR-008 | T004, T007 |
| 4 write order, headers | US1.3, FR-009 | T003, T007 |
| 5 dropped language | US1.4, FR-010 | T003, T007 |
| 6 partial write failure (`liveChanged`) | US2.4, FR-011 | T005, T007 |
| 7 purger, warning | US1.5-6, FR-012 | T003, T007 |
| 8 revision record (incl. bucket) | US1.7, FR-013 | T001, T003, T004 |
| 9 409 (`releasesAt`), stale 10 min, simultaneous starts | US3.1-3, FR-004 | T001, T004, T007 |
| 10 nothing to publish | US2.3, FR-006 | T004, T006, T007 |
| 11 GET live (+ running) | US4, FR-014 | T003, T006, T007 |
| 12 bucket from config | US1.8, FR-015 | T006 |
| 13 the seven test cases | SC-003 | T007 (API, one scenario each); T003-T005 (service) |
| 14 session only | US5.3-4, FR-001 | T006 |
| 15 credential outline | US5.2 | T006, T009 |
| 16 guard order | US5.3 | T006, T009 |
| 17 negative contract test + mutation record | US5.5-6, FR-016 | T008, T009 |
| `V2_INVALID_FILE` refusal | US2.5, FR-007 | T004 |
| `PUBLISH_TAKEN_OVER` fence | US3.4, FR-017 | T001 (`holds`, conditional outcomes), T005 |
| `PUBLISH_INTERRUPTED` (shutdown) | US2.7, FR-017 | T005 |

## Phase 1: Foundation

- [X] T001 [US3] `revisions` table, migration and repository (mock + Postgres), with the start-retry helper (AC2, AC8,
  AC9; FR-003, FR-004, FR-013, FR-017; research R2, R3, R5, R12; data-model.md). `feat`.
  - **Red first** `src/features/revisions/__tests__/revisions.repository.feature` + `revisions.repository.contract.ts`
    (factory-taking steps), bound in `revisions.repository.steps.ts` (mock) and `revisions.repository.db.steps.ts`
    (Postgres):
    1. empty table: `start` → started, number 1, state `running`, the given `bucket`, `finishedAt` null, warnings `[]`.
    2. after revisions 1 (published) and 2 (failed): `start` → number 3 (failed rows count).
    3. while 3 is running (started 09:25, `staleBefore` 09:20): `start` → not started, `running` = 3's head; no row
       added.
    4. running 3 started 09:05, `staleBefore` 09:20: `start` → 3 becomes `failed` (`finishedAt` = the new start, error
       code `PUBLISH_TIMED_OUT`), the new revision 4 is `running`.
    5. two `start` calls at once (`Promise.all`) → exactly one started; the other not started naming it.
    6. `holds(n)`: true while running; false once published, failed (incl. by the stale rule) or unknown.
    7. `finish` stores state `published`, `finishedAt`, `files` (key order of each `json` kept: compare
       `JSON.stringify` via `findByNumber`), `summary`, `warnings`; returns the head (no `files`).
    8. `fail` stores state `failed`, `error` (code, message, details), `files` and `summary` (null or set).
    9. `finish` and `fail` on a row already failed by the stale rule → return undefined; the row is unchanged.
    10. `findLive`: published 1 and 3, failed 4, running 5 → 3's head; no published row → undefined.
    11. `findRunning(staleBefore)`: a running row started after `staleBefore` → its head; started before → undefined.
    12. records are copies: changing a returned record does not change the stored one.
  - **Red first** `src/features/revisions/__tests__/revisions.start.feature` + `.steps.ts` (pure helper
    `startWithRetry`, fakes): the first attempt wins → started; a unique violation and a running row → not started
    with it; a violation and no running row → retried, then started; three violations without a running row → the
    error is rethrown; a non-unique error → rethrown at once.
  - **Change**: `revisions.schema.ts` (`revisionsTable` incl. `bucket`, check `revisions_state_check`,
    `uniqueIndex('revisions_one_running').on(state).where(sql\`…\`)`), `revisions.repository.ts` (`RevisionRecord`,
    `RevisionHead`, `StartResult`, interface), `revisions.repository.mock.ts`, `revisions.fixtures.ts` (`[]`),
    `revisions.start.ts`, `revisions.repository.postgres.ts` (transaction for one `start` attempt; the unique violation
    — `src/shared/db/rows.ts` — caught outside it by `startWithRetry`, which re-reads with `findRunning`; `holds`;
    `finish` / `fail` with `WHERE number = ? AND state = 'running'` returning the head or undefined; heads select no
    `files`), `revisions.types.ts` (`REVISION_STATES`), `index.ts` (repository exports and the table only),
    `src/shared/db/schema.ts`, `src/shared/data/repositories.ts` (`revisions: RevisionsRepository` in both factories).
  - **Migration**: `npm run db:generate -- --name revisions` → `drizzle/0027_revisions.sql` + meta; check the SQL
    has the partial predicate on `revisions_one_running` (drizzle writes `WHERE "revisions"."state" = 'running'`); `drizzle/down/0027_revisions.sql`
    (`-- guard: table revisions`, `DROP TABLE "revisions";`). Update the head lines in
    `src/shared/db/__tests__/rollback.db.feature` and `scripts.db.feature` (`0026_requirements` → `0027_revisions`
    where they name the head, rolled-back lists gain it at the front, `of 27` → `of 28`; lines that roll back to 0026
    on purpose stay, expectations checked).

- [X] T002 [US1] `buildAll` on the language-apps builder and the snapshot loader (FR-005; research R4). `feat`.
  - **Red first**:
    - `src/features/language-apps/__tests__/language-apps.load.feature` (+ steps): `buildAll(['es', 'fr'])` loads the
      inputs once (the content-items fake counts `findAll` calls: 3, one per kind) and returns the two lists in the
      given order, each equal to `build(code)`.
    - `src/features/revisions/__tests__/revisions.snapshot.feature` + `.steps.ts` (fakes for `languages.findAll` and
      `apps.buildAll`): two languages (`es` active, `fr` draft) → the snapshot has both, each with its language fields
      and its list (`apps.langCode` = the code), plus the given `revision` and `publishedAt`; `buildAll` is called
      once with every code; a language without packs → its entry with an empty list.
  - **Change**: `src/features/language-apps/language-apps.builder.ts` (`buildAll`), `revisions.snapshot.ts`
    (`createV2SnapshotLoader({ languages, apps })`), export from `index.ts`; `src/features/v2-publish/index.ts`: fix
    the header comment (line 2 says T7 adds its code there; it now says T7 lives in `src/features/revisions`). No
    change to `LIVE_VERSION_GUARDED_FOLDERS` (research R1).

## Phase 2: The publish service

- [X] T003 [US1, US4] Publish happy path, purger and status (AC1, AC2, AC4, AC5, AC7, AC8, AC11; FR-002, FR-003,
  FR-005, FR-009, FR-010, FR-012 to FR-014; research R5, R6 steps 1-2 and 4-9, R8). `feat`.
  - **Red first** `src/features/revisions/__tests__/revisions.service.feature` + `.steps.ts` with fakes: the mock
    repository, an in-memory content store that records `putBytes` calls (key, content type, cache control) and
    answers `exists` from a set, a recording purger, a fixed clock (`2026-11-20T09:30:00.000Z`), bucket `memory`, and
    a snapshot loader returning a snapshot (one visible ftm app per language unless the row says otherwise; all
    referenced files present):
    1. (AC13 first publish) no revision; `es` publishable → number 1, state `published`, summary
       `{ languageCount: 1, appCount: 1 }`, `startedBy`, `startedAt` = `finishedAt` = clock; the stored revision has
       bucket `memory`; the store holds `static/v2/languages/es.json` and `static/v2/index.json`, both `revision: 1`,
       the index's `publishedAt` = the start time.
    2. (AC13 normal publish) revisions 1 (published), 2 (failed) exist → number 3; files carry `revision: 3`.
    3. (AC4) `en` and `es` publishable → writes in order `languages/en.json`, `languages/es.json`, `index.json`; each
       with `application/json` and `public, max-age=60`; bytes equal the generator's text.
    4. (AC5) the store already holds `static/v2/languages/fr.json` (old); `fr` is draft now → the index lists only
       `es`; `fr.json` bytes unchanged; no write to it.
    5. (AC7) the purger is called once, after the last write, with `static/v2/index.json` and the written language
       paths.
    6. (AC7, AC13 purger failure) the purger rejects ("boom") → state `published`, warnings
       `[{ code: 'CDN_PURGE_FAILED', message: 'The CDN cache could not be cleared: boom' }]`; the stored revision has the
       same warning.
    7. (AC8) the stored revision has `files` = the written files in write order (`path` and parsed `json`), summary,
       warnings, `error` null.
    8. (AC11, Q-c) `status()` → `{ live: null, running: null }` before any publish; after publishes 1 (published) and
       2 (failed) → `live` = revision 1 in the public shape; with a revision running since 09:25 → `running` with
       `releasesAt` 09:35; one running since 09:15 → `running` null.
  - **Change**: `src/shared/cdn/cdn-purger.ts` (`CdnPurger`, `createNoopCdnPurger`; no feature file of its own),
    `revisions.service.ts` (`createRevisionsService(deps)`: `publish(by)`, `status()`, `checkReferences(files)`,
    `writeFiles(number, files)` as separate functions, `STALE_AFTER_MS`, `toRevision(head)`), `revisions.types.ts`
    (`Revision`, `RunningRevision`, `LiveRevision`), `index.ts` exports.

- [X] T004 [US2, US3] Refusals before writing: running publish, stale rule, nothing to publish, invalid file, missing
  files, storage unreachable, unexpected error (AC3, AC9, AC10; FR-004, FR-006 to FR-008; research R6 steps 1-5, R7).
  `feat`.
  - **Red first** more scenarios in `revisions.service.feature`:
    1. (AC9, AC13 concurrent) a revision by `admin@…` running since 09:25 → 409 `PUBLISH_RUNNING`, message names
       `admin@curiouslearning.org`, details `{ number, startedBy, startedAt, releasesAt: 09:35 }`; no new revision;
       nothing written.
    2. (AC9) a revision running since 09:15 (clock 09:30) → it becomes `failed` (`PUBLISH_TIMED_OUT`); the publish
       succeeds as the next number.
    3. (AC10, AC13 nothing to publish) only draft languages / an active language with no visible app → 422
       `NOTHING_TO_PUBLISH`, message "Nothing to publish: make at least one language Active and give it an app whose
       packs are ready.", details `{ revision }`; nothing written; revision `failed` with that error, `files` = the
       empty index, summary `{ 0, 0 }`; the purger not called.
    4. (FR-007) an app with an empty title in `es` → 422 `V2_INVALID_FILE`, details `{ revision, file:
       'static/v2/languages/es.json', issues: [{ field: '/apps/0/title', message, langCode: 'es' }] }`; an active
       language with an empty native name → `file: 'static/v2/index.json'`, issue `field: '/languages/0/nativeName'`
       with no `langCode`; nothing written; revision `failed`.
    5. (AC3, AC13 missing pack) the store lacks `es`'s lang pack manifest → 422 `MISSING_FILES`, message ends
       "Re-upload the pack in the Library.", `missing: [{ path, kind: 'lang-pack', langCode: 'es', appId: 'ftm::es',
       engine: 'ftm', packId }]`; nothing written; revision `failed` with the same details and the generated `files`
       and `summary`.
    6. (AC3) a missing icon (kind `icon`, `packId` = the lang pack id), a missing book pack (kind `core-pack`), and one
       engine pack missing that two languages use → each listed, the engine manifest once per app, sorted by language,
       app id, path; each distinct path checked once (the fake counts `exists` calls).
    7. (FR-011) `exists` throws → 503 `STORAGE_UNAVAILABLE`, details `{ revision }`; nothing written; revision `failed`.
    8. an unexpected error from the snapshot loader → the revision is `failed` with `INTERNAL_ERROR` and the error is
       rethrown unchanged.
  - **Change**: `revisions.service.ts` (refusal paths; `checkReferences` with an inline limit of 8 concurrent
    `exists`), `revisions.errors.ts` (`StorageUnavailableError`), `revisions.types.ts` (`MissingFile`,
    `InvalidFileIssue`).

- [X] T005 [US2, US3] Write-time failures: partial write, takeover fence, shutdown, outcome not recorded (AC6;
  FR-011, FR-017; research R6 steps 6-9, R7). `feat`.
  - **Red first** more scenarios in `revisions.service.feature` (the fake repository can be told to stop holding the
    revision at a given write; a fake `AbortController`; a recording logger):
    1. (AC6, AC13 partial write failure) `en`, `es` publishable; the 2nd write fails → 503 `PUBLISH_WRITE_FAILED`,
       details `{ revision, failedPath: 'static/v2/languages/es.json', written: ['static/v2/languages/en.json'],
       liveChanged: true }`, message "Publish stopped part-way: 1 language(s) were already updated for app users.
       Publish again to finish."; `index.json` not written; revision `failed`; `status().live` still the previous
       published revision; purger not called.
    2. the 1st write fails → `liveChanged: false`, `written: []`, message "Publish failed before anything was written.
       Publish again."
    3. (FR-017) taken over before the first write (`holds` false) → 409 `PUBLISH_TAKEN_OVER`, details `{ revision,
       written: [], indexWritten: false }`; nothing written; the revision stays as the takeover left it.
    4. (FR-017) taken over after the language files (`holds` false at the second fence) → 409 `PUBLISH_TAKEN_OVER`,
       `written` = the language files, `indexWritten: false`, message says they are live; `index.json` not written.
    5. (FR-017) taken over inside the window (`holds` true, `finish` returns undefined) → 409 `PUBLISH_TAKEN_OVER` with
       `indexWritten: true`.
    6. (FR-017) the shutdown signal is aborted before the first write → 503 `PUBLISH_INTERRUPTED`, message "The server
       is restarting. Publish again in a minute."; nothing written; revision `failed`.
    7. `finish` throws a database error after `index.json` was written → the logger gets one error-level line with the
       revision number; the error is rethrown.
  - **Change**: `revisions.service.ts` (fence before the first write and before `index.json`; conditional outcome
    handling), `revisions.errors.ts` (`PublishWriteFailedError`, `PublishInterruptedError`; `PUBLISH_TAKEN_OVER` via
    `CodedConflictError`).

## Phase 3: HTTP

- [X] T006 [US4, US5] Routes, mount, wiring, OpenAPI and access scenarios (AC1, AC10 via the fixtures, AC11, AC12,
  AC14-AC16; FR-001, FR-002, FR-014 to FR-016; research R8, R10, R12; contracts/revisions-api.md). `feat`.
  - **Red first** `src/features/revisions/__tests__/revisions.access.api.feature` + `.steps.ts` (`bindApiFeature`),
    on the fixtures (no language publishable), with the steps `Then there should be no revision` and
    `Then revision <n> should be "<state>"` added to `test/support/api-steps.ts`:
    1. (AC1) an editor session → reaches the service: 422 `NOTHING_TO_PUBLISH`, revision 1 `failed` (the full 201 path
       is T007).
    2. (AC1) a contributor session → 403 `FORBIDDEN`; no revision.
    3. (AC12) body `{ "bucket": "other-bucket" }` → 400 `VALIDATION_ERROR`; no revision. Body `{}` → 422
       `NOTHING_TO_PUBLISH` (accepted).
    4. (AC15) Scenario Outline over credentials, each: status, error code, and "there should be no revision":
       an `upload` bearer token owned by the editor → 403 `FORBIDDEN` (session message); anonymous → 401
       `UNAUTHENTICATED`; an editor session plus an `edit` bearer token (bearer wins) → 403 `FORBIDDEN` (session
       message).
    5. (AC16) an `upload` token owned by `contributor@curiouslearning.org`, and one owned by an admin → 403 with the
       session message ("requires a signed-in session"), not the role message.
    6. (AC14) an `edit` token owned by an admin → 403 session message; no revision.
    7. (AC11) `GET /api/revisions/live` → `{ "live": null, "running": null }` for a contributor and for an `upload`
       bearer token; anonymous → 401.
  - **Change**: `revisions.routes.ts` (`sessionOnly` then `editorOnly` on `POST /`, body via `publishRequestSchema`,
    201 + `Location`; `GET /live`), `revisions.validation.ts`, `index.ts` (`revisionsModule(deps)`), `src/app.ts`
    (`AppDeps.revisions?: { purger?, now?, contentTarget? }`, `'revisions'` in the `CmsDeps` `Pick`; build the
    builder, loader and module with `shutdownSignal` and `logger`; mount row next to `/api/publishing`),
    `src/server.ts` (`revisions: { contentTarget }`: the GCS bucket name or `local`, from
    `contentConfigOf(env).storeConfig`), `test/support/test-app.ts` (`revisions: { purger: <recording fake>, now:
    fixed clock }`), `docs/openapi.yaml` (tag `revisions`; `createRevision` with `security: [cookieAuth]`,
    `x-roles: [admin, user]`, optional empty body, responses 201 (two examples) /400/401/403/409/422/503;
    `getLiveRevision` with `x-roles: [admin, user, contributor]`, 200/401; schemas `Revision`, `RevisionSummary`,
    `RevisionWarning`, `RunningRevision`, `LiveRevision`, `MissingFile`). The existing contract and access scenarios
    pass (the mount is `signed-in` with a route-level session guard).

- [X] T007 [US1-US3] End-to-end publish scenarios (AC3-AC7, AC9, AC10, AC13; research R10). `test` (a failure here is
  fixed in this commit and the type becomes `feat`).
  - **Red first** `src/features/revisions/__tests__/revisions.api.feature` + `.steps.ts`, with the remaining R10 steps
    added to `test/support/api-steps.ts`:
    1. (AC13 first publish, AC1, AC2, AC4) editor session; `es` publishable with `ftm` → 201, `Location`
       `/api/revisions/live`, number 1, state `published`, summary 1/1, warnings `[]`; the content store holds
       `static/v2/index.json` and `static/v2/languages/es.json` typed `application/json` with Cache-Control
       `public, max-age=60`, both revision 1.
    2. (AC13 normal publish) publish twice → the second answer is number 2; the files carry revision 2.
    3. (AC5) `en` and `es` publishable, publish; `en` is retired (`POST /api/languages/en/status`), publish again →
       the index lists only `es`; `static/v2/languages/en.json` still holds revision 1.
    4. (AC13 missing pack, AC3) `es` publishable but its lang pack manifest is missing → 422 `MISSING_FILES` listing
       the path, kind `lang-pack`, `es`, `ftm::es`; the content store does not hold `static/v2/index.json`; revision 1
       is `failed`.
    5. (AC13 partial write failure, AC6) publish once (revision 1 live); then `en` and `es` publishable, "the content
       store fails its 2nd write" → 503 `PUBLISH_WRITE_FAILED` with `liveChanged: true`; `index.json` still revision 1;
       `GET /api/revisions/live` → `live.number` 1.
    6. (AC13 purger failure, AC7) the CDN purger fails → 201 with warning `CDN_PURGE_FAILED`; `GET
       /api/revisions/live` shows it. And: a working purger was asked to clear `static/v2/index.json` and
       `static/v2/languages/es.json`.
    7. (AC13 concurrent, AC9) a publish started by `admin@curiouslearning.org` is running → 409 `PUBLISH_RUNNING`,
       message mentions `admin@curiouslearning.org`, `releasesAt` given; `GET /api/revisions/live` shows it as
       `running`; no new revision. And: one started 11 minutes ago → 201, the old revision is `failed`.
    8. (AC13 nothing to publish, AC10) fixture data → 422 `NOTHING_TO_PUBLISH`; the content store holds no
       `static/v2/` file.
    9. (AC11) after a publish, a contributor's `GET /api/revisions/live` → number, `startedBy`, `startedAt`,
       `finishedAt`, summary, warnings; `running` null.

- [X] T008 [US5] Negative contract test: bearer security on `POST /api/revisions` fails the check (AC17; FR-016;
  research R9). `test`. Depends on T006 (the openapi entry).
  - **Red first** `src/shared/http/__tests__/contract.feature`: Scenario Outline "Documenting a session-only operation
    with bearer security fails the contract check" — `Given the contract documents "POST /api/revisions" with
    <security>` (a deep copy of the loaded contract), `Then the security check should report "POST /api/revisions"`;
    examples `bearerAuth, cookieAuth` and `bearerAuth`. Red: the step does not exist yet (this red is not AC17
    evidence).
  - **Change**: `contract.steps.ts`: extract the comparison of "each operation's security should match the access
    level of its mount" into `securityMismatches(contract)` (same result for the real document), used by both
    scenarios.

- [X] T009 [US5] Record that the AC14-AC17 scenarios fail without the session guard (AC17 last sentence; SC-004;
  research R9). `docs`.
  - In the working tree only, never committed: (a) remove `sessionOnly` from `POST /api/revisions`; run
    `npx jest src/features/revisions/__tests__/revisions.access.api.steps.ts src/shared/http/__tests__/contract.steps.ts`;
    note which scenarios fail (expected: AC15 rows 1 and 3, AC16, AC14, and the existing contract scenario "Each
    operation's security matches its mount's access level"); (b) restore; change the openapi entry of
    `createRevision` to the global security; run again and note the failures (expected: the existing security
    scenario); (c) restore; run again, all green.
  - The record names the two scenarios that **cannot** fail by design and why: the AC15 anonymous row (the mount's
    `requireAuth` answers 401 before any route guard) and T008's negative scenario under the openapi mutation (it
    builds its own contract copy with bearer security). T008's own Red is not counted.
  - **Commit**: `specs/032-revisions/evidence/session-guard.md` with the commands, the commit SHA they ran on, and the
    failing/passing scenario names for (a), (b), (c), plus the `[X]` for T009. `git status` clean of source changes
    before committing.

## Dependencies

- T001 → T002 → T003 → T004 → T005 → T006 → T007 → T008 → T009 (shared files; run in order).
- T006 needs T001-T005; T007 needs T006 (routes, test context); T008 needs T006 (the openapi entry); T009 needs T006
  and T008.

## Before the PR (not tasks)

- QA agent pass (spec ACs, gates, commit hygiene, the evidence file); findings become tasks T010+.
- Jira comment with the plan and decisions (orchestrator step).

## Phase 4: QA findings (2026-11-21)

- [X] T010 [US2] Log and record the storage error behind a failed write or existence check (QA defect 1). `fix`.
  - **Red first** `revisions.service.feature`: the partial write failure and the unreachable-bucket scenarios also
    assert one `warn` log line with the key and the storage error's message, and that the stored revision's
    `error.details.cause` holds that message while the answered details do not (no internal detail in responses,
    constitution IV).
  - **Change**: `revisions.service.ts` (`put` and the existence check log `logger.warn` with `key` and `error`, as
    `content-items.uploads.ts` does; the logger port gains `warn`), `revisions.errors.ts` (the two 503 errors carry
    the cause's message for the record only; a `ContentCheckError` names the key that failed), spec FR-011 note.

- [X] T011 [US5] Refuse a publish request whose body is not JSON (QA defect 2; FR-015). `fix`.
  - **Red first** `revisions.access.api.feature`: Scenario Outline, an editor POSTs `{"bucket":"other-bucket"}` as
    `text/plain` and as `application/x-www-form-urlencoded` → 415 `UNSUPPORTED_MEDIA_TYPE`, no revision. Today it
    publishes (the JSON parser skips the body, so `req.body` is empty).
  - **Change**: `revisions.routes.ts` (a request with a body that is not `application/json` → 415, the repo's answer for
    a wrong body type, as the MCP endpoint does), `test/support/api-steps.ts` (`I POST "<url>" as "<type>" with:`; the
    sender keeps a given `Content-Type`), `docs/openapi.yaml` (`415` on `createRevision`), the contract doc and spec
    FR-015.

- [X] T012 [US5] Document the revisions error codes in the `Error` schema (QA defect 3; FR-016). `fix`.
  - **Red first** `src/shared/http/__tests__/contract.feature`: "Every error code the revisions feature answers is in
    the Error schema's code enum": the codes found in `src/features/revisions` (constructors of `AppError` subclasses,
    `CodedConflictError`, `UnprocessableEntityError`) are the eight of spec 032 and each is in the enum. Scoped to
    revisions; the older missing codes of other features are listed for a separate ticket.
  - **Change**: `docs/openapi.yaml` (`Error.error.code` gains PUBLISH_RUNNING, PUBLISH_TAKEN_OVER, NOTHING_TO_PUBLISH,
    MISSING_FILES, V2_INVALID_FILE, STORAGE_UNAVAILABLE, PUBLISH_WRITE_FAILED, PUBLISH_INTERRUPTED; `details` is no
    longer described as VALIDATION_ERROR only), `contract.steps.ts`.

- [X] T013 [US2, US3] Close the QA test gaps; no behaviour change. `test`.
  - (a) `revisions.service.feature`: a shutdown seen at the check before `index.json` → 503 `PUBLISH_INTERRUPTED`
    with `written` = the language files and `liveChanged: true`; `index.json` not written.
  - (b) After a partial write, the stored `error` holds `failedPath` and `written` (the service scenario since T010;
    now also `revisions.api.feature`).
  - (c) `revisions.api.feature` AC5: the index's language list, not only its count, before and after the retire.
  - (d) `contentTargetOf` moves from `src/server.ts` to `src/shared/storage/object-store-config.ts`, with a scenario in
    `gcs-object-store.service.feature` (GCS bucket name; `local`).
