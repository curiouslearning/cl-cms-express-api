# Tasks: Audit log records role and language changes on a user

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #178. Each task writes its scenarios first and sees them fail,
then implements. One commit per task (constitution VIII), fast mode. In order; none runs in parallel with another.

## Phase 1: Foundational

- [X] T001 The entry can hold an access change: `AccessChange` and its `res.locals` accessors in
  `src/shared/http/stored.ts`; the nullable json column `audit_entries.access` (`audit-log.schema.ts`, migration
  `drizzle/0046_audit-user-access.sql` with its down, `docs/migrations.md`); `recordChange`, `recordChanges` and
  `change.access` in `src/features/audit-log/`, null when the handler gave none; `AuditChange.access` in
  `docs/openapi.yaml`. Scenarios: the audit log's repository contract, service (the answer and the error-log line,
  FR-006) and `src/shared/db/__tests__/rollback.db.feature` (FR-007).
- [X] T002 The users repository's `update` answers the row it replaced and the row it stored
  (`src/features/users/users.repository{,.mock,.postgres}.ts`). Scenario: the repository contract, on the mock and on
  Postgres.

## Phase 2: User Stories 1 and 2 (P1) 🎯 MVP

**Independent test**: over HTTP, add a reviewer, change their languages, their role and their note, remove them and add
them back; read the log.

- [X] T003 [US1] [US2] The users service says what access a create, a re-add and an update changed
  (`src/features/users/users.service.ts`), and `users.routes.ts` hands it to the audit log. Scenarios:
  `users.service.feature` (each rule of FR-001 to FR-004), `audit-log.api.feature` (the connection, FR-005).

## Phase 3: Checks left from earlier reviews

- [X] T004 L4: `src/shared/http/__tests__/contract.steps.ts` takes a YAML comment after a text, and a half-open range
  (`[from, to)`), for what they are. Scenarios: `contract.feature`.
- [X] T005 L6: the keyword check of the same file reports `example`, `examples`, `default`, `const` or `enum` without a
  value. Scenarios: `contract.feature`.
- [X] T006 L7: `audit-log.coverage.feature` fails when a kind of entry belongs to two kinds of record.

## Phase 4: Living documents (fragments in `docs/specs/changes/`)

- [X] T007 PRD: R-54; fragment `178-prd.md`.
- [X] T008 DEVSPEC: the table and migration lists, 40.1, 40.3, 6.2; fragment `178-devspec.md`.
- [X] T009 TESTSPEC: sections 47, 34, 31 and the users section; fragment `178-testspec.md`.

## Phase 5: Review of the branch

- [X] T010 L1: the entry's record is the id of the row the write changed (`users.service.ts`, `users.routes.ts`,
  `audit-log.changes.ts`), so the second lookup by email (`Cms.userIdOf`) goes. Scenario: `audit-log.api.feature`.
- [X] T011 M1: a removal holds the access it took away, `after` null (`stored.ts`, `users.service.ts`, `users.routes.ts`,
  `docs/openapi.yaml`, PRD R-54, DEVSPEC 40.3, `spec.md`). Scenarios: the users service and repository contract, the
  audit log's repository contract and API.
- [X] T012 M2: a language's delete names the reviewers it took the language from in its entry's records, through REST and
  MCP (the users and languages repositories, the languages service, route and tool). Scenarios: the users repository
  contract, `language-references.repository.feature`, `users.api.feature`, `languages.write.mcp.feature`.
- [X] T013 L3: the contract test reports any comment after an unquoted one-line description or summary again
  (`contract.steps.ts`, DEVSPEC 6.2). Scenario: `contract.feature`.
- [X] T014 L5: a language-only change and a re-add, read over HTTP (`audit-log.api.feature`).
- [ ] T015 L2: DEVSPEC's known limits say that `at` is the time of the answer.

## Dependencies

T001 and T002 before T003. T004 to T006 stand alone. T007 to T009 last. T010 before
T011; T012 to T015 stand alone.
