# Tasks: Users get a stable id; removed users stay readable

**Jira**: [CLT-185](https://curiouslearning.atlassian.net/browse/CLT-185)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/users-api.md](contracts/users-api.md), [quickstart.md](quickstart.md)

**Tests**: MANDATORY (constitution III). Each task carries the scenarios that cover its code; scenarios are written
first and seen to fail.

- One commit per task, subject `<type>(user-ids): <TaskID> <summary> (CLT-185)`, body
  `Spec: specs/037-user-ids/tasks.md#<TaskID>` and `Refs: CLT-185`, with the task's `[X]`.
- **Fast mode** (temporary, agreed for this ticket): before each commit `npm run typecheck`, `npx eslint <changed
  files>` and the targeted `npx jest <paths>` pass on the host (`DATA_SOURCE=mock`); the full suite, coverage and
  test:db run in CI. Each commit body says so.

## AC traceability

| AC (ticket) | Spec | Tasks |
| --- | --- | --- |
| Migration adds and backfills `users.id`; up → down → up; guarded down | US1.4, FR-001–004, R1–R3 | T002 |
| Remove deactivates; no sign-in or tokens; re-add reactivates the same id | US2, US3, FR-005–008 | T003, T004, T005 |
| `currentUser(req).id` for sessions and bearer tokens | US4.1–3, FR-009 | T004 |
| `usersById` port, mock + Postgres contract | US4.4, FR-010, FR-014 | T003, T004 |
| Gherkin api/service scenarios; OpenAPI; contract test | FR-011, FR-012 | T004, T005 |

## Phase 1: Spec

- [X] T001 Spec artifacts `specs/037-user-ids/` (spec, research, data model, contract, quickstart, plan, tasks,
  checklist), one `docs(user-ids)` commit.

## Phase 2: Schema and migration

- [X] T002 [US1] `users.id`, `deactivated_at`, `deactivated_by` with migration `0030_user_ids` and its guarded down
  (FR-001–004; research R1–R3). `feat`.
  - **Red first** `users.repository.feature` (contract, mock and Postgres): the seeded users have their fixture ids,
    all distinct; an inserted user keeps its id and starts active (no deactivation).
  - **Change**: `users.schema.ts` (id with the default and unique index, the two columns), `users.fixtures.ts` (ids),
    `users.service.ts` (`create` generates the id: `generateId` dep), `users.test-seed.ts` (generates ids), callers of
    `insert`; `npm run db:generate -- --name user_ids`; `drizzle/down/0030_user_ids.sql`;
    `rollback.db.feature`/steps and `scripts.db.feature` (head 0030, reports, the "users are removed" step, a new
    scenario: users make the rollback of 0030 need the flag); `docs/migrations.md` (table row, the previous-image note
    of R4).
  - **Targeted**: users tests, `migrations.service`, session and auth tests.
  - **Then stop** and report the branch and head for the draft PR (CI runs test:db).

## Phase 3: Behaviour

- [ ] T003 [US2, US3] Repository: `findByIds`, `deactivate`, `reactivate`; `update` touches active rows only
  (FR-014; research R6). `feat`.
  - **Red first** `users.repository.feature`: findByIds (unknown left out, any state, by email); deactivate records
    time and by, answers undefined for unknown or already deactivated; reactivate restores the entry and keeps the id,
    undefined for unknown or active; update of a deactivated user answers nothing; insert of a deactivated email is
    refused; two simultaneous deactivations or reactivations: exactly one wins.
  - **Change**: `users.repository.ts`, `.mock.ts`, `.postgres.ts`.

- [ ] T004 [US2, US4] The allowlist directory, `usersById` and the caller's id (FR-006, FR-009–011; research R5, R7,
  R8). `feat`.
  - **Red first** `users.directory.service.feature`: findAllowlisted/listAllowlisted leave deactivated users out;
    usersById answers `{ id, email, active }` per known distinct id. `session.service.feature`: the resolved caller
    and the session user carry the id. `mcp-tokens.principal` scenarios: the principal's user id is the owner's.
    API scenario (`users.api.feature`): `/api/me` answers `user.id`; a deactivated user's session, token and test
    header are refused.
  - **Change**: `src/shared/auth/auth.ts` (`CurrentUser.id`, `UserRef`, `UsersById`), `users.directory.ts`,
    `users.auth.mock.ts`, `users/index.ts`, session service/types, `mcp-tokens.principal.ts`, `src/app.ts` (directory,
    `Cms.usersById`), test fixtures that build a `CurrentUser`; `docs/openapi.yaml` (`SessionUser.id`).

- [ ] T005 [US2, US3] Remove deactivates, re-add reactivates; the `User` read model's id (FR-005, FR-007, FR-008,
  FR-011, FR-012). `feat`.
  - **Red first** `users.service.feature`: remove records the caller's id and time and runs `onRemoved` first;
    removing a removed user is not found; re-adding a removed email answers the old id with the new entry; adding an
    active email conflicts. `users.api.feature`: removal keeps the user readable by id and unlisted; removed editor
    cannot sign in; re-adding answers the same id and they can sign in again; GET/PATCH/DELETE of a removed email 404;
    `User.id` on list and create.
  - **Change**: `users.service.ts`, `users.routes.ts`, `users.types.ts`, `users.repository*.ts` (drop
    `deleteByEmail`), the "removed" test steps (`test/support/api-steps.ts`, `mcp-steps.ts`, `mcp-http-steps.ts`,
    `mcp-oauth.flow.api.steps.ts`) deactivate; `docs/openapi.yaml` (`User.id`, remove and add descriptions).

## Phase 4: Before merge

- [ ] T006 Independent review (`code-reviewer`, with a security look at sign-in, deactivation and tokens); its real
  findings become tasks T007 onwards, one commit each. `docs`.

## Dependencies

T002 → T003 → T004 → T005 → T006. Sequential (shared files).
