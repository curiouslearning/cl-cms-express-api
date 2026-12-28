# Tasks: Reviewer roles and login (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #61. Each task writes its scenarios first and sees them fail,
then implements. One commit per task, fast mode.

## Phase 1: Locked out by default

- [X] T001 [US1] The roles `asset-reviewer` and `game-reviewer` (`src/shared/auth/auth.ts`), `requireStaff()`, and
  `Mount.reviewers`: every signed-in and session mount refuses a reviewer unless opened; `/api/me` gives them no
  permission; the contract's `Role` and the contract test's roles for an unguarded route. Scenarios:
  `auth.service.feature`, `session.service.feature`, and `reviewer-access.api.feature`, which calls every mounted
  operation as each reviewer role.
- [X] T002 [US1] A reviewer's token is refused everywhere and none can be created: `mcp-tokens.principal.ts`,
  `mcp-tokens.service.ts`, `mayCall`. Scenarios: the principal and tokens service features, and every registered tool
  in `reviewer-access.api.feature`.

## Phase 2: Letting a reviewer in

- [X] T003 [US2] Storage: `users.review_languages`, its migration and guarded down, the `docs/migrations.md` row;
  repository contract (mock and Postgres).
- [ ] T004 [US2] `reviewLanguages` on `/api/users`: rules in `users.service.feature`, one API scenario (added, signs in,
  permissions false, removed, refused); `docs/openapi.yaml`.

## Phase 3: What a reviewer sees

- [ ] T005 [US3] `src/features/review`: the three reads, mounted with `reviewers: true`; `docs/openapi.yaml`; the
  enumeration's list gains them. Scenarios: `review.service.feature`, `review.api.feature`.

## Phase 4: Living documents (fragments in `docs/specs/changes/`)

- [ ] T006 PRD: users and roles table, R-01 to R-04, the new requirement and its traceability row; `61-prd.md`.
- [ ] T007 DEVSPEC: 6.2 mounts, 6.3, 6.4 (where reviewers are let in), users, tokens, the review feature; `61-devspec.md`.
- [ ] T008 TESTSPEC: the new feature files' rows; `61-testspec.md`.
