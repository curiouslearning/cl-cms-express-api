# Tasks: The Apps tab and the language app tools are views of the manifest (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md). GitHub issue #124.

**Tests**: mandatory (constitution Principle III). Each task writes or rewrites its scenarios first and sees them fail
(red), then implements; the scenarios are committed with the code that makes them pass. Code a task removes takes its
tests in the same commit.

**Commits**: one task = one commit (its code, its tests, its `[X]`). Subject
`<type>(124-apps-tab-manifest-view): <TaskID> <summary>`; body `Spec: specs/124-apps-tab-manifest-view/tasks.md#<TaskID>`
and `Gates (fast mode): …`.

**Gates**: fast mode (typecheck, lint, `npx jest --maxWorkers=2 <folder>` for each touched feature or area;
`docs/openapi.yaml` also runs the contract test; a documents-only commit runs lint and `env-docs`,
`developer-spec.service`, `architecture`). No `drizzle/` or `*.schema.ts` change, so no local `npm run test:db`; CI on
the pull request is the full run.

## Phase 1: The writes go to the language manifest only (US1, US2)

- [X] T001 The overrides service writes only the language manifest. `language-apps.overrides.ts`: deps
  `{ builder, languageExists, manifest }` (manifest required, `LanguageManifestPort = { change }`); `repository`,
  `now`, `previousList`, `keepOrder`, `nextOverride`, `isDefaultOverride` removed; an app must be in the list (404);
  a game added back has no title. `src/app.ts`: `previousImageApps` removed, deps rewired. Tool descriptions: a
  removed app comes back with its default title (no "keeps its saved title"). Tests: `language-apps.overrides.service.feature`
  rewritten over the language manifests (built by the change-over, the builder with its manifests port): the
  override-row scenarios removed, the manifest ones kept or rewritten (re-added with its default title, an app with
  only an old row is not found, no row written by any change); `language-apps.api.feature` and
  `language-apps.write.mcp.feature`: the "stored override" checks become "stored language manifest" checks, the two
  scenarios about an app whose packs are gone removed; `game-manifests.expand.db.feature` (#121 T024, the previous
  image's list) removed with its steps; the override-row steps of `test/support/api-steps.ts` and `mcp-steps.ts`
  replaced by a language manifest step.

## Phase 2: Reading (US3, US4)

- [X] T002 The games not in the manifest are described without override rows (`assemblePublishedApps`: default title,
  order null, by title then key). Scenario in `language-apps.assemble.service.feature`: an old row's title and order
  do not show on a game the manifest does not list.
- [X] T003 The builder always reads the manifests: `manifests` required in `LanguageAppsBuilderDeps`, the automatic
  branch removed. `language-apps.load.service.feature`: building equals loading the inputs and the published manifests
  and `assemblePublishedApps`; the uploads steps give the builder a manifests port.

## Phase 3: Documents (FR-009)

- [X] T004 `docs/openapi.yaml` (the apps routes' descriptions and `LanguageApp.order`/`title`) and `docs/mcp-tools.md`
  ("Language apps": no override rows, a re-added game has its default title, an app must be in the list).
- [X] T005 PRD: R-30 (no overrides kept in step), R-29 (the games not in the manifest with their default title);
  fragment `124-prd.md`.
- [X] T006 DEVSPEC: 21.1, 21.2 (the overrides service writes only the manifest, the builder always reads it, the games
  not in the manifest), 39 and 39.4 (the dual write is over; rows read only by the change-over; the drop is later), the
  table's row in the data model; fragment `124-devspec.md`.
- [X] T007 TESTSPEC: section 21's rows (overrides service, api, write.mcp, load, assemble), section 46 (the
  `expand.db` row removed), R-30's coverage row, the paragraph on tests added and removed; fragment `124-testspec.md`.
  Counts left to the stamp.

## Phase 4: Review findings

- [X] T008 Review finding (LOW): `docs/migrations.md` said the Apps tab and the tools "keep the overrides in step"; it
  now says they no longer write `language_app_overrides` (#124), the table stays until a later issue drops it, and a
  roll-back to the previous image loses no edits and publishes the same files.
- [X] T009 Review finding (LOW): the list builder no longer reads the override rows (they were loaded and discarded by
  `assemblePublishedApps`). `LanguageAppsDeps.overrides` is optional (`loadLanguageAppsInputs` gives `[]` without it),
  `LanguageAppsBuilderDeps` omits it, `src/app.ts` no longer passes it to the builder; the change-over keeps its read.
  The repository and the table stay. Scenario in `language-apps.load.service.feature`: building reads no override
  rows. No test became unreachable, so none is removed. DEVSPEC 8.2 note names `find`, `put`, `remove`, `putMany` as
  kept only until the issue that drops the table; fragment `124-devspec.md`.
- [X] T010 Review finding (LOW): `docs/openapi.yaml` says what the code does now: the reset's `204` is "back on with
  its default title and keeps its place", and `LanguageAppList` lists the games not in the manifest "by title then
  key, with their default title". The web's contract snapshot is refreshed if it keeps descriptions.
- [X] T011 Record the product decision of 2026-12-21 (George) in `spec.md` Clarifications: removed and re-added apps
  take their default title, including games already removed today; no data step.
