---

description: "Tasks for spec 027, game asset requirements (API)"
---

# Tasks: Game asset requirements (API)

**Jira**: [CLT-129](https://curiouslearning.atlassian.net/browse/CLT-129)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/game-asset-requirements-contract.md](contracts/game-asset-requirements-contract.md), [quickstart.md](quickstart.md)

**Prerequisites**: plan.md and spec.md. Branch `clt-129` from `main` (`0b6a203`).

**Tests**: MANDATORY (constitution Principle III). Each task includes the Gherkin scenarios and step definitions that
cover its code; tests are not split into separate tasks that would be committed failing.

**Organization**: by user story, in the constitution's layer order inside each (schema, repository, service, routes).
Every task names the POC files (`poc/clt-129-asset-requirements`) whose code it reuses.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependencies)
- **[Story]**: the user story (US1 to US6)

## Commits (constitution Principle VIII)

- One task = exactly one commit: the task's code, its tests, and its `[X]` in this file.
- typecheck, lint and test (incl. coverage) MUST pass at every task commit; `git revert <sha>` undoes exactly one task.
- Subject: `<type>(requirements): <TaskID> <imperative summary> (CLT-129)`; body line:
  `Spec: specs/027-game-asset-requirements/tasks.md#<TaskID>`; trailer `Refs: CLT-129`.
- Spec artifacts are committed as `docs(requirements): ...` before the first task commit. No squashing or rewriting.

---

## Phase 1: Setup

- [X] T001 Spec artifacts: `specs/027-game-asset-requirements/` (spec, plan, research, data model, quickstart,
  contract, tasks, checklist), one `docs(requirements)` commit.

---

## Phase 2: Foundational (blocks every story)

- [ ] T002 Types and request schemas (FR-002 to FR-005, FR-024).
  - **Red first**: `src/features/requirements/__tests__/requirements.validation.feature`: a key with an upper-case
    letter, a leading dash or 65 characters is refused; a label of only spaces is refused; `minCount` -1, 1.5 and
    100001 are refused; 21 checks, 101 rules and a 2001-character note are refused; a tag on a letters rule, a
    41-character tag, a `usedBy` of `foo`, a stones check on letters and audio twice are refused with the contract's
    messages; `allMustPass: false` is left out of the parsed rule; a tag is NFC-normalised and trimmed; a file with
    `formatVersion` 2 is refused, an unknown top-level field ignored, an unknown rule field refused; a missing filter
    and missing checks become `{}` and `[]`.
  - **Add**: `requirements.types.ts`, `requirements.validation.ts` (POC: both files as they are).

- [ ] T003 Tables and migration (FR-012, FR-034).
  - **Red first**: `src/shared/db/__tests__/rollback.db.feature` and `scripts.db.feature`: the new migration is the
    head; up → down → up round-trips; a rollback past it with a saved list needs `--allow-data-loss`. The down-file
    check in `npm test` passes.
  - **Add**: `requirements.schema.ts`; `npm run db:generate` → `drizzle/<NNNN>_requirements.sql` and meta; the down
    file with both guards; `src/shared/db/schema.ts` re-export (POC: `drizzle/0023_requirements.sql`, its down file,
    the two test pins).

- [ ] T004 Repository: contract, mock and Postgres (FR-006, FR-009, FR-010, FR-012).
  - **Red first**: `requirements.repository.feature`, run on the mock in `npm test` and on Postgres in
    `npm run test:db`: revisions count 1, 2, 3 per list, separately for a game and each of its books; versions come
    back newest first; `findVersion` of a missing revision is empty; activations come back newest first, in insertion
    order at the same instant; Postgres refuses a second row with the same list and revision with `ConflictError`.
  - **Add**: `requirements.repository.ts` (records inferred from the tables, `seq` left out),
    `requirements.repository.mock.ts`, `requirements.repository.postgres.ts`, registration in
    `src/shared/data/repositories.ts` (POC: the three files; infer the two record types instead of declaring them).

**Checkpoint**: lists can be stored and read back.

---

## Phase 3: User Story 1 - Check a language against a game's list (P1) 🎯 MVP

**Goal**: any signed-in user checks a language against FTM's list (its built-in draft, or a stored version).

**Independent Test**: `GET /api/requirements/ftm/check?language=en` against the mock app.

> **NOTE**: Each task carries its own tests. Inside the task, write the scenarios FIRST and see them FAIL locally,
> then implement until green, then commit once. Never commit a failing scenario.

