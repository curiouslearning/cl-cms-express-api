---

description: "Tasks for spec 037, gameplay data MCP tools (API)"
---

# Tasks: Gameplay data MCP tools (API)

**Jira**: [CLT-158](https://curiouslearning.atlassian.net/browse/CLT-158)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/gameplay-data-mcp-tools-contract.md](contracts/gameplay-data-mcp-tools-contract.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `clt-158` from `main` (`91feac1`).

**How this feature was built**: CLT-158 was built first, in four pieces with the product owner (an assessment and
plan; the pointer helper, the module and the four reads with the size limit; the five edits; the 1 MB round trip, the
guards and the docs), each tried on a local API; this spec was written from that code. The implementation is therefore
recorded as delivered (T002), not redone task by task. The open tasks are the passes the workflow asks for before merge.

**Tests**: MANDATORY (constitution Principle III). T002 lists the scenarios the delivered code has.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependencies)
- **[Story]**: the user story (US1 to US5)

## Commits (constitution Principle VIII)

- One task = one commit: the task's code, its tests, and its `[X]` in this file. typecheck, lint and test (incl.
  coverage) pass at every commit.
- Subject: `<type>(gameplay-data-mcp): <TaskID> <imperative summary> (CLT-158)`; body line:
  `Spec: specs/037-gameplay-data-mcp-tools/tasks.md#<TaskID>`; trailer `Refs: CLT-158`.
- T002, the delivered implementation, is one commit (plan.md, Complexity Tracking).

---

## Phase 1: Spec

- [X] T001 Spec artifacts: `specs/037-gameplay-data-mcp-tools/` (spec, plan, research, data model, quickstart, contract,
  tasks, checklist), one `docs(gameplay-data-mcp)` commit.

---

## Phase 2: The delivered implementation (US1 to US5)

