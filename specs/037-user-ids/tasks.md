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

- [X] T003 [US2, US3] Repository: `findByIds`, `deactivate`, `reactivate`; `update` touches active rows only
  (FR-014; research R6). `feat`.
  - **Red first** `users.repository.feature`: findByIds (unknown left out, any state, by email); deactivate records
    time and by, answers undefined for unknown or already deactivated; reactivate restores the entry and keeps the id,
    undefined for unknown or active; update of a deactivated user answers nothing; insert of a deactivated email is
    refused; two simultaneous deactivations or reactivations: exactly one wins.
  - **Change**: `users.repository.ts`, `.mock.ts`, `.postgres.ts`.

- [X] T004 [US2, US4] The allowlist directory, `usersById` and the caller's id (FR-006, FR-009–011; research R5, R7,
  R8). `feat`.
  - **Red first** `users.directory.service.feature`: findAllowlisted/listAllowlisted leave deactivated users out;
    usersById answers `{ id, email, active }` per known distinct id. `session.service.feature`: the resolved caller
    and the session user carry the id. `mcp-tokens.principal` scenarios: the principal's user id is the owner's.
    API scenario (`users.api.feature`): `/api/me` answers `user.id`; a deactivated user's session, token and test
    header are refused.
  - **Change**: `src/shared/auth/auth.ts` (`CurrentUser.id`, `UserRef`, `UsersById`), `users.directory.ts`,
    `users.auth.mock.ts`, `users/index.ts`, session service/types, `mcp-tokens.principal.ts`, `src/app.ts` (directory,
    `Cms.usersById`), test fixtures that build a `CurrentUser`; `docs/openapi.yaml` (`SessionUser.id`).

- [X] T005 [US2, US3] Remove deactivates, re-add reactivates; the `User` read model's id (FR-005, FR-007, FR-008,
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

- [X] T006 Independent review (`code-reviewer`, with a security look at sign-in, deactivation and tokens); its real
  findings become tasks T007 onwards, one commit each. `docs`.
  - **Done** 2026-12-02 on T001–T005 (96400b0..1a482ff): FAIL, 1 high, 1 medium, 2 low, 2 nits. Confirmed sound:
    the migration and guarded down, mock/Postgres parity, every credential refusing a removed user through the
    directory, re-adding giving no old role back, the concurrency outcomes, `CurrentUser.id`, the OpenAPI changes.
  - HIGH: `rollback.db.feature` scenarios that roll a seeded database back past 0030 with `--allow-data-loss` expect
    "data was dropped from <their guard>", but the report now lists `column users.id (0030_user_ids)` first (confirmed
    in `rollback.ts` `formatRollback`) → T007.
  - MEDIUM: sessions are kept on removal and never expire, so re-adding an email revives every session from before the
    removal → T008.
  - LOW: a token minted between deleting the tokens and deactivating survives and comes back on re-add → T008.
  - LOW: the docs cover an image rollback, not old and new images serving side by side during a rollout → T009.
  - NITs: `db:seed` keeps the random ids of fixture users that predate 0030 (quickstart note); two doc comments over
    120 characters → T009.

## Phase 5: Review fixes

- [X] T007 Seeded rollback scenarios past 0030 remove the users first, so each still checks its own guard (T006 HIGH).
  `test`.
  - **Change**: `rollback.db.feature`: "And the users are removed" in the 0014, 0021 (outline), 0022, 0023, 0024, 0025,
    0026 and 0028 data-loss scenarios. test:db runs in CI.

- [X] T008 Nothing from before a removal comes back on re-add: removal deactivates first, then deletes the user's
  tokens and sessions; re-adding a removed email deletes them again before reactivating (T006 MEDIUM, LOW). `fix`.
  - **Red first** `session.repository.feature` (contract, mock and Postgres): `deleteByEmail` removes every session of
    the email (any case) and no other. `users.service.feature`: removal deactivates before `onRemoved` runs; re-adding
    a removed email runs `onRemoved` before reactivating; adding an active email does not. `users.api.feature`: a
    session from before the removal stays signed out after re-adding (401), and a new sign-in works.
  - **Change**: `session.repository.ts` (+ mock, Postgres), the session module's `deleteSessionsOf`, `users.service.ts`,
    `src/app.ts` (`onRemoved` also deletes sessions); spec Clarifications and research R6.

