---

description: "Tasks for spec 033, language asset sets (API)"
---

# Tasks: Language asset sets (API)

**Jira**: [CLT-130](https://curiouslearning.atlassian.net/browse/CLT-130)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-asset-sets-contract.md](contracts/language-asset-sets-contract.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `clt-130` from `main` (`5764f6a`).

**How this feature was built**: CLT-130 was built first, in pieces with the product owner, then reviewed by an
independent reviewer (16 findings; the bug, the gap and the improvements fixed); this spec was written from that code.
The implementation is therefore recorded as delivered (T002), not redone task by task. The open tasks are the passes
the workflow asks for before merge.

**Tests**: MANDATORY (constitution Principle III). T002 lists the scenarios the delivered code has.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependencies)
- **[Story]**: the user story (US1 to US4)

## Commits (constitution Principle VIII)

- One task = one commit: the task's code, its tests, and its `[X]` in this file. typecheck, lint and test (incl.
  coverage) pass at every commit.
- Subject: `<type>(language-assets): <TaskID> <imperative summary> (CLT-130)`; body line:
  `Spec: specs/033-language-asset-sets/tasks.md#<TaskID>`; trailer `Refs: CLT-130`.
- T002, the delivered implementation, is one commit (plan.md, Complexity Tracking).

---

## Phase 1: Spec

- [X] T001 Spec artifacts: `specs/033-language-asset-sets/` (spec, plan, research, data model, quickstart, contract,
  tasks, checklist), one `docs(language-assets)` commit.

---

## Phase 2: The delivered implementation (US1 to US4)

