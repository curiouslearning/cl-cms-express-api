---

description: "Tasks for the requirements rules, their missing tests, and the language asset set rule (Git Issue #72)"
---

# Tasks: Requirements rules, their missing tests, and the language asset set rule (Git Issue #72)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[contracts/requirements-routes.md](contracts/requirements-routes.md)

**Prerequisites**: plan.md, spec.md

**Tests**: MANDATORY (constitution Principle III). Each task includes the Gherkin scenarios and step definitions that
cover its code; tests are not split into separate tasks that would be committed failing.

**Gates**: full gates at every task commit (no fast mode): `npm run typecheck`, `npm run lint`,
`npm run test:coverage` and `npm run test:db`, each on the task's own tree, `test:db` on a throwaway Postgres 16. They
run for every task, documents included, one commit after another (research R10).

**Red before green**: T002 and T004 fail first. T001 and T003 only add tests for code that works: each new scenario
is proven by breaking the code on purpose, seeing it fail, and undoing the break (research R7).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US5)
- Include exact file paths in descriptions

## Commits (constitution Principle VIII)

- One task = exactly one commit: the task's code, its tests, and its `[X]` in this file.
- typecheck, lint, test:coverage and test:db MUST pass at every task commit; `git revert <sha>` undoes exactly one task.
- Subject: `<type>(requirements-rules): <TaskID> <imperative summary>`; body lines:
  `Spec: specs/072-requirements-rules/tasks.md#<TaskID>` and `Part of curiouslearning/cl-cms-express-api#72`.
- Spec artifacts are committed as `docs(requirements-rules): ...` before the first task commit. No squashing or
  rewriting task commits before review.

## Living documents (constitution, "Living Specs (SDAD) and Spec Kit")

- `PRD.md` (T006), `DEVSPEC.md` (T007), `TESTSPEC.md` (T008): one task and one commit each, in this order, after the
  code.
- `UISPEC.md` is unchanged: no page the API serves changes.
- Change-log author: `Bernhard Cena`.

## Phase 1: Setup

None: no dependency, configuration or migration.

## Phase 2: Foundational (blocking)

**Purpose**: hold the two requirements stores to the same answers before the routes are tried on both.