- [X] T002 Gameplay data MCP tools, as built for CLT-158 (FR-001 to FR-022; US1 to US5), one commit.
  - **Pointer helper** `src/shared/json-pointer.ts` (`parsePointer`, `getAt`, `replaceAt`, `childPointer`,
    `isJsonPointer`; PIN P7).
  - **The module** `src/features/apps/mcp/`: `apps.tools.ts` (`appsTools`, 9 tools, `refused` with the next steps and
    the 422 mapping, PIN P11), `apps.tool-schemas.ts` (inputs from `apps.validation.ts`, `data` as a record; REST's
    outputs; the slice shape), `apps.slice.ts` (`sliceOf`, the limit and the outline, PIN P2; `replacedIn`, PIN P5);
    `src/features/apps/index.ts` (`AppsModule.service` and `versions`, PIN P9; the export).
  - **The setting** `MCP_MAX_RESULT_BYTES`: `mcp.config.ts` (`maxResultBytes`, `DEFAULT_MAX_RESULT_BYTES`, exported
    from the core's `index.ts`), `src/config/env.ts`, `app-options.ts`, `env.README.md`, `.env.example`.
  - **Wiring and docs**: `src/app.ts` (`mcp.register(appsTools(...))`, the `mcp` option's comment);
    `docs/mcp-tools.md` (the "Gameplay data" section with 9 entries, the write-log subjects, `NOT_FOUND`, the
    per-feature ticket line); `docs/claude-connector.md` (the tool families). `docs/openapi.yaml` unchanged.
  - **Scenarios**: new `json-pointer.service.feature` (12 scenarios and outlines), `apps.mcp.feature` (19),
    `apps.write.mcp.feature` (22), `apps.large.mcp.feature` (1, over HTTP), `apps.slice.service.feature` (10),
    `apps.tools.guard.service.feature` (1), each with its steps file; added to `mcp.contract.feature` (no app or schema
    management), `app-options.feature` (1) and `env.feature` (1 outline, 3 examples in the bad-setting outline);
    `test/support/mcp-steps.ts` (11 steps: REST-document slices, sizes and outlines, remembered documents, REST lists,
    statuses and errors, the public document); `mcp-write-samples.ts` (5 samples).
  - **Gates** (2026-12-01, on the finished tree; `api-checks.sh`): typecheck, lint, test:coverage 3,894/3,894 (216
    suites; statements 95.40%, branches 87.69%, functions 92.41%, lines 96.88%; `src/features/apps/mcp` 99.4% of
    statements, `json-pointer.ts` 100%), build, test:db 2,052/2,052 (116 suites; the
    repositories at 97.18% of statements, 89.04% of branches). All pass; about 45 minutes in all.

---

## Phase 3: Before merge

- [X] T003 QA verification: an independent QA agent checks every acceptance scenario of spec.md against the code and
  the scenarios, and re-runs `npm run lint`, `npm run typecheck`, `npm run test:coverage`, `npm run test:db` and
  `npm run build`. Findings become new tasks (T005 onwards), one commit each.
  - **Done** 2026-12-01 (report `qa-api.md`, kept with the ticket's notes): PASS WITH ISSUES, no blocker or major;
    4 minor findings and 6 nits, all fixed as T005 to T009. QA ran the tool, pointer, slice, guard, config and MCP
    core scenarios on the mocks (636 tests) and the tool and authorization scenarios on Postgres (122), all passing,
    and took the full gates as given for the T002 tree (2026-12-01): typecheck, lint, test:coverage 3,894/3,894,
    build, test:db 2,052/2,052.
- [X] T004 [P] Security review (the `curiouslearning/claude` template's workflow, step 9): `/security-review` on the
  branch diff. HIGH findings become new tasks; MEDIUM ones are fixed or recorded with a reason in the pull request.
  - **Done** 2026-12-01, by hand (report `security-review.md`, kept with the ticket's notes): `/security-review` can't
    run on the WSL checkout, so the method was applied by hand: each tool's data flow to its sinks, each tool against
    its REST route for the same token, then every category of the security guidance. Two leads were run: the
    `__proto__` key through the tools' `data` schema (dropped safely, nothing polluted) and a 5.8 MB document (REST
    413, MCP stored and served it, then deleted). One MEDIUM, one LOW, no HIGH. Finding 2 (LOW, the size; QA's
    finding 1) is fixed as T005. Finding 1 (MEDIUM: text another person typed can steer an AI client on an editor's
    token into a write that games get at once, PIN P1) is recorded for the pull request with its reason: the fix is a
    release step for gameplay data, CLT-226's, Miguel's call; its wording part (keep the client asking, read the
    `path` and `value`) is in T009.

The code review the template asks for (step 8) is part of T003 for this ticket: each piece was reviewed against the
ticket's scope and tried on a local API while it was built, and QA (T003) then reads the whole diff.

---

## Phase 4: Findings from T003 and T004

The QA pass (T003) and the security review (T004), both 2026-12-01, found these; one commit each. Each passes
typecheck, lint and its own scenarios on its own tree. Gates on the final tree (after T004, 2026-12-01): typecheck,
lint, test:coverage 3,907/3,907 (statements 95.41%, branches 87.73%, functions 92.41%, lines 96.89%), build, test:db
2,064/2,064: all pass.

- [X] T005 A document a write saves is at most REST's 5 MB (QA finding 1, security finding 2): `/api/mcp` takes 8 MB
  bodies, so `app_contents_create` stored a 5.8 MB document REST refuses with 413, and its public URL served it; a
  path change could grow a document past the limit. `appsTools` takes `maxDocumentBytes` (`APPS_DOCUMENT_MAX_BYTES`,
  `app.ts`, next to `APPS_JSON_LIMIT`), and the create and the update refuse a bigger document with `VALIDATION`
  before the service runs. FR-023; contract section 5; the docs. 2 scenarios over HTTP in `apps.large.mcp.feature`
  (a 6 MB create, refused as REST refuses it; a 4 MB document grown past 5 MB by a path change, refused, no version).
- [X] T006 Every description says a schema app is not a Manifest v2 language app (QA finding 2, PIN P8, FR-020): only
  `apps_list` and `apps_get_schema` did, and the scenario checked unrelated text for two of its four rows. The seven
  other descriptions end with `NOT_A_LANGUAGE_APP` too, and the P8 outline in `apps.mcp.feature` checks all nine
  tools for it; its two old rows (the public URL, the read limit) are an outline of their own.
- [X] T007 Scenarios with a second schema revision (QA findings 3 and 8): the seed has one revision, so the missing-version
  next step and an update for a named revision never ran. A new step saves FTM's schema with a new title as revision 2
  (not active), as an admin through REST. Three scenarios in `apps.write.mcp.feature`: a document prepared for revision
  2 and saved for it (whole, then by path) gets versions for revision 2 while the public URL still serves revision 1;
  re-resolving for revision 2 without a version is `CONFLICT` naming `app_contents_prepare_version`; a path change for
  revision 2 without a version is `NOT_FOUND`, and its next step now names `app_contents_prepare_version` too
  (`apps.tools.ts`, the path branch). The remembered-document step can set one value first. Contract section 5.
- [X] T008 The hint for an outline cut at 1,000 children (QA finding 4): it said any other child "can be read by its
  pointer", which is true of an array's items but not of an object's unlisted keys. It now gives an array's index
  range, and says an object's other keys can't be listed through MCP (`apps.slice.ts`); contract section 8, item 9.
  `apps.slice.service.feature`: the array hint, and a scenario with an object of 1,500 keys.
- [X] T009 Wording (QA findings 5, 6, 7, 9 and 10; the security review's finding 1). A save refusal lists the first 50
  problems, not every one (the create and update descriptions, `data`'s, the contract). `basedOnVersionId` must be a
  version of the document and isn't checked to be the newest (its description, the docs, the contract, the spec). A
  path change without `schemaRevision` is saved for the active revision even when `get` shows an older one (the update
  description, FR-010, the contract's section 8). `MCP_MAX_RESULT_BYTES` limits `app_contents_prepare_version` too
  (`env.ts`, `mcp.config.ts`, `env.README.md`, `.env.example`, `AppsToolsDeps`). `docs/mcp-tools.md`'s "Text people
  typed" covers gameplay data, and the gameplay data section says to keep the client asking before each write and to
  read its `path` and `value`, since a write reaches games at once (security finding 1, which stays MEDIUM for
  CLT-226: FR-016).

---

## Dependencies & Execution Order

- T001 → T002 → T003 and T004 (independent) → findings as new tasks (T005 onwards).
- If `main` takes spec number 037 before this merges, this folder moves to the next free number (as CLT-129 did).
  CLT-220's open branch carries a spec numbered `036-revision-history`, which clashes with `main`'s 036 and may land
  as 037.
- If `main` registers another tool before this merges, the contract test, the authorization scenarios and the counts in
  spec.md SC-001 follow it; the write samples need the other tool's sample too.