- [ ] T005 [P] [US1] The pure check (FR-018, FR-019).
  - **Red first**: `requirements.check.feature`: too few items is blocking; enough passing items is complete; items
    without audio don't count and are listed; failing items beyond the minimum make the rule warnings; a warning check
    still counts the item; every item required: every matching item must pass, and the minimum is still a floor; text
    length counts characters as a reader sees them ("पुस्तकालय" is 5); stones count segments, and a word not split yet
    fails (outline); the overall status is the worst rule status, and no rules is complete (outline).
  - **Add**: `requirements.check.ts` (POC: as it is).

- [ ] T006 [US1] Checking a game in the service (FR-013 to FR-015, FR-017, FR-020, FR-022, FR-033).
  - **Red first**: `requirements.lists.feature`: until a version is active, FTM's list is the built-in draft (`letters`,
    `words`, revision null); a check of FTM uses it; a version made active in the repository is used instead; `crwp`
    with no list answers `no-requirements` with no rules; an unknown language is `Unknown language`, also for `crwp`;
    an unknown game is `Unknown engine`; a rule used by an app deleted since has 0 matching and says "no longer
    exists"; a rule matching 450 items reads three pages and counts them all; word segments are read only when a rule
    has a stones check.
  - **Add**: `requirements.sets.ts`, `requirements.service.ts` (ports, `ensureScope`, `engineList`, `run`, `check`,
    `get`) (POC: the service's check path).

- [ ] T007 [US1] Routes for the list in use and the check (FR-013 to FR-015, FR-021, FR-035).
  - **Red first**: `requirements.api.feature` (mocks in `npm test`, Postgres in `npm run test:db`): a signed-in user,
    contributor included, reads FTM's list in use and checks English (200, the contract's `CheckResult`); a game with
    no list is 404 on `GET /{engine}` and `no-requirements` on the check; an unknown language is 404; an empty
    language is 400 `Language is required`; without a session, 401.
  - **Add**: `requirements.routes.ts` (the two routes), `index.ts` (`requirementsModule`), the mount and the ports in
    `src/app.ts` (library list, word segments from phonics, engine, language and app existence), the two routes in
    `docs/openapi.yaml` (tag `requirements`) (POC: the routes file, `index.ts`, the `app.ts` block).

**Checkpoint**: US1 works on its own with FTM's built-in draft.

---

## Phase 4: User Story 2 - Admins keep versioned lists (P1)

**Goal**: admins save, activate and audit a game's list.

**Independent Test**: save, activate and read the log of `ftm` through the API.

- [ ] T008 [US2] Saving and activating in the service (FR-004 to FR-011).
  - **Red first**: `requirements.lists.feature`: a list's first version is active and checks use it; a later version
    waits until an admin activates it; a save on top of a ZIP's version nobody activated waits (the ZIP's version put
    in the repository); a save started from an older version is refused ("changed since you started",
    `latestRevision`); the log reads "activated 2, saved 2, activated 1, saved 1"; activating the active version again
    logs nothing; two rules with one key, an unknown app, an empty game list are refused; an unknown game or book is
    not found.
  - **Add**: `save`, `activate`, `versions`, `version`, `log`, `checkList`, `activateIfFirst` in
    `requirements.service.ts` (POC: as they are).

