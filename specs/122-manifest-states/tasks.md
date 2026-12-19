# Tasks: Manifest states and promote (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [data-model.md](data-model.md),
[contracts/rest-api.md](contracts/rest-api.md), [quickstart.md](quickstart.md). GitHub issue #122.

**Tests**: mandatory (constitution Principle III). Each task writes its scenarios first and sees them fail (red),
then implements; the scenarios are committed with the code that makes them pass.

**Commits**: one task = one commit (its code, its tests, its `[X]`). Subject
`<type>(122-manifest-states): <TaskID> <summary>`; body `Spec: specs/122-manifest-states/tasks.md#<TaskID>`, the red
result, `Gates (fast mode): …`.

**Gates**: fast mode (typecheck, lint, `npx jest --maxWorkers=2 <folder>` for each touched feature or area; a
`*.postgres.ts` or `src/shared/db/` change also runs its `*.db.steps.ts` with `npm run test:db -- <paths>
--coverageThreshold='{}'`; `docs/openapi.yaml` also runs the contract test). The branch adds a migration, so
`npm run test:db` runs once locally at the end. CI on the pull request is the full run.

## Phase 1: Storage and initial states (US1, US5)

- [X] T001 State column, migration and initial states. `game-manifests.schema.ts`: `state` text not null default
  `'production'`, check `game_manifests_state_check`. `game-manifests.types.ts`: `GAME_MANIFEST_STATES`,
  `GameManifestState`. `npm run db:generate -- --name game-manifest-state` → `drizzle/0038_game-manifest-state.sql`
  and the hand-written down (drop the check, drop the column, guarded with its default). Repository: `findAll`
  filters by `state` (mock and Postgres; contract scenario). Service: `create` and a new language's manifest make
  `development`; adopt makes `production`. Scenarios: repository contract (state stored and filtered), service
  (a study and a new language's manifest start in Development), adopt (the change-over makes Production), the expand
  db feature (a row inserted without a state, as the previous image does, is `production`).

## Phase 2: Reading the state (US6)

- [X] T002 `state` in the summaries (REST and MCP) and the `state` filter (`GET /?state=`, `game_manifests_list`
  `state`). OpenAPI: `GameManifestState`, the summary's `state`, the list's query. Scenarios: API (every start-up
  manifest is `production`; a new study is `development`; `?state=` filters; a bad state is 400), MCP.

## Phase 3: Promote and move back (US3, US4)

- [X] T003 The QA location (`game-manifests.qa.ts`): `createQaLocation` (`write`, `remove`, `refreshIndex`) and
  `assertQaRoot`. Service scenarios (`game-manifests.qa.service.feature`): the file is the manifest's language file
  with `revision` = its version; the index lists the manifests in QA; remove deletes the file; a root inside
  `static/v2` or not key-safe is refused; a storage failure is 503.
- [X] T004 Promote and move back: service `promote` and `demote` (cross-check gate, `NOTHING_TO_PROMOTE`, state and
  version checks, the QA file before the state, the index after), the state-change port `onStateChange`, routes
  `POST /:id/promotion` and `POST /:id/demotion` (session only, editors), `buildCms({ qaRoot })` wiring with
  `assertQaRoot` at build. OpenAPI: both operations and their codes. Scenarios: service (gate, events, version,
  states), API (`game-manifests.states.api.feature`: promote writes only under `static/qa`, nothing under
  `static/v2`; move back removes the file; token 403; contributor 403; a failing check is 409; wrong state 409).
- [X] T005 A manifest in QA cannot be changed: `MANIFEST_IN_QA` on every write (rename, delete, entries, pins, order,
  `changeLanguageEntries`, so the Apps tab and the `language_apps_*` tools too); a change in Development or Production
  keeps the state. OpenAPI: the code on `ManifestConflict`. Scenarios: service and API.

## Phase 4: Publish (US1, US2)

- [X] T006 Publish writes only language manifests in QA or Production: `PublishedManifest.state`, the list's
  `manifest.state`, `isPublishableLanguage`, the preview drop reason `manifest-in-development` (revisions, Home's
  type, the MCP schema, OpenAPI). Scenarios: v2-publish generator (a Development manifest is not published; QA and
  Production are; no manifests port keeps the old rule), revisions preview (the reason), API (the hard requirement:
  a Development language manifest of an active language with visible games is not in the live files after Publish).
- [X] T007 Publish moves the manifests it wrote to Production: revisions `onPublished` port (publish only, after the
  revision is recorded, failure logged), `markPublished` (QA file removed, index rewritten, `publish` events),
  wiring. Scenarios: revisions service (called with the refs and the publisher; not on rollback; a failure is logged
  and the publish answers), game-manifests service (markPublished), API (a QA language manifest is published and
  becomes Production, its QA file gone; a study in QA stays QA; rollback changes no state).

## Phase 5: Documents

- [X] T008 Developer documents: `parent-app-contract.md` (the QA location, to be confirmed with the parent app team;
  a manifest in Development or QA is never in the live files), `docs/mcp-tools.md` (the state on the manifest tools),
  their versions where they carry one.
- [X] T009 PRD: R-54 (new), R-28, R-32, R-33, R-52, R-05; the traceability rows; fragment `docs/specs/changes/122-prd.md`.
- [X] T010 DEVSPEC: section 39 (states, routes, rules, error codes, QA location, ports), 25 (Publish rule, drop
  reason, `onPublished`), 6.3 (promote and move back of a manifest are session-only), the migration row; fragment
  `122-devspec.md`.
- [X] T011 TESTSPEC: the new feature files' rows, the scenarios; fragments `122-testspec.md` and
  `122-testspec-42.md` (the local `test:db` run). UISPEC unchanged (the Manifests page is the web repository's, #123).

## Phase 6: Review findings (independent review of the branch at `56ac069`)

- [X] T012 (M1) `markPublished` takes the version Publish wrote (`RevisionManifestRef.version`) and moves a manifest to
  Production only when it is still in QA at that version; otherwise it logs and keeps the state. Scenarios (states
  service): a manifest moved back while the Publish ran stays in Development; one moved back, changed and promoted
  again stays in QA.
- [X] T013 (M2) The `onStateChange` port fits the audit log of #63 without changing it: `actor` `{ userId, email }`
  (the routes pass the current user; Publish's `{ email }`), `outcome` and `reason`, and a refused or failed promote or
  move back of an existing manifest is told too (the caller's code and message; `INTERNAL_ERROR` for an unexpected
  error). No import of the audit log. Scenarios (states service): every change carries the user id and outcome; the
  refusals and failures are told; an unexpected error's text is not.
- [X] T014 (L2) Move back stores the state first and removes the QA file after the commit (a failure is logged, the
  move back stands, the index no longer lists it). The promote's orphan file after a failed commit is recorded in the
  spec's edge cases and the DEVSPEC. Scenario (states service): a file that cannot be removed after the move back.
- [X] T015 (L3) The recovery of a language whose create made no manifest gives one state whichever path runs first:
  after the change-over's step is recorded, the start-up makes it in Development, as a read does. Scenario (adopt
  service): a later start makes the missing language manifest in Development; the change-over's stay in Production.
- [X] T016 (L5) Each rule tested once, at the lowest layer (`CLAUDE.md` on `develop`): `game-manifests.states.api`
  drops 4 scenarios that repeat a service rule over HTTP (the Apps tab's `MANIFEST_IN_QA`, the stale version
  `MANIFEST_CHANGED`, a QA language manifest published, a study in QA kept and the rollback) and the
  `MANIFEST_IN_QA` and `MANIFEST_NOT_IN_DEVELOPMENT` steps of the promote's happy path. Kept: one happy path per route,
  the token and role checks, one error per type per route, the cross-check (the library connection), the hard
  requirement and Publish to Production at the level of the files written.
- [X] T017 The project owner's four decisions of 2026-12-19 in `spec.md` (Production stays editable; new manifests
  start in Development and this part is released only with the web part; Publish ships every QA language manifest;
  the QA files are public and the index lists every QA manifest, to be settled with the parent app team), and
  `parent-app-contract` section 15 and 17: the public visibility of the QA location is part of what is to be confirmed.
- [X] T018 PRD: R-54 (Production only at the version published; every QA language manifest ships; Production stays
  editable; refusals reported with who; the QA location's public visibility to be confirmed) and R-32; fragment
  `122-prd.md`.
- [X] T019 DEVSPEC: 39.6 (Production only at the version written; move back's file after the commit and the
  promote's orphan file; the port's actor, outcome and reason and its mapping to the audit log; every QA language
  manifest ships; Production stays editable; the QA location's public visibility), 39.2, 39.4 and 25 (step 7);
  fragment `122-devspec.md`.
- [X] T020 TESTSPEC: section 46's paragraph (the port's actor, outcome and refusals; move back after the commit;
  the raced Publish keeps the state; `states.api` keeps only the wiring; the adopt feature's second scenario);
  fragment `122-testspec.md`. Still 48 scenarios added in all (4 added and 4 removed by the review). Counts left to
  the stamp.

## Phase 7: After merging `develop` (#63's audit log, merge `9958725`)

- [X] T021 Renumber the migration after `0038_audit-log`: this branch's `0038_game-manifest-state` (SQL, snapshot,
  journal entry) dropped, `develop`'s journal and snapshot kept, `npm run db:generate -- --name game-manifest-state`
  gives `0039_game-manifest-state` (the same SQL: the `state` column, its check and default `production`; its snapshot
  follows 0038's). The down is renamed with its guard. `rollback.db` and `scripts.db` read the head 0039, 40
  migrations and the tracking table's counts; both rollback scenarios kept (0038 for the audit log, 0039 for the state,
  now rolled back to `0038_audit-log`). `docs/migrations.md`, the DEVSPEC's migration count and TESTSPEC section 46
  (42 rewritten) follow, with the fragments.
- [X] T022 The manifest states requirement is R-55: `develop` gave R-54 to #63's audit log, which merged first, and
  ids are never renumbered. PRD (R-05, R-28, R-52, R-32, the requirement and its traceability row), DEVSPEC (39.6 and
  the id range), TESTSPEC (section 46's heading and rows, `rollback.db`'s row), the fragments, `spec.md` and the
  checklist name R-55; R-54 in T009 and T018 above means this requirement.
- [X] T023 Wire the audit log (#63): `buildCms` connects the manifests' `onStateChange` port to `auditLog.recorder`:
  `promote` as kind `promote`, `move-back` as `demote`, with the outcome (`succeeded`, `refused`, `failed`, all allowed
  by `audit_entries_outcome_check`, no schema change), the actor `{ userId, email }`, `languages: [langCode]`,
  `manifests: [{ langCode, manifestId, version }]`, the reason, `revision` and `rollbackOf` null. A `publish` change is
  not recorded again (the Publish records itself). Scenarios (`audit-log.states.api`, the wiring has no lower layer): a
  promote, a move back and a refused promote are in `GET /api/audit-log` for an admin; a Publish of a promoted language
  manifest leaves one publish and one promote entry. Left for later: a bearer token refused on promote or move back is
  not logged (the revisions routes' hook reads no manifest; promote and demote would need a service call that reads it).
- [X] T024 PRD: R-55 (promotes and moves back recorded in the audit log, a Publish to Production only as the Publish;
  a refused bearer token not yet), R-54 (promote and demote entries), R-42, R-54's traceability row; fragment
  `122-prd.md`.
- [X] T025 DEVSPEC: 39.6 (the port wired in `buildCms`; the refused token on promote and move back left for later),
  40 (promote and demote entries, the recorder given to the manifests service, `refused` for them), the out-of-scope
  list; fragment `122-devspec.md`.
- [X] T026 TESTSPEC: section 47's row and checks for `audit-log.states.api` (4 scenarios), R-54's coverage row,
  section 46's paragraph (52 added, 42 rewritten, none removed); fragment `122-testspec.md`. Counts left to the stamp.
- [X] T027 TESTSPEC section 42 fragment `122-testspec-42.md`: the local `npm run test:db` after the merge, the
  renumbered migration and the audit log wiring.
