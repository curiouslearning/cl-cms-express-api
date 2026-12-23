# Tasks: Audit log of every change through the web app and MCP

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required (constitution, Principle III). Each behaviour task writes its Gherkin scenarios first, sees them
fail (red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode. Before each commit: `npm run typecheck`, `npm run lint` and the tests of each touched folder
(`npx jest --maxWorkers=2 <folder>`). `npm run test:db` runs once at the end (the branch adds a migration). CI is the
full run.

## Format: `[ID] [Story] Description`

---

## Phase 1: Storage

- [X] T001 [US1, US4] Schema and migration. `audit-log.schema.ts`: `via`, `operation`, `path`, `status`, `records`
  (default `{}`), GIN index, the kind check with `change`; `audit-log.types.ts`: `change` kind, `AUDIT_VIA`,
  `AuditChange`. `drizzle/0042_audit-log-changes.sql` (generated) and `drizzle/down/0042_audit-log-changes.sql`;
  `docs/migrations.md` row. Red: the migrations scenarios comparing schema and migrations.
- [X] T002 [US4] Repository. `AuditEntryFilter.record`; mock and Postgres; contract scenarios (a `change` entry reads
  back with its fields; `record` narrows to entries whose records include it).

## Phase 2: Service and route

- [X] T003 [US1, US4] `recordChange` in the service (tries and error log like `record`), `change` in the answer,
  `record` in the query, `docs/openapi.yaml` (`record` parameter, `change` kind, `AuditChange`). Scenarios in
  `audit-log.service.feature` and `audit-log.api.feature`.

## Phase 3: The two seams

- [X] T004 [US1, US3] REST. `audit-log.coverage.ts` (`NOT_RECORDED`), `recordChanges` handler, `recordsChanges(access)`
  and its use in `createAppWithCms`. Scenarios `audit-log.changes.api.feature` (a probe mount: 2xx writes recorded with
  actor, via, operation, path, records, status; `Location` id; 4xx, 5xx and reads not; bearer `via`; a listed
  operation not) and `audit-log.coverage.feature` (every documented write is recorded or listed; every listed
  operation exists). Existing scenarios that count entries narrowed by kind where needed.
- [X] T005 [US2] MCP registry port. `McpRegistryDeps.onWrite` (optional), called after a successful write call with the
  tool, the user and the touched ids; not on errors or reads. Scenarios in `mcp.registry.service.feature`.
- [X] T006 [US2, US3] MCP wiring. `toolChangeRecorder(recorder)` (skips `NOT_RECORDED_TOOLS` and calls that touched
  nothing; service scenarios), wired in `buildCms`. The "every write tool" scenario checks one `change` entry per
  changing tool.

## Phase 4: Living documents (fragments only)

- [X] T007 `docs/specs/PRD.md`: R-42, R-54, R-56, the traceability rows; fragment `docs/specs/changes/118-prd.md`.
- [X] T008 `docs/specs/DEVSPEC.md`: section 40 (change entries, the seams, the coverage list, the filter, limits),
  section 19's note, section 35's line, the MCP registry, the migrations list; fragment `118-devspec.md`.
- [X] T009 `docs/specs/TESTSPEC.md`: section 47's new feature files and R-42's row; fragment `118-testspec.md`.

`UISPEC.md` is unchanged: no screen in this branch.

## Phase 5: Found by `npm run test:db`

- [X] T010 `rollback.db.feature`: a failed run leaves the 43 rows of the migrations up to `0042_audit-log-changes` in the
  tracking table (it said 42).
- [X] T011 `rollback.db.feature`: rolling 0038 back with a stored entry also reports 0042's table guard on
  `audit_entries`, as 0042's down documents (any entry makes it need the flag).

## Phase 6: Independent review (CHANGES REQUESTED)

- [X] T012 [HIGH] One entry per request. `/api/languages` is mounted three times, and each mount's `recordChanges`
  wrapped `res.end` again, so a language-app write stored up to three entries. The first wrap marks the response
  (`res.locals`) and later mounts leave it. Scenarios: a probe path mounted twice records one entry; a real
  `PUT /api/languages/{code}/apps/order` records exactly one. No other path is mounted more than once.
- [X] T013 [MEDIUM] A hung store cannot hold an answer for long: each try gives up after `RECORD_TRY_TIMEOUT_MS`
  (2 s) and counts as a failed try, so the most a write's answer waits is 3 × 2 s plus the 0.2 s and 1 s waits
  (7.2 s), then the entry goes to the error log. Scenario: a store that never answers.
- [X] T014 [MEDIUM] No other person's email is kept. For `POST /api/users`, `PATCH` and `DELETE /api/users/{email}` the
  entry's path is the contract's (`/api/users/{email}`) and its records are the person's user id (users keep their id,
  spec 037), never the email. Scenario: the entry holds no email but the actor's.
- [X] T015 [LOW] Which token: `change.tokenId`, the token's id (never its value), for a bearer change on REST and an
  MCP change; null for a session. Column `token_id`, in this branch's `0042_audit-log-changes` regenerated in place
  with its down and rollback scenarios; `docs/openapi.yaml` follows.
- [X] T016 [LOW] Timing edges: a malformed `Location` is recorded without that id (the answer is still sent); a handler
  that answers and then throws sends one response and stores one entry.
- [X] T017 `docs/specs/DEVSPEC.md`: the audit table's data-model row (kinds, change columns, GIN index), 40.3's
  timeout, users and token id, the timing edges; fragment `118-devspec.md`.
- [X] T018 `docs/specs/TESTSPEC.md`: the review's scenarios; fragment `118-testspec.md`.
- [X] T019 `docs/specs/PRD.md`: R-54's change entries name the token by its id, keep a person's user id rather than
  their email, are one per request, and each try is limited; fragment `118-prd.md`.

## Phase 7: Merge-up with develop (#55)

- [X] T020 A write that stored nothing is not a change. `POST …/language-version` and `app_contents_copy_to_language`
  answer a dry run and a call with references missing or needing a choice without storing anything: their handlers
  mark it (`markNothingStored`, `ctx.nothingStored`), and the audit log honours the mark for the writes listed in
  `RECORDED_WHEN_STORED` / `RECORDED_WHEN_STORED_TOOLS` with their reasons. A stored draft is one entry naming the
  source document, the new document and its draft. Scenarios in `apps.language-version.api`, `apps.write.mcp` and
  `audit-log.coverage`; DEVSPEC 40.3 and TESTSPEC section 47 through the fragments.