- [X] T009 Docs: removing users during a rollout, the seed's ids on an existing database, long comment lines (T006
  LOW, NITs). `docs`.
  - **Change**: `docs/migrations.md` (old and new images side by side: the old one ignores `deactivated_at`, so a
    removal takes full effect only at 100% of traffic; sessions and tokens are deleted either way), `quickstart.md`,
    `users.repository.ts` and `users.test-seed.ts` comments.

## Phase 6: Second review

- [X] T010 Second independent review (a fresh `code-reviewer`, security focus on T007–T009: deactivation, re-adding,
  deleting sessions and tokens, the token-during-removal race, the allowlist directory). `docs`.
  - **Done** 2026-12-02 on 96400b0..0c9e177: PASS WITH FINDINGS, no high or medium; 3 low, 2 nits. Confirmed: every
    credential path (mock, Firebase, session resolve, REST bearer, MCP raw and delegated, OAuth approve, exchange and
    refresh, test header) reads the directory; removal and re-add fail closed; no old role, token, session or OAuth
    grant comes back; mock/Postgres parity; T007 correct by reading `rollback.ts`.
  - LOW: a session or token whose insert was already under way when the removal ran can land after a re-add's
    clean-up and come back → T011.
  - LOW: two admins re-adding one removed email at once: the losing request (409) still runs the clean-up and can sign
    out the user the winner just brought back → T012.
  - LOW (no fix): a concurrent remove's late clean-up can delete credentials made after a re-add; it fails closed.
  - NITs and notes: `deleteByOwner` matches the email exactly while `sessions.deleteByEmail` ignores case; the Postgres
    `lower(email)` delete scans the table; a clean-up that fails after a removal answers 500 and a retry 404; a long
    line in research.md → T013.

- [X] T011 Credentials older than the user's current allowlist entry are refused: a session or MCP token created
  before the owner's `createdAt` (which a re-add resets) no longer resolves (T010 LOW). `fix`.
  - **Red first** `session.service.feature`: a session stored before the user's entry was added no longer resolves.
    `mcp-tokens.principal.feature`: a token created before its owner's entry gives no principal.
  - **Change**: `session.service.ts` (`AllowlistedUser.createdAt`, `resolve`), `mcp-tokens.principal.ts`
    (`principalOf`), the test fakes; research R6.

- [X] T012 Only the re-add that wins cleans up: reactivate first (one conditional write decides the winner), then
  delete the tokens and sessions; a 409 deletes nothing (T010 LOW). `fix`.
  - **Red first** `users.service.feature`: re-adding runs the clean-up after the reactivation; two concurrent re-adds of
    one removed email run it once.
  - **Change**: `users.service.ts`; spec Clarifications, research R6.

- [X] T013 Docs: the clean-up's failure modes and races, the email case contract of the delete-by-email ports, the
  sessions delete's scan, research line widths (T010 LOW, NITs). `docs`.

- [X] T014 A re-add whose clean-up fails still answers the user (201), logging the failure: the clean-up only tidies
  now (T011 refuses what it would delete), and a 500 made the admin's retry a misleading 409. Comments in
  `users.service.ts` say the clean-up runs after the reactivation (re-check of T011–T012, LOW and NIT). `fix`.
  - **Red first** `users.service.feature`: re-adding a removed email whose clean-up fails answers the user, reports the
    failure, and the user is active.
  - **Change**: `users.service.ts` (`onCleanupFailed` dep), `src/app.ts` (logs a warning); research R6 notes the
    accepted lows (the winner's clean-up can sign out a session made in the same instant; a credential authorized
    before a removal but stored after the re-add resolves with the live role).

## Phase 7: Merge with main

- [X] T015 Renumber the migration to `0031_user_ids` after merging `origin/main` (merge commit a526767: CLT-220's
  `0030_revision_rollback_of`, CLT-132, CLT-131). `fix`.
  - **Change**: `npm run db:generate -- --name user_ids` from the schema code (`drizzle/0031_user_ids.sql`,
    `meta/0031_snapshot.json`, journal; same SQL as before); `drizzle/down/0031_user_ids.sql`; `rollback.db.feature`
    (head 0031, reports, counts 32, the users-are-removed step in every seeded data-loss or no-flag scenario past 0031
    including CLT-220's 0030 one, the two 0031 scenarios) and `scripts.db.feature`; docs/migrations.md, the spec's
    plan, research, data model and quickstart. Earlier task entries keep the number they had (0030).

## Dependencies

T002 → T003 → T004 → T005 → T006 → T007 → T008 → T009 → T010 → T011 → T012 → T013 → T014 → T015.
Sequential (shared files).
