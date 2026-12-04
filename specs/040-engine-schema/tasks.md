---

description: "Tasks for spec 040, one gameplay data schema per engine (API)"
---

# Tasks: One gameplay data schema per engine (API)

**Jira**: [CLT-133](https://curiouslearning.atlassian.net/browse/CLT-133) · Roadmap Stage 2, F9

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/engine-schema-contract.md](contracts/engine-schema-contract.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `claude/clt-133-engine-schema-790297` from `origin/main` (`7e04829`).

**Tests**: MANDATORY (constitution Principle III). Each task writes its scenarios first and sees them fail (red).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependencies)
- **[Story]**: the user story (US1 to US3)

## Commits (constitution Principle VIII, fast mode)

- One task = one commit: its code, its tests and its `[X]` here. Subject `<type>(engine-schema): <TaskID> <summary>`,
  body `Spec: specs/040-engine-schema/tasks.md#<TaskID>` and the fast-mode gates line.
- Fast mode (plan.md): typecheck, eslint on the changed files, targeted jest; full suite and `test:db` in CI.

## Phase 1: Foundational (blocks US1 and US2)

- [X] T001 [US1] Store the link: `apps.engineSlug` (nullable text) and the unique constraint `apps_engine_slug_unique`
  in `src/features/apps/apps.schema.ts`; generate the migration (`npm run db:generate -- --name app_engine_link`) with its
  down `drizzle/down/<tag>.sql` (drop constraint and column, `-- guard: column apps.engine_slug`); `uniqueViolationConstraint`
  in `src/shared/db/rows.ts`; `EngineTaken` outcome on `insertApp`/`updateApp` and `findAppByEngine` in
  `apps.repository.ts`, `.mock.ts` and `.postgres.ts`; `engineSlug: null` in `apps.fixtures.ts` (fixtures stay unlinked, research R5); the schema head in
  `src/shared/db/__tests__/rollback.db.feature` and `scripts.db.feature`; every place that builds a whole `AppRecord`
  (`createApp`, test helpers) sets `engineSlug: null`.
  Scenarios first in `apps.repository.feature` (+ `apps.repository.contract.ts`): the seed links no app;
  a new app is unlinked; linking, re-linking to the same engine, unlinking; a second app on the same engine is
  `engine-taken` on insert and update and nothing is written; `findAppByEngine`; deleting the app frees the engine.
  Targeted tests: `src/features/apps/__tests__/apps.repository.steps.ts`, `src/shared/db/__tests__/migrations.service.steps.ts`.

## Phase 2: User Story 1 — an admin ties a game's schema to its engine (P1)