- [X] T001 [P] [US1] Add the requirements repository contract (FR-005). Commit type `test`.
  - New `src/features/requirements/__tests__/requirements.repository.feature` with:
    1. revisions numbered from 1 per scope (an engine's list, one of its books' lists, another engine's list);
    2. versions newest first; a revision found; an unknown revision not found;
    3. a version read back with every field as saved (note, rules with a filter, validations and "all must pass",
       source, time, author);
    4. activations newest first, each with its revision and the one it replaced;
    5. an engine's list and its book's list don't see each other's versions or activations;
    6. a copy read back can't change what is stored.
  - New `requirements.repository.contract.ts` (steps taking a store factory, like
    `src/features/library/__tests__/library.repository.contract.ts`), `requirements.repository.steps.ts`
    (`createMockRequirementsRepository`) and `requirements.repository.db.steps.ts`
    (`createPostgresRequirementsRepository` after `resetTestDatabase()`).
  - Red: break each store on purpose (for example, versions oldest first; scopes mixed), see the scenarios fail on it,
    undo.

## Phase 3: User Story 2 - An unknown game or book is named on every route (P1)

**Goal**: read, read a version and activate check the game and book first.

**Independent Test**: the new scenarios in `requirements.lists.feature`; then through HTTP in T003.

- [X] T002 [US2] Check the game and book on read, version and activate (FR-001 to FR-003). Commit type `fix`.
  - `src/features/requirements/requirements.service.ts`: `get`, `version` and `activate` call `ensureScope(scope)`
    first.
  - Tests first, in `src/features/requirements/__tests__/requirements.lists.feature` and `.steps.ts`: reading the list,
    reading version 1 and activating version 1 answer `Unknown engine "nope"`, and for the book "nope" of "crwp"
    `Unknown book "nope" for engine "crwp"`; a known engine with no list keeps "No requirements for", and a version it
    doesn't have keeps "No version 7 for". Seen failing before the change.
  - `requirements.mcp.feature`'s `{"engineSlug":"nope"}` example keeps passing (`NOT_FOUND`, next step).

**Checkpoint**: Bernhard opens the quickstart's addresses (piece 2 of 4).

## Phase 4: User Story 3 - Every requirements route is tried through HTTP (P1)

**Goal**: the 18 operations called through HTTP, on the in-memory stores and on Postgres.

**Independent Test**: `requirements.api.feature` in `npm test` and `npm run test:db`.

- [X] T003 [US3] Add the requirements API scenarios (FR-006). Commit type `test`.
  - New `src/features/requirements/__tests__/requirements.api.feature` and `requirements.api.steps.ts`
    (`bindApiFeature(__dirname, 'requirements.api.feature')`). Outlines take the engine base (`/api/requirements/crwp`)
    and the book base (`/api/requirements/crwp/cores/the-cat`) as examples, with:
    1. who may call each route: any role reads (list, versions, version, log, check); an editor and a contributor get
       403 on save, activate, dry run and import; nobody signed in gets 401;
    2. the first save is version 1 and active, and the list reads it;
    3. a later save waits; activating it makes the list and the check use it; activating it again adds nothing to the
       log;
    4. the versions newest first with their rule counts; one version by its number;
    5. a save started from an older version: 409 `REQUIREMENTS_REVISION_CONFLICT`, `latestRevision`;
    6. a list with a repeated key, and an engine list with no rule: 400, nothing stored;
    7. a dry run answers a check and stores nothing;
    8. an import creates version 1 (201, `created: true`, source `import`, active); the same rules again: 200,
       `created: false`, no new version;
    9. each of the 18 operations with an unknown engine, and with a known engine and an unknown book (valid bodies):
       404 with the contract's message;
    10. a known engine without a list, or without version 7: "No requirements for", "No version 7 for";
    11. a revision of 0 or "x": 400.
  - `test/support/api-steps.ts`: only the steps that are missing, if any.
  - Red: break the code on purpose (for example, drop the admin check on activate; skip the scope check again; store
    the dry run), see the matching scenarios fail, undo.

## Phase 5: User Story 4 - The app-state tool says what a removed app does (P2)

**Goal**: the tool's texts and its catalogue entry match DEVSPEC 21.2.

**Independent Test**: the description step in `language-apps.write.mcp.feature`.

- [X] T004 [P] [US4] Say what "removed" does in `language_apps_set_state` (FR-007). Commit type `fix`.
  - `src/features/language-apps/mcp/language-apps.tools.ts` (the description), `mcp/language-apps.tool-schemas.ts`
    (the `state` field's text) and `docs/mcp-tools.md` (the tool's entry): a removed app stays in the list, isn't
    published, keeps its title and order, is left out of a reorder, and comes back with "on".
  - Test first, in `src/features/language-apps/__tests__/language-apps.write.mcp.feature`: the listed tool's
    description should include "stays in the list". Seen failing before the change.

## Phase 6: User Story 5 - The asset set's rule reads the same everywhere (P3)

**Goal**: the developer note says the rule the code applies.

**Independent Test**: the language-assets scenarios pass unchanged.

- [X] T005 [P] [US5] Say the asset set's rule as the CMS applies it, in `docs/language-asset-sets.md` (FR-008 to
  FR-010). Commit type `docs`.
  - "How the CMS fills it": a requirements rule counts for the apps Publish ships (on, with their packs and icon
    ready); every letter and word a live content document of the language points at counts, whichever app it belongs
    to; a sound adds its letter; syllables, phonemes and sentences come only from rules, since content can't point at
    them.
  - No code; no test reads this file.

## Phase 7: Living documents

- [X] T006 Update `docs/specs/PRD.md`: R-28's wording (the items its published apps' rules match and its live content
  documents point at); v0.3, date, change log.
- [X] T007 Update `docs/specs/DEVSPEC.md`: 20.1 (the read, version and activate rows name an unknown engine or book),
  20.2 (every route checks the game and book first), 22 (content points at letters, words and sounds; a sound adds its
  letter; syllables, phonemes and sentences come only from rules); v0.3, date, change log.
- [X] T008 Update `docs/specs/TESTSPEC.md`: 19 (the two new features, their counts and what they run in), 39 (R-26's
  row), 41 (the two requirements gaps removed), 1 (the summary counts), 42 (the pass count of the last full gates);
  v0.4, date, change log.

## Phase 8: Review

