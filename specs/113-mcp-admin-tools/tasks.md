---
description: "Tasks for spec 113, MCP admin tools: schema apps, schema versions and asset requirements (API)"
---

# Tasks: MCP admin tools: schema apps, schema versions and asset requirements (API)

**Issue**: [#113](https://github.com/curiouslearning/cl-cms-express-api/issues/113)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/mcp-admin-tools.md](contracts/mcp-admin-tools.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `113-mcp-admin-tools` from `origin/develop` (`00cf274`), worktree
`wt/api-113-mcp-admin-tools`.

**Tests**: MANDATORY (constitution Principle III). Each task writes its scenarios first and sees them fail (red).

## Commits (constitution Principle VIII)

- One task = one commit: its code, its tests and its `[X]` here.
- Subject `<type>(113-mcp-admin-tools): <TaskID> <summary>`; body `Spec: specs/113-mcp-admin-tools/tasks.md#<TaskID>`,
  `Refs #113` and `Gates (fast mode): <what was run>`.
- Fast mode (the user asked for it): before each commit `npm run typecheck`, `npm run lint` and the tests of the files
  the commit touches (Jest at two workers); a documents-only commit runs lint and `env-docs`,
  `developer-spec.service`, `architecture`. The full gates (typecheck, lint, `test:coverage`, build, `test:db`) run
  once at the end of the branch, in containers.

---

## Phase 1: Spec

- [X] T000 Spec artifacts in `specs/113-mcp-admin-tools/`, one `docs(113-mcp-admin-tools)` commit.

## Phase 2: Foundation - the `admin` level (blocks every tool)

**Independent Test**: `npx jest --maxWorkers=2 src/features/mcp src/features/mcp-tokens`.

- [X] T001 Write the scenarios first and see them fail: in `mcp.authorization.mcp.feature`, an admin's `edit`
  token lists every registered tool, a user's `edit` token every tool but the `admin` ones (refused with `FORBIDDEN`),
  an `upload` token of an admin no `admin` or `edit` tool, a demoted admin loses the `admin` tools on the next call,
  and the "every write tool once" scenario runs with an admin's token; a probe tool that requires `admin` in the
  registry scenarios (listed and callable only for an admin's `edit` token); an unknown name is `FORBIDDEN` for a
  user's `edit` token and `NOT_FOUND` for an admin's; the principal carries `ownerRole`. Then add `ownerRole` to the
  token principal (`mcp-tokens.principal.ts`), `ToolContext.ownerRole`, `Requires` `admin`, `mayCall` and the unknown
  name rule in `mcp.registry.ts`, accept `admin` in the catalogue parser (`mcp.contract.ts`), the step and fixture
  changes in `test/support/`, and the permission matrix and `requires` list in `docs/mcp-tools.md`.

## Phase 3: User Story 1 - schema apps (P1)

**Independent Test**: `npx jest --maxWorkers=2 src/features/apps/__tests__/apps.admin src/features/mcp`.

- [X] T002 [US1] Write `src/features/apps/__tests__/apps.admin.mcp.feature` (+ `apps.admin.mcp.api.steps.ts`) with
  `@tool:apps_create`, `@tool:apps_update`, `@tool:apps_delete` scenarios (REST parity with `GET /api/apps/:id`; a
  taken name or engine `CONFLICT`; an unknown engine as REST answers; unlink with `engineSlug: null`; delete of an app
  with documents `CONFLICT`; a user's edit token `FORBIDDEN` while REST refuses the same token with 403, and an admin's edit token allowed on MCP while REST still refuses it with 403 (FR-007); the write
  log line with `appId`) and the REST parity steps in `test/support/mcp-steps.ts`; see them fail. Then add
  `mcp/apps.admin-tools.ts` and `mcp/apps.admin-tool-schemas.ts` (`appsAdminTools`), export it, register it in
  `src/app.ts`, add the write samples and the three catalogue entries. The CLT-158 guard in `mcp.contract.feature`
  becomes "only admin tools manage schema apps". (FR-009's size check is shared by every definition input; its
  scenario is in T003, through an uploaded schema: a definition over 5 MB that passes the definition schema is not
  practical to write in a scenario.)

## Phase 4: User Story 2 - schema versions (P1)

- [X] T003 [US2] Scenarios first, tagged `@tool:apps_check_schema`, `@tool:apps_import_schema`,
  `@tool:apps_save_schema_version`, `@tool:apps_activate_schema_version` (check and import equal REST's answers and
  store nothing; save equals `GET …/schema/versions/:revision`, unchanged definition answers `created: false`, stale
  `baseRevision` `CONFLICT`, invalid definition `VALIDATION` with REST's message and details; a definition above the
  5 MB limit `VALIDATION`; activation of a revision documents lack `CONFLICT`, an already active one answers it);
  see them fail. Then the four tools in `apps.admin-tools.ts`, the samples and the catalogue entries.

## Phase 5: User Story 3 - requirements writes (P1)

**Independent Test**: `npx jest --maxWorkers=2 src/features/requirements src/features/mcp`.

- [X] T004 [US3] Write `src/features/requirements/__tests__/requirements.write.mcp.feature` (+ steps) with
  `@tool:requirements_save`, `@tool:requirements_dry_run`, `@tool:requirements_import`, `@tool:requirements_activate`
  scenarios (engine and book; parity with the REST version and dry-run answers; activation seen by
  `requirements_get`; the same file twice `created: false`; stale `baseRevision` `CONFLICT`; bad rules `VALIDATION`
  with REST's messages; unknown engine `NOT_FOUND`; a user's edit token `FORBIDDEN`); see them fail. Then
  `mcp/requirements.write-tools.ts`, the inputs and output in `requirements.tool-schemas.ts`, the exported file
  schema, the module's `save`/`activate`/`dryRun`/`importFile`, registration in `src/app.ts`, samples and catalogue
  entries.

## Phase 6: Living documents (one commit each)

- [X] T005 `docs/specs/PRD.md`: R-04, R-05, R-22, R-23, R-26 and R-38 (the admin tools and the `admin` level); section 2's tool count
  (67); version, date, one change-log line.
- [X] T006 `docs/specs/DEVSPEC.md`: 6.3.1 (a schema activation through MCP reaches the apps at once), 6.4 (the cap, and the MCP
  `admin` level), 28.2 (context `ownerRole`, the matrix, the unknown-name rule), 28.5 (67 tools, the eleven rows,
  totals, the "No tool …" line), 19 and 20 (their MCP tools); version, date, one change-log line.
- [X] T007 `docs/specs/TESTSPEC.md`: the new feature files and changed scenario counts (sections 18, 19, 27), section 1's summary,
  R-04, R-22, R-23, R-26, R-38 rows (67 tools); version, date, one change-log line.

## Dependencies and parallel work

No task runs in parallel (one agent, shared files).

T001 → T002 → T003 → T004 → T005 → T006 → T007 (T002 to T004 all edit `app.ts`, the samples and the catalogue).

## Implementation strategy

MVP: T001 + T002 (the admin level and the schema app tools). Then T003 and T004, then the documents. UISPEC is not
affected (no screen changes).

## Review of #129

Findings of the independent review of pull request #129, one task and one commit each.

- [X] T008 Annotations: `apps_activate_schema_version` and `requirements_activate` are `idempotentHint: true` (the
  active version again records nothing). `apps_activate_schema_version` is also `destructiveHint: true`: it changes
  what the apps are served at once, with no Publish step, so a client asks the user first. `requirements_activate`
  stays not destructive: a list in force is never served to the apps; the checks and the next Publish read it
  (DEVSPEC 6.3.1). Scenarios first (listed annotations; red), then the tools and their `docs/mcp-tools.md` entries.
- [X] T009 A `NOT_FOUND`'s next step fits what was not found. The apps admin tools: an unknown app names `apps_list`
  for the app ids; an unknown revision of a real app points to `apps_list`'s `latestSchemaRevision` (no MCP tool lists
  an app's schema versions). The requirements admin tools: an unknown engine or book names `engines_list` and
  `engines_list_cores`; an unknown language names `languages_list`; an unknown version gets no next step (no MCP tool
  lists a list's versions, and no tool's answer shows its latest version). Scenarios first (an unknown revision on a
  real app, on a real engine and on a real book; an unknown language; red), then `refused` and `steered`.
- [X] T010 A deactivated admin's `edit` token is refused for an admin tool: a scenario in `mcp.http.api.feature`
  (an admin tool call through `/api/mcp` succeeds, the owner is deactivated, the next call is 401 and runs nothing).
  It proves what the review only inferred (that the token's owner must be active, not just allowlisted); no code
  change unless it fails.
- [X] T011 `docs/specs/DEVSPEC.md` after the review: 28.5's rows for `apps_activate_schema_version` (destructive,
  idempotent) and `requirements_activate` (idempotent), 28.4 (a `NOT_FOUND`'s next step fits what was not found), 6.4
  (a deactivated owner's token is refused before any tool runs); v0.27 kept, date, one change-log line.
- [X] T012 `docs/specs/TESTSPEC.md` after the review: the recounted feature files (sections 18, 19 and 27), section 1's
  counts, the R-04 row and the section 27 note (a deactivated admin's token), section 42's full gates after the
  review; v0.29 kept, date, one change-log line.