- [X] T002 Language asset sets, as built for CLT-130 (FR-001 to FR-030; US1 to US4), one commit.
  - **New feature** `src/features/language-assets/`: `language-assets.types.ts`, `language-assets.resolve.ts`,
    `language-assets.service.ts`, `language-assets.routes.ts`, `index.ts` (`languageAssetsModule`).
  - **CLT-129's check**: `requirements.types.ts` (`MatchedItem`, `AssetCheck`, `CheckReader`, `LibraryItemsQuery`),
    `requirements.service.ts` (`checkAssets`, the plain check and dry run without `matched`), `index.ts`.
  - **Sizes**: `drizzle/0028_library_file_sizes.sql`, its down file and the drizzle meta; `phonics.schema.ts`,
    `library.schema.ts`; `phonics.repository.ts` (patches); `phonics.media.ts`, `library.media.ts`,
    `phonics.seed-ftm.ts` (stored and cleared with each file); `phonics.library-source.ts`, `library.source.ts`,
    `library.sources.ts` (`files`); `library.read.service.ts` (`files`, `open`, `listFrom`); `library/index.ts`;
    `src/shared/data/file-bytes.ts`; the new field in every record literal that builds those rows.
  - **The v2 file and Publish**: `v2-format.types.ts` (`LANGUAGE_ASSET_TYPES`, `V2LanguageAsset`, `assets?`, PIN P1
    and P6), `schema/language.schema.json` (`assets`, `$defs/asset`), `v2-format.validate.ts` (order and duplicates),
    `examples/languages/spanish.json`, `index.ts`; `v2-publish.types.ts`, `v2-publish.generate.ts` (writes and sorts);
    `revisions.snapshot.ts` (works out each published language's set, logs and leaves it out on error, logs
    `check-failed` apps), `revisions.service.ts` (PIN P1 comment).
  - **Wiring and docs**: `src/app.ts` (one shared app-list builder, the ports, the second `/api/languages` mount, the
    snapshot loader's `assets`); `docs/openapi.yaml` (`getLanguageAssets`, `LanguageAssets`);
    `docs/language-asset-sets.md` (AC6).
  - **Scenarios**: new `language-assets.service.feature` (15) and `language-assets.api.feature` (5),
    `file-bytes.service.feature` (6 examples); added to `requirements.lists.feature` (3), `library.service.feature`
    (2), `revisions.snapshot.feature` (3), `revisions.api.feature` (1: publish with sizes, and a missing recording
    never blocks), `v2-publish.generate.feature` (4), `v2-format.writer.feature` (2), `v2-format.drift.feature` (1
    scenario, 1 row), `v2-format.schema.feature` (rows), `phonics.api.feature` (1), the syllable and sentence audio
    features (sizes), `phonics.seed-ftm` steps (sizes), `v2-publish.determinism` (the example's set), and the new
    migration head plus its guard in `rollback.db.feature` (1) and `scripts.db.feature`.
  - **Gates at the commit** (2026-11-23): see the commit message.

---

## Phase 3: Before merge

- [X] T003 QA verification: an independent QA agent checks every acceptance scenario of spec.md against the code and
  the scenarios, and re-runs `npm run lint`, `npm run typecheck`, `npm run test:coverage`, `npm run test:db` and
  `npm run build`. Findings become new tasks (T006 onwards), one commit each.
  - **Done** 2026-11-23 (report: `Ticket MDs/To Do/CLT-130/qa-api.md`): PASS WITH ISSUES, no blocker or major. Its
    findings are T006 to T009. Gates after them, at `2f05393` (2026-11-24): typecheck, lint, test:coverage
    3452/3452, build, test:db 1761/1761, all pass.
- [X] T004 [P] Security review (the `curiouslearning/claude` template's workflow, step 9): `/security-review` on the
  branch diff. HIGH findings become new tasks; MEDIUM ones are fixed or recorded with a reason in the pull request.
  - **Done** 2026-11-23, by hand (report: `Ticket MDs/To Do/CLT-130/security-review.md`). `/security-review` must
    run inside the checkout, which the session couldn't reach, so a security-engineer reviewer applied its method to
    `5764f6a..b8a65b9` (the T002 tree), then every category of the security guidance. PASS: nothing HIGH, MEDIUM or
    LOW with a concrete exploit. T006 to T009 came after it: they tighten the route's check and change tests and
    docs only. Noted for the P2 pin review: keys of library words that live content points at (slugs of the word's
    text) reach the public language file.
- [ ] T005 [P] Optional: time a Publish with many published languages (the contract's Known limitation 4), and record
  the result in plan.md.

The code review the template asks for (step 8) was done before this spec: an independent reviewer at maximum effort
(2026-11-23), its 16 findings handled as recorded in the ticket's plan (`Ticket MDs/To Do/CLT-130.plan.md`).

---

## Phase 4: Findings from T003 and T004

The QA pass (T003, 2026-11-23) found these; one commit each. The security pass (T004) found nothing to fix.

- [X] T006 Parse the route's language code as the languages routes do (`languageCodeParamsSchema`, now exported by
  `src/features/languages/index.ts`): trimmed, lower-cased, letters, digits and hyphens. `EN` reads English, and a
  malformed code is 400 as the contract and `docs/openapi.yaml` say. Two scenarios in `language-assets.api.feature`.
- [X] T007 Remove `LibraryReadService.files(lang)`, which nothing calls (`open().files()` is what the set uses), and
  its mentions in spec.md (FR-016), plan.md and data-model.md.
- [X] T008 Close three test gaps: the "read once" scenario measures what `opened.list` reads after `open()`; an API
  scenario where a word that live content points at joins the set while an unreferenced word stays out (AC1, FR-004,
  PIN P2); the set of a language with no published app.
- [X] T009 The quickstart uses the repo's own steps, not a personal workspace script.

---

## Dependencies & Execution Order

- T001 → T002 → T003 and T004 (independent) → findings as new tasks. T005 any time after T002.
- If `main` gains another migration before this merges, `0028_library_file_sizes` is generated again with the next
  number in its own task, and the database scenarios name it (the migration runner skips a migration older than the
  newest applied one). If `main` takes spec number 033, this folder moves.