- An independent QA agent (started on Bernhard's yes, 2026-12-11) checked every acceptance scenario against the branch
  at `9c513d8`. It read T008's gate log instead of running the gates again (Bernhard's choice) and broke the code 22
  ways in its own copy; the tests caught each one. No blocker. Its findings, and what became of them (Bernhard,
  2026-12-11: "Texts and test rows"):
  - Two more texts say the asset set is what the "published apps use": the summary of
    `GET /api/languages/{code}/assets` in `docs/openapi.yaml` and the opening comment of
    `src/features/language-assets/index.ts`. So the spec's and research's "only two sentences and R-28" undercounts.
    → T009.
  - `docs/language-asset-sets.md` narrows the apps Publish ships to "on, with its packs and icon ready"; the code takes
    the visible apps (on, no problem), which also need the engine's record and pack and valid engine settings. → T009.
  - `requirements.api.feature` doesn't try every case of User Story 3 under both bases: 401 on 3 of the 18
    operations, 403 for some role and base pairs, an editor reading the list or one version, a bad revision on the
    book base. → T010.
  - TESTSPEC 19 tags `requirements.repository.feature` with R-44, which no other repository contract carries and
    R-44's row doesn't list. → T010.
  - Left as they are: no scenario for `ftm`'s built-in draft without an `ftm` engine record (it follows from the
    general check, and DEVSPEC 20.2 says it); the activity library's `requirementsOf` now reads the scope first
    (answers unchanged); the web app's in-memory mock skips the scope check on four calls (web repo, not this issue).
- [X] T009 [US5] Align the asset set's texts with the code: the route's summary in `docs/openapi.yaml`, the opening
  comment of `src/features/language-assets/index.ts`, the apps Publish ships in `docs/language-asset-sets.md`, and
  the count of those texts in `spec.md` (Clarifications) and `research.md`. No behaviour changes. Commit type `docs`.
- [X] T010 [US3] Try every case of User Story 3 under both bases in `requirements.api.feature`: every role reads the
  list, the versions, one version, the log and a check; an editor and a contributor get 403 on each admin operation;
  nobody signed in gets 401 on all 18 operations; a bad revision is 400 on the book base too. 30 example rows, no new
  scenario. TESTSPEC: R-44 off `requirements.repository.feature`'s row (19); section 42 says what T009 and T010 add.
  Commit type `test`.

## Dependencies & Execution Order

- T001 → T002 → T003: the API scenarios (T003) expect T002's 404s and run on the Postgres store T001 checks.
- T004 and T005 depend on nothing else.
- T006 → T007 → T008, after T001 to T005: T008 counts the final scenarios.
- T009 → T010, after the QA review: T010's TESTSPEC lines follow T008's.
- Bernhard's pieces: T001 and T002 (piece 2); T003 to T005 (piece 3); T006 to T008, the QA review and its tasks
  (piece 4).

## Analysis (2026-12-10, before the code)

| Requirement | Task | Scenarios |
|---|---|---|
| FR-001, FR-002 (scope check, other 404s) | T002, T003 | `requirements.lists.feature`; `requirements.api.feature` (9, 10) |
| FR-003 (`requirements_get`) | T002 | `requirements.mcp.feature` (unchanged, still passes) |
| FR-004 (activation kept) | none (kept) | `requirements.lists.feature` (existing); `requirements.api.feature` (2, 3, 8) |
| FR-005 (repository contract) | T001 | `requirements.repository.feature` |
| FR-006 (API feature) | T003 | `requirements.api.feature` |
| FR-007 (tool text) | T004 | `language-apps.write.mcp.feature`; the MCP contract test reads `docs/mcp-tools.md` |
| FR-008, FR-010 (set kept, files unchanged) | none (kept) | `language-assets.service.feature`, `.api.feature` (existing, unchanged) |
| FR-009 (the rule written down) | T005, T006, T007 | none (documents) |

Findings:

- No requirement without a task or a kept-by-decision note; no task without a requirement.
- LOW: the service-level scenarios are named `requirements.lists`, `.check` and `.package`, not
  `requirements.service.feature` (Principle III's name). Left as they are (spec, Out of scope).
- FR-004 and FR-008 keep two rules by Bernhard's decision (2026-12-10); no task changes code for them.
- No CRITICAL or HIGH finding.
