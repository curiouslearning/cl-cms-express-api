---

description: "Tasks for spec 039, language app list MCP tools (API)"
---

# Tasks: Language app list MCP tools (API)

**Jira**: [CLT-236](https://curiouslearning.atlassian.net/browse/CLT-236)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-apps-mcp-contract.md](contracts/language-apps-mcp-contract.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `claude/clt-236-app-list-mcp-a7be70` from `origin/main` (`7e04829`).

**Tests**: MANDATORY (constitution Principle III). Each task writes its scenarios first and sees them fail (red).

## Format: `[ID] [P?] [Story] Description`

## Commits (constitution Principle VIII)

- One task = one commit: its code, its tests and its `[X]` here.
- Subject: `<type>(language-apps-mcp): <TaskID> <summary> (CLT-236)`; body `Spec: specs/039-language-apps-mcp/tasks.md#<TaskID>`
  and `Gates (fast mode): typecheck, lint on changed files, targeted tests <list>; full suite and test:db in CI`.
- Fast mode (temporary, agreed for this card): before each commit `npm run typecheck`, `npx eslint <changed files>`,
  `npx jest <paths>` (the language-apps and MCP tests and any shared test touched), on the host with
  `DATA_SOURCE=mock`. CI runs the full suite, coverage and `test:db`.

---

## Phase 1: Spec

- [X] T001 Spec artifacts in `specs/039-language-apps-mcp/`, one `docs(language-apps-mcp)` commit.

## Phase 2: Foundation

- [X] T002 The write log accepts an `<x>Key` subject (FR-011, research R4): a scenario in
  `src/features/mcp/__tests__/mcp.registry.service.feature` (a handler records `appKey`; the line carries it; `email`
  still throws), then widen `TOUCHED_FIELD`/`TouchedField` in `src/features/mcp/mcp.registry.ts`; the subject check in
  `test/support/mcp-steps.ts` accepts `Key`; `docs/mcp-tools.md` (Conventions, "Add a tool module" step 6) names it.

## Phase 3: User Story 1 - read the list (P1)

- [X] T003 [US1] `language_apps_list`: `language-apps.mcp.feature` (+ steps) first: equals REST for `EN`, every tool
  of an upload token, read-only, `NOT_FOUND`/`VALIDATION`, the description says it is not a schema app and nothing is
  published. Then `src/features/language-apps/mcp/language-apps.tool-schemas.ts` (input, the list output schema),
  `language-apps.tools.ts` (`languageAppsTools`), the export from `index.ts`, `src/app.ts` (`languageAppsDeps` shared
  with the routes; `mcp.register`), and the catalogue section "Language apps" with the entry.

## Phase 4: User Stories 2 and 5 - state and title, permissions, write log (P1)

- [X] T004 [US2] [US5] `language_apps_set_state` and `language_apps_set_title`: scenarios in
  `language-apps.write.mcp.feature` (+ steps): the change equals REST's list, the stored row and its `updatedBy`,
  trimming and clearing, REST's issue messages for a bad state and a long title, `NOT_FOUND` for a language and an app,
  `FORBIDDEN` and hidden for an upload token and a contributor, one write line with `languageCode` and `appKey` (ok
  true and false). Then the two tools, two write samples and two catalogue entries. `test/support/mcp-steps.ts` gains
  `PUT`/`DELETE` in the admin REST steps.

## Phase 5: User Story 3 - order (P2)

- [X] T005 [US3] `language_apps_set_order`: scenarios (the new order, refusals with REST's message and details and
  nothing changed, the log line with every key), the tool, its sample and entry.

## Phase 6: User Story 4 - reset, and the guard (P2)

- [X] T006 [US4] `language_apps_reset`: scenarios (row gone, default title back, destructive annotation, unknown app
  `NOT_FOUND`, the log line), the tool, its sample and entry; `mcp.contract.feature` pins the module's write tools to
  the four (FR-010).

## Phase 7: Review

- [X] T007 Independent review (code-reviewer agent, incl. a security look at edit vs upload scopes); its real findings
  become tasks T008+, each its own commit; the verdict recorded here.
  - **Verdict (2026-12-02)**: PASS WITH FINDINGS: no high or medium. Scopes hold: `mayCall` needs an `edit` token and
    an editor role for every write, `compile()` refuses a write marked read-only, `callTool` re-checks on each call, and
    an `upload` token or a contributor's `edit` token gets `FORBIDDEN` on all four writes. The row is stamped with the
    token owner's email (strict inputs carry no identity). Inputs are REST's schemas; the output schema matches
    `LanguageApp` (open `problems`, nullable `icon`/`engine`/`userType`). Titles carry `TYPED_TEXT`; nothing reaches
    Publish, rollback or pack versions. Findings: 3 low, 2 nits, fixed in T008 to T011 except the order's key list
    (not taken, below).

## Phase 8: Review findings (code-reviewer, 2026-12-02: PASS WITH FINDINGS, 0 high, 0 medium, 3 low, 2 nits)

- [X] T008 (low) `<x>Key` admitted `ownerKey`, the owner's email: `ownerKey` is reserved in
  `src/features/mcp/mcp.registry.ts`, with an example row in `mcp.errors.service.feature`.
- [X] T009 (low) An app key whose book slug is 32+ characters was masked in the write log as token-shaped: the log keeps
  slug-shaped runs in `appKey` (one or a list), as it does in request paths (`src/shared/http/logging.ts`, scenarios
  in `logging.service.feature`).
- [X] T010 (nit) Tests: a contributor's `edit` token is refused all four writes (SC-003, literal); the new
  `an admin sends PUT` step is used (a title saved through REST is reset by the tool).
- [X] T011 (nit) FR-011 and the contract say the write line names the language and app once the input is valid (an
  input refused by the schema reaches no handler, and inputs are never logged).
- [X] T012 (CI, test-db) The MCP scenarios relied on the mock's override rows, which `db:seed` does not load: on
  Postgres 13 of them failed (no saved FTM title, no orders). Both features now store them in a Background (`the
  language app overrides of the mock data are stored`, added to `test/support/mcp-steps.ts`), as
  `language-apps.api.feature` does. Checked without Postgres by starting the mock with no override rows: the same 13
  failed, and all passed with the Background.
- Not taken: `language_apps_set_order` logs every key given, up to 500 (low). FR-011 asks for them; the keys passed
  REST's key pattern, and the write rate limit bounds the volume.

## Dependencies

T001 → T002 → T003 → T004 → T005 → T006 → T007. T004 to T006 touch the same files (tools, feature, samples, catalogue),
so they run one after another.

## Analysis (speckit-analyze, 2026-12-02)

| Requirement | Tasks |
|---|---|
| FR-001, FR-002, FR-013 | T003 |
| FR-003, FR-004, FR-014 | T004 |
| FR-005 | T005 |
| FR-006, FR-010 | T006 |
| FR-007, FR-008 | T003 (language), T004 (app, state, title), T005 (order) |
| FR-009 | T003 (list for every token), T004 (writes hidden and refused) |
| FR-011 | T002 (the subject), T004 to T006 (each write) |
| FR-012 | T003 to T006 (an entry and a tagged scenario each) |

No requirement without a task, no task without a requirement, no conflict with the constitution (plan.md). One
terminology check: the spec says "language app" throughout and "schema app" only for `apps_list`, as CLT-158 does.
