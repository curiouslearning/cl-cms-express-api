# Tasks: A change to a user says which role the admin saw

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #183. Scenarios first, seen failing. One commit per task
(constitution VIII), fast mode. In order; none runs in parallel with another.

## Phase 1: User Story 1 (P1) 🎯 MVP

**Independent test**: over HTTP, change a user without the role seen, with a wrong one and with the right one.

- [X] T001 [US1] `expectedRole` is required (FR-001, FR-002, FR-004): `src/features/users/users.validation.ts`,
  `users.service.ts`, `docs/openapi.yaml`. New scenario in `users.api.feature`: without it, 400 naming the field and the
  user unchanged, for a role and for a note. Every test that sends the request sends it, so that those expecting 404, 409 or a specific 400
  still reach that case: `users.api.feature`, `users.service.steps.ts`, `content-items.uploads.api.feature`,
  `audit-log.api.feature`, `test/support/api-steps.ts`.

## Phase 2: Living documents (fragments in `docs/specs/changes/`)

- [X] T002 DEVSPEC section 10; fragment `183-devspec.md`.
- [X] T003 TESTSPEC section 8; fragment `183-testspec.md`.

## Phase 3: Full gates

- [X] T004 The full gates once in Docker; numbers in `183-testspec-42.md`.

## Phase 4: Review of the branch

- [X] T005 L1: the outline's changes would each show if they were made: a reviewer with a language, a note and a manifest,
  a row for a manifest alone, and all four read again (`users.api.feature`, TESTSPEC section 8).
- [ ] T006 L2: the scenario of an admin's own demotion checks the error code, so that a missing field cannot pass for it.
- [ ] T007 L3: `spec.md` says what a Users page loaded before web `2443c9e` was deployed gets.
- [ ] T008 The full gates once more, after `develop` is merged in; numbers in `183-testspec-42.md`, section 8's counts.

## Dependencies

T001 before T002 and T003; T004 after them. T005 to T007 stand alone; T008 last.
