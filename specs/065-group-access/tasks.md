# Tasks: Group access and targeting, slice 1 (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [data-model.md](data-model.md),
[contracts/rest-api.md](contracts/rest-api.md), [research.md](research.md), [quickstart.md](quickstart.md). Issue #65.

**Scope**: part 1a (stories 1 to 3 in the API). Part 1b, the screen, has its own folder in `cl-cms-react-app`. Slice 2
(stories 4 and 5, FR-020 to FR-028) has no tasks: it waits for Stephanie and Creesen.

**Tests**: mandatory, inside each task: its scenarios are written first and seen to fail. One commit per task, fast mode.

## Phase 1: Setup

Nothing to set up: no new dependency, setting or tool.

## Phase 2: Foundational (storage)

- [X] T001 The tables `groups` and `group_manifests` (`src/features/groups/groups.schema.ts`, columns and checks as in
  data-model.md: code `^[a-z0-9]+(-[a-z0-9]+)*$`, 3 to 32, unique; status `open` or `closed`; one manifest per language
  by the primary key), migration `drizzle/0048_groups.sql` with its guarded `drizzle/down/0048_groups.sql`, the
  repository interface, mock and Postgres (`groups.repository*.ts`) with one contract
  (`src/features/groups/__tests__/groups.repository.feature`), registered in `src/shared/data/repositories.ts` and
  `src/shared/db/schema.ts`; both tables in the content copy's plan (`src/shared/db/copy/copy-plan.ts`, FR-012), with
  `docs/migrations.md`, `docs/content-copy.md` and `docs/prod-cutover-runbook.md`.

## Phase 3: User Story 1 - Set up a group and give it a manifest (Priority: P1) MVP

**Goal**: the CMS records which group gets which manifest for which language.

**Independent test**: create a group, give it a pilot manifest, read it back; Publish's preview is what it was.

- [X] T002 [US1] The rules in `src/features/groups/groups.service.ts`: create, rename, give (replacing the language's
  manifest), take away, versions (`GROUP_CHANGED`), `GROUP_CODE_TAKEN`, `LANGUAGE_PURPOSE`, unknown group or manifest
  (FR-001 to FR-004, FR-006). Scenarios: `groups.service.feature`.
- [X] T003 [US1] Giving a manifest locks its row, so one deleted at the same moment is refused and nothing is stored:
  `lockGameManifestIn` in `src/features/game-manifests/game-manifests.repository.postgres.ts`, wired in
  `src/shared/data/repositories.ts`. Scenarios: `groups.repository.feature` (a manifest that is gone) and
  `src/features/groups/__tests__/groups.manifest-lock.db.feature` (Postgres only).
- [X] T004 [US1] The routes (`src/features/groups/groups.routes.ts`, `groups.validation.ts`), the mount in `src/app.ts`,
  `docs/openapi.yaml`, and the audit log's kind of record `group` (`src/features/audit-log/audit-log.record-types.ts`).
  Writes are session-only and editor-only from the start (FR-005). Scenarios: `groups.api.feature`, one of them showing
  that the preview and a Publish write what they wrote without the group (FR-011, SC-003).

## Phase 4: User Story 2 - Only the right people, and always on record (Priority: P1)

**Goal**: every change of a group is an editor's, and is in the audit log.

**Independent test**: try every write as a contributor and with a token; read the log for a group and for a manifest.

- [X] T005 [US2] One entry per stored change: the replaced manifest's id is a record of the entry, and a PATCH or PUT that
  changes nothing leaves none (`groups.routes.ts`, `src/features/audit-log/audit-log.coverage.ts`, FR-009). Scenarios:
  `src/features/groups/__tests__/groups.audit.api.feature`.

## Phase 5: User Story 3 - Close a group, and keep its manifests safe (Priority: P2)

**Goal**: a study ends without its code being reused or its manifests vanishing.

**Independent test**: close a group and try to change it; try to delete a manifest it lists; delete a language.

- [X] T006 [US3] Close and reopen: `status` in PATCH, `GROUP_CLOSED` for every other change of a closed group, the list's
  `?status=` (FR-007; `groups.service.ts`, `groups.validation.ts`, `docs/openapi.yaml`). Scenarios:
  `groups.service.feature`, `groups.api.feature`.
