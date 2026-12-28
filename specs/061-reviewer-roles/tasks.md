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
- [X] T020 M4, Low 10 PRD: R-59 and its traceability; `spec.md` status and the enumeration's task.
- [X] T021 DEVSPEC: the setting, the rules above, section 41.
- [X] T022 TESTSPEC: the scenario counts and R-59's row.

## Phase 6: Findings of the second security review (28 Dec 2026)

- [X] T023 M1 A game reviewer sees what is live: the live revision's stored file for the language, not today's manifest.
  Scenarios: `review.service.feature`, `review.api.feature` (an edit after Publish, a QA-only manifest, a rollback, no
  live revision, a language retired since).
- [X] T024 M2 This branch merges before Git Issue #39: the migration is `0044_user-review-languages`, generated again, and
  `checkMigrations` refuses a migration whose number is not its journal `idx`. Scenario: `migrations.service.feature`.
- [X] T025 L1 The users repository locks each review language in the write's transaction, and refuses one that is gone.
  Scenarios: `language-references.repository.feature` (mock and Postgres).
- [X] T026 L3 Two admins demoting or removing each other leave one: `update` and `deactivate` check the active admins in
  the write's transaction, else 409. Scenarios: `users.repository.feature`, `users.service.feature`.
- [X] T027 L4 `PATCH /api/users/{email}` takes `expectedRole`, the role the admin's page showed; 409 when it is another.
  Scenarios: `users.service.feature`, `users.api.feature`.
- [X] T028 L5 While reviewer accounts are switched off, some of a reviewer's languages can be taken away.
  Scenario: `users.service.feature`.
- [X] T029 L6 Scenarios for the setting's other values; `env.README.md` says an empty value is refused.
- [X] T030 PRD: R-59 and R-03; `spec.md`.
- [X] T031 DEVSPEC: sections 6.4, 10.2, 33 and 41.
- [X] T032 TESTSPEC: the scenario counts.

## Phase 7: Findings of the third review (28 Dec 2026)

- [X] T033 L-2 Every write of an existing user, and `reassignAutoAddManifest`, take one lock first, so a user change and a
  manifest delete never wait on each other. Scenario: `users.repository.feature`.
- [X] T034 L-3 Adding a user, and adding one back, need the caller to be an admin still. Scenarios:
  `users.repository.feature`, `users.service.feature`.
- [X] T035 L-1 `PATCH /api/users/{email}` takes `expectedReviewLanguages`, the languages the admin's page showed; 409 when
  they are others. Scenarios: `users.repository.feature`, `users.service.feature`, `users.api.feature`.
- [ ] T036 DEVSPEC 10 and `spec.md` (requiring `expectedRole`, L-4, waits for the new web's release).
- [ ] T037 TESTSPEC: the scenario counts.