- [X] T002 [US1] Link apps to engines over REST: `engineSlug` in `createAppSchema` (optional string) and
  `updateAppSchema` (string or null) in `apps.validation.ts`; `engineExists` port in `AppsServiceDeps`, wired in
  `src/app.ts` from the engines repository; the rules in `apps.service.ts` (unknown engine 400 at `engineSlug`; taken
  409 `ENGINE_ALREADY_LINKED` with `{ engineSlug, appId, appName }`, checked before the deprecated schema import and
  mapped from the repository's `engine-taken`); `AppSummary.engineSlug` in `apps.types.ts`; `docs/openapi.yaml`
  (`AppSummary.engineSlug`, both bodies, the 409 description, `ENGINE_ALREADY_LINKED` in the error codes if listed).
  Scenarios first in a new `src/features/apps/__tests__/apps.engine-link.api.feature` (+ steps): acceptance scenarios
  US1 1–8 and the edge cases (same engine again, refused patch changes nothing, malformed values, null on create); in
  `apps.service.feature`: the link is checked before a deprecated schema import (no version saved on a refused link).
  Targeted tests: `src/features/apps/__tests__/apps.engine-link.api.steps.ts`, `apps.api.steps.ts`, `apps.service.steps.ts`,
  `src/shared/http/__tests__/contract`.
  *As built*: the "refused link saves no version" check is an API scenario (`apps.engine-link.api.feature`), not a
  service one; and `engineSlug` joined the MCP `apps_list` output schema here, because the existing CLT-158 scenario
  "the tool returns what GET /api/apps returns" fails without it. T004 keeps the description, catalogue and its own
  scenario.

## Phase 3: User Story 2 — anyone signed in reads an engine's schema (P1)

- [X] T003 [US2] `GET /api/engines/{slug}/schema`: `engineSchema(slug)` in the apps module (`index.ts`: the linked app's
  summary and active `SchemaVersion`, or nulls), the `gameplaySchemaOf` port in `EnginesServiceDeps`, `schemaOf(slug)` in
  `engines.service.ts` (404 for an unknown engine), the route in `engines.routes.ts`, `EngineGameplaySchema` in
  `engines.types.ts`, the wiring in `src/app.ts`, `docs/openapi.yaml` (operation `getEngineSchema`, `x-roles` all three,
  400/401/404, schema `EngineGameplaySchema`). Scenarios first: `engines.api.feature` (US2 1–5: linked with a version, no
  app, app without a version, unknown engine 404, no credential 401, a newly activated version shows), `engines.service.feature`
  (the port is not asked for an unknown engine). Targeted tests: `src/features/engines/__tests__`, `src/shared/http/__tests__/contract`.

## Phase 4: User Story 3 — AI clients see an app's engine (P2)

- [X] T004 [P] [US3] `engineSlug` in the MCP `apps_list` output schema and description (`src/features/apps/mcp/`),
  `docs/mcp-tools.md`. Scenario first in `apps.mcp.feature`: `apps_list` returns `engineSlug` (null, then `"ftm"` once linked).
  Targeted tests: `src/features/apps/__tests__/apps.mcp.api.steps.ts`, the MCP catalogue test
  (`src/features/mcp/__tests__`).

## Phase 5: Polish

- [X] T005 Document it: README "Apps, schema versions and content versions" (the engine link, how existing apps map,
  the engine read) and the Engines row of the API table; spec follow-ups referenced. No code. Targeted tests: none
  (docs only); typecheck.

## Phase 6: Review findings (code-reviewer, 2026-12-02: PASS, 3 low, 2 nits)

- [X] T006 Postgres `insertApp`: report `engine-taken` only when the new app asks for an engine; a conflict without a
  link is always `taken` (a racing delete of the name's row could otherwise answer `ENGINE_ALREADY_LINKED` to a create
  that never asked for one). `apps.repository.postgres.ts`. Targeted tests: `apps.repository.steps.ts`.
- [X] T007 The engine read reports one consistent version: `app.schemaRevision` is the returned schema's revision, and an
  app deleted (or its version gone) between the reads gives `schema: null`, never a 404 about the app.
  `apps.service.ts`; a service scenario in `apps.service.feature`. Targeted tests: `apps.service.steps.ts`, `src/features/engines`.
- [X] T008 SC-004: a seeded database with a linked app rolls this migration (0030 then, 0032 since T011) back only with `--allow-data-loss`
  (`src/shared/db/__tests__/rollback.db.feature` + a step in `rollback.db.steps.ts`). Runs in `test:db` (CI only in fast
  mode). Targeted tests: typecheck of the steps file.
- [X] T009 A trimmed engine slug is linked as trimmed (scenario in `apps.engine-link.api.feature`), and
  `ENGINE_ALREADY_LINKED` is in the Error code enum and the `Conflict` response's description (`docs/openapi.yaml`).
  Targeted tests: `apps.engine-link.api.steps.ts`, `src/shared/http/__tests__/contract`.
- [X] T010 CI's test-db: the remaining spec 016 expectations in `rollback.db.feature` still assumed 0029 as head (the
  dry-run list, the tracking-table counts 32→33 and 30→31, the status "applied of 30"→31 with pending up to
  `0030_app_engine_link`). They change again when this migration is renumbered after #28 and #30. Targeted tests: none
  locally (Postgres-only, fast mode); test-db in CI.

## Phase 7: Merge of main (2026-12-04)

- [X] T011 Renumber the migration after main's `0030_revision_rollback_of` (#28) and `0031_user_ids` (#30), merged in with a
  merge commit: drop `drizzle/0030_app_engine_link.sql` (main's drizzle meta kept), regenerate it as
  `drizzle/0032_app_engine_link.sql` with `meta/0032_snapshot.json` (`npm run db:generate -- --name app_engine_link`), move
  the down to `drizzle/down/0032_app_engine_link.sql`; in `rollback.db.feature` and `scripts.db.feature` the head becomes
  `0032_app_engine_link`, the rolled-back lists start with it, the tracking-table counts move 34→35 and 32→33, the status
  reads "of 33", and SC-004 rolls back to `0031_user_ids`; plan.md's migration notes. Targeted tests: apps, engines,
  requirements, MCP, the contract test, the migrations/down-file test; test-db in CI.
- Not fixed (nit, recorded): on create, a taken engine is reported before a taken name (the service checks the link
  first); the contract fixes no order for create.

## Analyze (2026-12-02)

Cross-checked spec ↔ plan ↔ contract ↔ tasks: every FR maps to a task (FR-001/002/008 T001–T002, FR-003/004/005
T002, FR-006/007 T003, FR-009/010/011 no code change and the existing scenarios stay green, FR-012 T002–T005); every
acceptance scenario of US1–US3 is named in a task. No CRITICAL finding. Fixed: T001 must set `engineSlug: null` where a
whole `AppRecord` is built, or typecheck fails at that commit.

## Dependencies

T001 → T002 → T003; T004 after T002 (the field exists); T005 last. Review findings become T006+.