- [X] T007 [US3] Deleting a manifest a group lists, open or closed, is 409 `MANIFEST_IN_GROUPS` with
  `details.groups [{ id, code, name }]`, read inside the delete's transaction (FR-008;
  `src/features/game-manifests/game-manifests.service.ts` and its repositories, `src/shared/data/repositories.ts`,
  `docs/openapi.yaml`). Scenarios: `game-manifests.service.feature`, `groups.api.feature`,
  `groups.manifest-lock.db.feature`.
- [X] T008 [US3] Deleting a language removes its rows from groups, in the delete's transaction (FR-008;
  `src/shared/data/repositories.ts`). Scenarios: `groups.repository.feature`, `groups.api.feature`.

## Phase 6: Living documents (fragments in `docs/specs/changes/`)

- [X] T009 `docs/specs/PRD.md`: R-64, what R-05, R-50, R-52 and R-54 gain, the traceability row; `65-prd.md`.
- [X] T010 `docs/specs/DEVSPEC.md`: mount, session-only writes, the groups section, manifests' delete, audit kinds,
  migrations, the content copy; `65-devspec.md`.
- [X] T011 `docs/specs/TESTSPEC.md`: the new feature files' rows and R-64's trace; `65-testspec.md`.
- [X] T012 The full gates' results: `docs/specs/changes/65-testspec-42.md`.

`docs/specs/UISPEC.md` is unchanged: the screen is the web repository's S41.

## Phase 7: The independent review

- [X] T013 The waiting scenarios of `groups.manifest-lock.db.feature` see the wait in `pg_stat_activity`, so they fail without the
  locks, and a language deleted while one of its manifests is given is raced too.

- [X] T014 DEVSPEC 40.3 lists the writes that may store nothing without the DELETE, which always changes something, and section 43
  says that `expectedVersion` is checked before the group's status.

- [X] T015 The scenario "the next Publish writes the same files" (SC-003) compares the stored files' contents, with the pilot
  manifest in QA and listed by a group.

- [X] T016 The mocks of groups and manifests share one lock per manifest, so giving a manifest and deleting it, or its language,
  never interleave (`src/shared/data/repositories.ts`). Scenario outline: `repositories.service.feature`.

- [X] T017 george's decision of 30 December: a closed group keeps blocking the delete of a manifest it lists. The refusal says
  to reopen the group, take the manifest away and close it again; `spec.md`, `docs/openapi.yaml`, DEVSPEC 39. Scenario:
  `game-manifests.service.feature`.

- [X] T018 `spec.md`, slice 2: a listing left behind by the release before this one (its manifest deleted) is left out and
  logged by the Publish (FR-020).

- [X] T019 Merge `develop` (#178, #40, #182) and make the migration again as `0048_groups` with its down; the counts in the
  TESTSPEC (33, 34, 46) and the DEVSPEC (68 error codes, 49 migrations, 34 moved tables) counted again.

- [X] T020 A language's delete names the groups that lose its manifests in its audit entry's `records`, so a group's history
  explains a manifest that is gone. No group's version changes. PRD R-54, DEVSPEC 12.2 and 43, `docs/openapi.yaml`. Scenarios:
  `language-references.repository.feature`, `groups.repository.feature`, `groups.audit.api.feature`.

- [X] T021 Merge `develop` (#41): groups are now DEVSPEC section 43 and TESTSPEC section 50, after the recording worklist; the
  counts are counted again.

- [X] T022 The lock scenario of a language's delete expects the answer T020 gave the delete: the groups it was taken from.

- [X] T023 Merge `develop` (#183); no conflict.

- [X] T024 Full gates on `183fe800`: all pass; the results are in `docs/specs/changes/65-testspec-42.md`.

- [X] T025 Second review, L: a scenario of `languages.write.mcp.feature` where the language deleted by a tool leaves a group, so
  the audit entry names the group. It fails without `ctx.touched(groupIds, …)` in `languages.tools.ts`.

- [X] T026 Second review, L: the cutover runbook says 34 moved tables, as `MOVED_TABLES`, and names `library_reviews` in its example.

- [X] T027 Second review, L: the comment on `remove` in `languages.service.ts` names the groups too.

- [X] T028 Full gates on `41e9f21a`: all pass; the results are in `docs/specs/changes/65-testspec-42.md`.

## Dependencies

T001 → T002 → T003 → T004 → T005 → T006 → T007 → T008 → T009 to T012. Story 2 and story 3 each need only story 1.
Nothing runs in parallel: the tasks share the groups files, `repositories.ts` and `docs/openapi.yaml`.

## Implementation strategy

The first four tasks are the MVP and are safe to release alone: nothing published changes. Stories 2 and 3 follow in
order, then the documents.
