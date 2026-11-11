# Tasks: Languages MCP tools

**Jira**: [CLT-156](https://curiouslearning.atlassian.net/browse/CLT-156)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/](contracts/), [quickstart.md](quickstart.md)

One commit per task (constitution VIII), subject `<type>(<scope>): <TaskID> <summary>` (`feat(mcp)` for T001,
`feat(state-machine)` for T002, `feat(languages-mcp)` for T003-T006), body
`Spec: specs/022-languages-mcp-tools/tasks.md#<TaskID>` and the trailer `Refs: CLT-156`. `npm run typecheck`,
`npm run lint`, `npm run test:coverage` (>= 80 %), `npm run build` and `npm run test:db` pass before each commit
(Docker, see CLAUDE.md). Scenarios are written first and seen to fail (Red) inside each task. MCP scenarios live in
`*.mcp.feature` with steps in `*.mcp.api.steps.ts` (mocks in `npm test`, Postgres in `npm run test:db`), tagged
`@tool:<name>`. A task that registers a tool adds, in the same commit, its `docs/mcp-tools.md` entry, its tagged
scenarios and (for a write tool) its `WRITE_SAMPLES` entry, or the contract and authorization scenarios fail.

## Phase 1: Shared infrastructure

- [X] T001 [US5] Named subjects in the MCP write log (FR-010).
  - **Red first**: `src/features/mcp/__tests__/mcp.errors.service.feature`: a write tool that records
    `ctx.touched(["de"], "languageCode")` logs one line with `assetIds: []` and `languageCode: "de"`; one that records
    asset ids and two `languageCode` values logs `assetIds` and `languageCode: ["a", "b"]`; a tool that records
    `"snapshotId"` once still logs `snapshotId` as a string; a field named `tokenId` or `email` makes the call
    INTERNAL with the cause logged, and the write line has no such field; the input, email and token never appear.
  - **Add**: `TouchedField` in `mcp.registry.ts` (exported from the index), `Touched` = asset ids + named subjects,
    `logWrite` spreading the subjects; `test/support/mcp-steps.ts`: the authorization log check accepts any named
    subject, and a step `the app should have logged N "mcp tool write" lines? with the field "f" equal to "v"`;
    `docs/mcp-tools.md` Conventions and "Add a tool module" step 6 describe subjects.

- [ ] T002 [US6] `changeStatusTool` builder (FR-009).
  - **Red first**: `src/shared/state-machine/__tests__/state-machine.tools.feature` with a dummy review machine
    (`pending → approved | rejected`, `approved → published | pending`, `rejected → pending`, `published` final; labels
    and a confirm text) and id input `{ reviewId: uuid }`, registered on a real `createMcpRegistry`: the tool is
    `reviews_change_status`; its JSON input has `reviewId` and a `status` enum equal to the machine's states and no
    `code`; its description lists every move with its label and the confirm text, the unpickable state, and the blocked
    targets with the reason; an allowed move calls the fake service with the parsed id and target and returns its
    result; a blocked target (`published`) is FORBIDDEN with the reason and the service is not called; a refused move
    (`InvalidTransitionError`) is CONFLICT whose message names each allowed move with its label and whose details are
    `{ from, to, allowed }`; a refusal from a final state says it is final; another error passes through unchanged;
    the subject is recorded in the write line (`reviewId`) even when the move is refused; annotations are not
    read-only, not destructive, not idempotent, and `requires` is `edit`.
  - **Add**: `src/shared/state-machine/state-machine.tools.ts`, index exports; `docs/mcp-tools.md` "Add a tool module"
    gains a step on status-change tools.

## Phase 2: Languages tools

- [ ] T003 [US1] `languages_list` status filter and description; `languages_get` (FR-001..FR-003).
  - **Red first**: `languages.mcp.feature`: `{}` matches `GET /api/languages`; `{ "status": ["draft","active"] }`
    matches `GET /api/languages?status=draft,active`; `status: []` and `status: ["gone"]` are VALIDATION; the listed
    description includes `status: ["draft", "active"]`; the listed output schema describes `status` as draft, active,
    retired (and no longer says "in development"); `languages_get { code: "es" }` equals `GET /api/languages/es`;
    `{ code: "ES " }` is normalised; an unknown code is NOT_FOUND; an upload token lists and calls both.
  - **Add**: `src/features/languages/mcp/languages.tool-schemas.ts` (language output schema with machine enums, list and
    get inputs), the tools; catalogue entries (`languages_list` updated, `languages_get` new).

- [ ] T004 [US2] `languages_create` (with `seedFromTemplate`) and `languages_update` (FR-004, FR-005, FR-011).
  - **Red first**: `languages.write.mcp.feature`: create `de` without seeding → draft, Latin, ltr, `seeded: null`,
    equals `GET /api/languages/de`; after an admin adds two English words and one sentence, create with
    `seedFromTemplate: true` → `seeded {words: 2, sentences: 1}` and `language.counts.words` 2; `status` in the input
    → VALIDATION and `GET /api/languages/de` is 404; duplicate code → CONFLICT; description warns the code cannot be
    changed; update names/script/direction → updated language; update with `status` → VALIDATION; unknown code →
    NOT_FOUND; one write line per call with `languageCode`. Service-level `languages.tools.service.feature` (fakes): a
    seed port that throws a `ConflictError` after the create → CONFLICT naming `languages_seed_from_template` and
    "created as a draft"; a seed port that throws a plain `Error` → INTERNAL.
  - **Add**: the two tools, schemas, `WRITE_SAMPLES` entries, catalogue entries.

- [ ] T005 [US3] `languages_change_status` through the builder (FR-006).
  - **Red first**: `languages.status.mcp.feature`: a created draft walks draft → active → draft → retired → active →
    retired, each answer carrying the new `status` and `allowedTransitions`; retired → draft is CONFLICT whose message
    contains "active (Reactivate)" and details `{"from":"retired","to":"draft","allowed":["active"]}`; unknown status
    → VALIDATION; unknown code → NOT_FOUND; listed: not destructive, description includes the retire confirm text,
    "reversible" and "published output"; one write line per call with `languageCode`, the refused one with `ok: false`;
    an upload token does not list it and is FORBIDDEN calling it.
  - **Add**: the tool via `changeStatusTool`, `WRITE_SAMPLES` entry, catalogue entry.

- [ ] T006 [US4] `languages_seed_from_template` and `languages_delete` (FR-007, FR-008).
  - **Red first**: in `languages.write.mcp.feature`: seed a created draft twice after adding English words →
    counts, then zeros; seed `es` (active) → CONFLICT "not in setup"; seed an unknown code → NOT_FOUND; delete
    `haitian-creole` → `{deleted: true, code}` then `languages_get` NOT_FOUND; delete `en` → CONFLICT containing
    "retire it instead"; delete an unknown code → NOT_FOUND; listed annotations: seed idempotent, delete destructive;
    one write line each with `languageCode`.
  - **Add**: the two tools, `WRITE_SAMPLES` entries, catalogue entries; drop "the rest of the languages module
    (CLT-156)" from the pending-tickets line in `docs/mcp-tools.md`.

## Dependencies

T001 → T002 (the builder records subjects) → T005. T003 → T004 → T006 (shared schemas file and feature file). T005
after T004 (its scenarios create a draft with `languages_create`).
