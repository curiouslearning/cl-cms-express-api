# Tasks: v2 reading contract for the parent app team

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/parent-app-contract.md](contracts/parent-app-contract.md), [quickstart.md](quickstart.md)

**Tests**: MANDATORY (constitution Principle III). Each task carries the scenarios that cover it; scenarios are run
red before the files that make them pass.

**Fast mode (asked for by the user for issue #87)**: before each commit run `npm run typecheck`, `npm run lint` and the
tests of the files the commit touches; the body carries `Gates (fast mode): <what was run>`. At the end: full
`npm run typecheck`, `npm run lint`, `npm run test:coverage`. `npm run test:db` needs Postgres, not available here.

Commit subjects: `<type>(parent-app-contract): <TaskID> <summary>`, body
`Spec: specs/087-parent-app-contract/tasks.md#<TaskID>`.

## Phase 1: Spec artifacts

- [X] T000 Spec, clarifications, plan, research, data model, contract, quickstart, checklist and this file in
  `specs/087-parent-app-contract/` (`docs(parent-app-contract): …` commit).

## Phase 2: User Story 2 — real samples that stay real (P1) · FR-003, FR-004, FR-006, FR-009

**Independent test**: `npx jest developer-spec.samples` passes; editing a sample value makes it fail naming the file.

- [X] T001 [US2] Scenarios first in `src/features/developer-spec/__tests__/developer-spec.samples.feature` with steps in
  `src/features/developer-spec/__tests__/developer-spec.samples.steps.ts`: build the test app on the fixtures
  (`createTestContext`), run `backfillPacks` (from `@/features/content-items`) on the private and content stores,
  `POST /api/revisions` as an editor (201); then each committed file under
  `docs/game-developer-spec/parent-app-samples/` (`static/v2/index.json`, `static/v2/languages/en.json`, the
  `static/packs/<id>/manifest.json` of the engine, core and lang packs of `crwp:the-cat::en`, and the core pack's file
  `static/packs/<coreId>/files/content/the-cat/book.json`) equals the content store's object (parsed JSON for `.json`
  manifests and v2 files, bytes for the pack file), with a message naming the file; the samples pass the v2 validator
  for their kind; the sample pack file's size, MD5 and SHA-256 equal its manifest entry; the en file's pack ids and
  sizes equal the sample manifests' `itemId` and `totalBytes`. With `UPDATE_PARENT_APP_SAMPLES=1` the step writes the
  files (pretty-printed JSON, 2 spaces, final newline) instead of comparing. See red (no samples), generate them, see
  green; edit one value and see red naming the file; revert. No change in `src/features/v2-format`, `v2-publish` or
  `revisions`.

## Phase 3: User Story 1 — the contract page (P1) · FR-001, FR-002, FR-005, FR-008

**Independent test**: the index lists three documents; the new document is served and returned by the MCP tool; the
embedded samples equal the committed files.

- [X] T002 [US1] Scenarios first: in `src/features/developer-spec/__tests__/developer-spec.service.feature` the
  repository's documents are `game-developer-spec, asset-requirements, parent-app-contract` and `parent-app-contract`
  has version `1.0`; in `developer-spec.api.feature` the index lists the three ids and the Markdown outline serves
  `parent-app-contract`; in `developer-spec.mcp.feature` the tool returns `parent-app-contract`; in
  `developer-spec.samples.feature` every `<!-- sample: <path> -->` block of the page parses to the committed sample at
  that path, and the page embeds at least `static/v2/index.json`, `static/v2/languages/en.json` and one pack manifest.
  See red. Then write `docs/game-developer-spec/parent-app-contract.md` (front matter `id: parent-app-contract`,
  `version: 1.0`, `updated: 2026-12-11`; `**Version 1.0 · 2026-12-11**`; changelog `- **1.0 — 2026-12-11**`) covering
  every topic of FR-002 from research.md R5, plain short sentences, terms defined once, and a "What changes for the
  app" section mapping the app's current model to v2; add the catalogue entry in
  `src/features/developer-spec/developer-spec.documents.ts`; name the id in the tool's input description in
  `src/features/developer-spec/mcp/developer-spec.tools.ts` and in `docs/mcp-tools.md`. See green.

## Phase 4: User Story 3 — the main spec points to it (P2) · FR-007

- [X] T003 [US3] Scenarios first: the main document has version `2.1` (service and API features) and mentions
  `parent-app-contract` (new example row in the "contributor docs" outline or a new scenario in
  `developer-spec.service.feature`). See red. Then bump `docs/game-developer-spec/game-developer-spec.md` to 2.1 dated
  2026-12-11 (front matter, version line, changelog entry), name the companion document in its header and in section
  11.8, and move "when the app refreshes" facts the contract settles out of section 14 only where the code settles
  them. See green.

## Phase 5: Living documents

- [X] T004 Update `docs/specs/PRD.md`: R-40 covers the parent app reading contract and its tested samples; status,
  date, change-log line.
- [X] T005 Update `docs/specs/DEVSPEC.md`: section 30 lists the third document and the samples folder and their
  drift test; section 32's "Curious Reader app" row points to the contract; status, date, change-log line.
- [X] T006 Update `docs/specs/TESTSPEC.md`: the developer spec section counts the new scenarios (samples drift,
  embedded samples, three documents); status, date, change-log line.

UISPEC: unchanged (no screen).

## Phase 6: QA findings (independent review, 2026-12-11)

- [X] T007 Correct `docs/game-developer-spec/parent-app-contract.md` (still 1.0, not yet released): revision numbers
  only go up and can skip (failed attempts take a number); section 9.3 step 2 uses a language file whose revision is
  higher than the index's (a failed publish; its packs were checked) and waits only when it is lower; pack retention
  counts the 10 highest revision numbers, failed ones included; path rules (no dot-only segment, no case or Unicode
  clash, no file/folder clash, no empty file, code-unit order); which entry page and query to open is the app's
  choice (game developer spec 7.4). Gates: the samples scenarios (the page's sample blocks are unchanged).
- [ ] T008 Harden `src/features/developer-spec/__tests__/developer-spec.samples.*`: validate the engine and lang pack
  manifests too (US2 AC4); an update run (`UPDATE_PARENT_APP_SAMPLES=1`) rewrites the files and then fails, asking for
  a run without the variable, and is refused when `CI` is set; the test context is disposed in a `finally`; the
  file-set check ignores OS clutter (`.DS_Store`); a comment explains the shared, read-only publish result.

## Dependencies

T000 → T001 → T002 (the page embeds T001's samples) → T003 → T004 → T005 → T006. No parallel tasks: each touches the
developer-spec scenario files or depends on the previous one.

## Implementation strategy

MVP = T001 + T002 (the page with real, checked samples). T003 adds discoverability from the main spec.
