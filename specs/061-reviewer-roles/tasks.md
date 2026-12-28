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
- [X] T004 [US2] `reviewLanguages` on `/api/users`: rules in `users.service.feature`, one API scenario (added, signs in,
  permissions false, removed, refused); `docs/openapi.yaml`.

## Phase 3: What a reviewer sees

- [X] T005 [US3] `src/features/review`: the three reads, mounted with `reviewers: true`; `docs/openapi.yaml`; the
  enumeration's list gains them. Scenarios: `review.service.feature`, `review.api.feature`.

## Phase 4: Living documents (fragments in `docs/specs/changes/`)

- [X] T006 PRD: users and roles table, R-01 to R-04, the new requirement and its traceability row; `61-prd.md`.
- [X] T007 DEVSPEC: 6.2 mounts, 6.3, 6.4 (where reviewers are let in), users, tokens, the review feature; `61-devspec.md`.
- [X] T008 TESTSPEC: the new feature files' rows; `61-testspec.md`.

## Phase 5: Findings of the code and security reviews (28 Dec 2026)

- [X] T009 H1 Migration order: `checkMigrations` refuses a journal whose `idx` has a gap or whose `when` goes back, and a
  snapshot that does not follow the one before it; 0045's journal `idx` is 44. Scenarios: `migrations.service.feature`.
- [X] T010 H1, M4 `spec.md` "Merging with Git Issue #39": how the second migration to merge is made again, in both orders;
  the DEVSPEC no longer speaks of #39's branch.
- [X] T011 S-H1 `REVIEWERS_ENABLED`, off by default: no reviewer role is given while it is off (create, change, re-add);
  `/api/me` tells an admin (`permissions.canAddReviewers`). Scenarios: `users.service`, `users.api`, `session.service`,
  `app-options.service`. The rollback texts say what the older image gives a reviewer.
- [X] T012 S-L2 A reviewer's languages are kept only from reviewer to reviewer. Scenario: `users.service.feature`.
- [X] T013 S-L3 A change of role or languages is written only on the role it was decided on, else 409. Scenarios:
  `users.repository.feature`, `users.service.feature`.
- [X] T014 S-L1 Staff made a reviewer lose their MCP tokens and connector grants; so does a reviewer made staff, before the
  change, in case the first clean-up failed. Scenarios: `users.service`, `users.api`.
- [X] T015 M1, S-L4 Deleting a language takes it from every reviewer, in the delete's transaction. Scenarios:
  `users.repository.feature`, `users.api.feature` (deleted and created again gives nobody access).
- [X] T016 M3, S-L6 A game reviewer sees published games only. Scenarios: `review.service`, `review.api`.
- [X] T017 M2 `docs/openapi.yaml`: `ReviewAsset.imageUrl`'s description is quoted.
- [X] T018 Low 7 The mock users repository keeps a copy of a patch. Scenario: `users.repository.feature`.
- [X] T019 Low 12 `reviewer-access.api.steps.ts` fails on a router it cannot list.
- [ ] T020 M4, Low 10 PRD: R-59 and its traceability; `spec.md` status and the enumeration's task.
- [ ] T021 DEVSPEC: the setting, the rules above, section 41.
- [ ] T022 TESTSPEC: the scenario counts and R-59's row.
