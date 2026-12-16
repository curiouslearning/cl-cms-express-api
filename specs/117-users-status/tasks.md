# Tasks: Users list with active and deactivated users

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required by the constitution (Principle III). Each behaviour task writes its Gherkin scenarios first, sees
them fail (red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode (asked for by the user for this work). Before each commit: `npm run typecheck`, `npm run lint`
and the tests of the files the commit touches; a documents-only commit runs lint and the `env-docs`,
`developer-spec.service` and `architecture` tests. The full gates (`typecheck`, `lint`, `test:coverage`, `test:db`)
run once before the pull request.

## Format: `[ID] [Story] Description`

---

## Phase 1: Behaviour

- [X] T001 [US1, US2] Service. `src/features/users/users.types.ts` (`UserStatus`; `User` gains `status` and
  `deactivatedAt`), `src/features/users/users.validation.ts` (`listUsersQuerySchema`, `UserListStatus`) and
  `src/features/users/users.service.ts` (`list(status = 'active')`; `toUser` fills the two fields). Scenarios first in
  `src/features/users/__tests__/users.service.feature` (`users.service.steps.ts`): every user with their status and
  when they were removed; the deactivated users only; the default lists active users only, each marked active; a
  removed and re-added user is listed once, active.
- [X] T002 [US1, US2, US3] Route and contract. `src/features/users/users.routes.ts` (`GET /` parses the query),
  `docs/openapi.yaml` (`listUsers`: parameter `status`, `400`; `User`: `status`, `deactivatedAt`). Scenarios first in
  `src/features/users/__tests__/users.api.feature`: an admin lists every user after a removal (status and
  `deactivatedAt`); the deactivated users only; no filter still leaves the removed user out and marks rows active; an
  unknown value is 400 `VALIDATION_ERROR`; an editor asking for every user is 403.

## Phase 2: Living documents

- [X] T003 `docs/specs/PRD.md`: R-03 extended (an admin sees every user, active or deactivated), its traceability
  row, the version, date, trace targets and change-log line.
- [X] T004 `docs/specs/DEVSPEC.md`: section 10 (the `GET /` row with the filter, the `User` fields, the rules), the
  version, date, trace targets and change-log line.
- [X] T005 `docs/specs/TESTSPEC.md`: section 8's scenario counts and description, the totals, the version, date,
  trace targets and change-log line.

## Phase 3: Review of #128

An independent review of pull request #128 found no defect; each finding adds a regression guard or a note.

- [X] T006 [US1, US2] `src/features/users/__tests__/users.api.feature`: the POST of "Adding a user", its GET of the
  returned location and the PATCH of "Changing a user's role" also check `status` `active` and `deactivatedAt` null
  (FR-003; `User` requires both). `src/features/users/__tests__/users.service.feature`: a user removed, added again
  and removed again with a later clock is listed once, deactivated, with the latest removal time.
- [X] T007 [US1] `src/features/users/__tests__/users.repository.feature`: "Deactivating a user…" checks that
  `findAll` still answers the deactivated row (mock and Postgres). `spec.md`'s analyze answer no longer says the
  contract already checked it.
- [X] T008 `docs/specs/PRD.md`: R-03 gains a "**Partly built:**" note (the web Users page shows deactivated users
  once the web half of #117 merges); this branch's change-log line says so. Version stays v0.18.
- [X] T009 `docs/specs/TESTSPEC.md`: section 1's scenario lines (3003), section 8's counts (64; `users.service` 14)
  and description, section 42's full gates after the review; this branch's change-log line says so. Version stays
  v0.27.

`UISPEC.md` (API) is unchanged: the API serves no new page; the Users screen belongs to the web repository's UISPEC in
its own pull request.