- [ ] T009 [US2] Routes for saving, versions, activation and the log (FR-008, FR-010, FR-011, FR-032, FR-035).
  - **Red first**: `requirements.api.feature`: an admin saves (201, version 1, active, `savedBy` the admin's email);
    a stale `baseRevision` is 409 `REQUIREMENTS_REVISION_CONFLICT` with `details.latestRevision`; an unknown body field
    is 400; versions list newest first with `ruleCount`; a missing version is 404 and revision `0` is 400; an admin
    activates (200, `active: true`); the log answers `{ entries }`; a user and a contributor get 403 on save and
    activate.
  - **Add**: the four routes in `requirements.routes.ts` and `docs/openapi.yaml` (POC: as they are).

---

## Phase 5: User Story 3 - A book changes its game's list (P2)

**Goal**: a book's list replaces or adds rules, and each checked rule says which.

**Independent Test**: check `crwp`'s book `my-family` with a game list and a book list.

- [ ] T010 [US3] Merging a book's list, and the book routes (FR-001, FR-016, FR-021).
  - **Red first**: `requirements.lists.feature`: the book replaces `letters` and adds `sounds` ("letters replaced by
    the book needing 3, words from the engine needing 0, sounds added by the book needing 0"); a book with no list is
    checked against its game's (`coreList` null); a book's list on a game with no list is checked alone; an empty book
    list saves as version 1 and changes nothing; neither list → `no-requirements`; an unknown book is `Unknown book`.
    `requirements.api.feature`: the same routes answer under `/{engine}/cores/{book}`.
  - **Add**: `requirements.merge.ts` (with `replaces`), the book scope in `run`, `ensureScope` and the router
    (`/:slug/cores/:core`), the book routes in `docs/openapi.yaml` (POC: as they are).

---

## Phase 6: User Story 4 - Admins dry-run an unsaved list (P2)

- [ ] T011 [US4] Dry run (FR-023).
  - **Red first**: `requirements.lists.feature`: a dry run of FTM needing 3 letters is blocking, from `dry-run`, and
    FTM still has 0 versions; a stones dry run counts each word's stones (2 matching, 1 passing); a book's dry run
    merges the game's list in use. `requirements.api.feature`: 403 for a non-admin, 404 for an unknown language, 400
    for a refused rule.
  - **Add**: `dryRun` in the service, `POST …/dry-run` in the routes and `docs/openapi.yaml` (POC: as they are).

---

## Phase 7: User Story 5 - Lists from a file (P2)

- [ ] T012 [US5] Importing a file by hand (FR-024 to FR-026).
  - **Red first**: `requirements.lists.feature`: an imported file is saved as version 1 from `import`, active, and the
    same rules again save nothing; a file equal to an older version names it; `"allMustPass": false` matches a version
    without it. `requirements.api.feature`: 201 then 200 with `created`; `formatVersion` 2 is 400; a non-admin gets 403.
  - **Add**: `importInto` and `importFile` in the service, `POST …/import` in the routes (the body parsed as the file
    first) and `docs/openapi.yaml` (POC: as they are).

---

## Phase 8: User Story 6 - A game or book ZIP carries its list (P3)

- [ ] T013 [P] [US6] Finding and reading the file in a ZIP (FR-027 to FR-029).
  - **Red first**: `requirements.package.feature`: the file is found at the root and one folder down, not two folders
    down or under another name (outline); a file that unpacks to 2 MB is refused ("too large"); a 100 kB file whose
    ZIP says 10 bytes is refused by its packed size.
  - **Add**: `requirements.package.ts` (POC: as it is).

- [ ] T014 [US6] What becomes of a ZIP's file (FR-030, FR-031).
  - **Red first**: `requirements.lists.feature`: a ZIP's file becomes version 1 from `package`, not active, and FTM
    still uses its draft; the same file again is `unchanged` 1; a file equal to an older version is `unchanged` with
    that revision; no file is `none`; a broken file is `invalid`; a stones check on letters is `invalid` naming "words
    only"; each library limit is `invalid` with its message (outline); a game file with no rules is `invalid`; a
    database failure while saving is `error`.
  - **Add**: `openPackage` and `messageOf` in the service; `openPackage` in `index.ts` (POC: as they are).

- [ ] T015 [US6] The upload reads the file first and says what became of it (FR-028, FR-031).
  - **Red first**: `src/features/content-items/__tests__/content-items.package.service.feature`: with an object store
    that moves the uploaded file, the requirements file was read while the upload was still there, and the answer
    carries `saved` 7; a language pack's answer has `requirements: null`. `content-items.uploads.api.feature`: an
    engine ZIP without a file answers `{ outcome: "none" }`; a replay answers `requirements: null`.
  - **Add**: the `readPackage` port in `content-items.uploads.ts` and `index.ts`, `RequirementsNotice` and
    `UploadResult.requirements` in `content-items.types.ts`, the wiring in `src/app.ts` (warnings for `invalid` and
    `error`), `UploadResult.requirements` in `docs/openapi.yaml` (POC: as they are).

---

## Phase 9: Polish & Cross-Cutting Concerns

- [ ] T016 Run quickstart.md on the dev stack; `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:db` and
  `npm run build` all pass; the OpenAPI contract scenario covers every new route.
- [ ] T017 QA verification: an independent QA agent checks every acceptance scenario of spec.md against the code and
  the scenarios, and re-runs the gates. Findings become new tasks (T018 onwards), one commit each.

---

## Dependencies & Execution Order

- T001 → T002 → T003 → T004 (foundation) → T005 [P], T006 → T007 (US1) → T008 → T009 (US2) → T010 (US3) → T011 (US4)
  → T012 (US5) → T013 [P], T014 → T015 (US6) → T016 → T017.
- T005 and T013 touch only their own files and can be built while the task before them is in review; each is still its
  own commit, in order.
- Every story after US1 extends `requirements.service.ts`, `requirements.routes.ts` and `docs/openapi.yaml`, so they run
  in the order above.

## Implementation Strategy

1. Phases 1 and 2, then US1: a check against FTM's built-in draft is the MVP.
2. US2 makes lists editable; US3 to US6 add books, dry runs, files and ZIPs, each green and revertable on its own.
3. Checkpoints are agent self-checks; stop and ask only on a real spec gap, contradiction or unsettled product decision.
