# Tasks: Origin check on signed-in changes, and locale-independent sort orders

**Input**: Design documents from `specs/068-origin-and-sort-orders/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/origin-check.md, quickstart.md

**Tests**: required (Principle III); each task's scenarios are written first and seen red.

**Gates**: fast mode (the user's instruction); full `typecheck`, `lint`, `test:coverage` at the end of the branch.

## Phase 1: Setup / Phase 2: Foundational

None.

## Phase 3: User Story 1 — A cross-site page cannot make a change with a staff member's session (P1)

- [X] T001 [US1] Add `requireTrustedOrigin({ cors, publicApiBase })` in `src/shared/http/origin-check.ts` and run it
  after `requireAuth` for `signed-in` and `session` mounts in `guardsFor` (`src/app.ts`); add change-with-origin steps
  (`When I <METHOD> "<url>" from origin "<origin>"`, optionally `to host "<host>"` and `with:` a body) to
  `test/support/api-steps.ts`; scenarios in `src/shared/http/__tests__/origin.api.feature` with
  `origin.api.steps.ts`: an untrusted origin, `null` and an unparsable value are refused on publish, a language create
  and a user add (session mount), with nothing changed; own host, `PUBLIC_API_BASE`, `CORS_ORIGINS`, localhost outside
  production and no `Origin` pass; a production-like app refuses localhost; a bearer token and a GET are not checked.

## Phase 4: User Story 2 — Lists sort the same on every machine (P2)

- [X] T002 [P] [US2] Languages: `byCode` uses `compareText` in `src/features/languages/languages.repository.ts`;
  scenarios in `src/features/languages/__tests__/languages.order.service.feature` (+ steps) with
  `localeCompare` replaced by a reversed order.
- [X] T003 [P] [US2] Engines: `bySlug` and `byEngineThenSlug` use `compareText` in
  `src/features/engines/engines.repository.ts`; scenarios in `src/features/engines/__tests__/engines.order.service.feature`.
- [X] T004 [P] [US2] Apps: `byId`, `byAppName` and the content comparators use `compareText` in
  `src/features/apps/apps.repository.ts`; scenarios in `src/features/apps/__tests__/apps.order.service.feature`.

## Phase 5: Living documents

- [X] T005 Update `docs/specs/PRD.md`: R-05 (origin check on signed-in changes), §8 or R-06/R-17/R-22 orders;
  status, date, change log.
- [X] T006 Update `docs/specs/DEVSPEC.md`: 6.1 (middleware order), 6.3 (the check), 6.7 (trusted origins), orders in
  12, 15, 19; status, date, change log.
- [X] T007 Update `docs/specs/TESTSPEC.md`: the new feature files in sections 10/31, 11, 14, 18, the R-05 row;
  status, date, change log.

`docs/specs/UISPEC.md` is unchanged (no screen changes).

## Dependencies & Execution Order

T001 first (P1). T002–T004 are independent of T001 and of each other (different files), each its own commit.
T005–T007 last.

## Implementation Strategy

MVP is T001. Each task is green on its own and revertable.
