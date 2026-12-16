---

description: "Tasks for the contract listing every error code the API sends (Git Issue #110)"
---

# Tasks: The contract lists every error code the API sends (Git Issue #110)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[contracts/error-codes.md](contracts/error-codes.md), [quickstart.md](quickstart.md)

**Prerequisites**: plan.md, spec.md

**Tests**: MANDATORY (constitution Principle III). The task carries its Gherkin scenarios and step definitions; they
are run and seen to fail (red) before the contract changes, and committed with it.

**Gates**: fast mode (the user asked for it): each commit runs `npm run typecheck`, `npm run lint` and the tests for
the files it touches, and its body carries `Gates (fast mode): <what was run>`. A documents-only commit runs lint and
the tests that read documents (`env-docs`, `developer-spec.service`, `architecture`). The full gates (`typecheck`,
`lint`, `test:coverage`, `build`, `test:db`) run once at the end of the branch, before its pull request.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2)

## Commits (constitution Principle VIII)

- One task = exactly one commit: the task's code, its tests, and its `[X]` in this file.
- Subject: `<type>(error-codes): <TaskID> <imperative summary>`; body line `Spec: specs/110-error-codes/tasks.md#<TaskID>`.
- Spec artifacts are committed as `docs(error-codes): ...` before the first task commit.

## Living documents

- `DEVSPEC.md` (T002), `TESTSPEC.md` (T003): one task and one commit each; `PRD.md` (T010, after the independent
  review). `UISPEC.md` unchanged.

## Phase 1: Setup

None: no new dependency or folder.

## Phase 2: Foundational

None.

## Phase 3: User Stories 1 and 2 - Every code listed, and kept listed (Priority: P1) MVP

**Goal**: the `Error` schema lists the 44 codes the API sends, and the contract test keeps it that way, both ways.

**Independent Test**: `npx jest --maxWorkers=2 src/shared/http/__tests__/contract.steps.ts` passes; with a made-up
code in the enum, the reverse scenario fails naming it.

The two stories are one task: the check (US2) cannot be committed green without the codes (US1), and the codes have no
test without the check.

- [X] T001 [US1] [US2] In `src/shared/http/__tests__/contract.feature`, replace the scenario "Every error code the
  revisions feature answers is in the Error schema's code enum (spec 032)" with "Every error code the API sends is in
  the Error schema's code enum (spec 110)" and "Every code in the Error schema's code enum is one the API sends (spec
  110)", and say in the feature's description that the contract lists exactly the codes the server sends. In
  `contract.steps.ts`, replace the step "the error codes thrown in … should be …" with the search of research R2 (all
  of `src/`, recursive, `__tests__` left out, the error handler's literals) and add the reverse check. Run them on
  `develop`'s enum and see the first fail naming the 19 codes. Then, in `docs/openapi.yaml`, add the 19 codes to the
  `Error` schema's `code` enum (order of [contracts/error-codes.md](contracts/error-codes.md)) and the `code`
  property's description (FR-002); `info.version` stays `0.4.0`. Add a made-up code to the enum, see the second
  scenario fail naming it, take it out. Run `contract.steps.ts` and `data-source.service.steps.ts`.

## Phase 4: Living documents

- [X] T002 [US2] `docs/specs/DEVSPEC.md`: 6.2's sentence on the contract test names the error codes (both ways); 7.2
  says the `Error` schema's enum lists every code in its table and every feature code, and its line on other
  middleware's 4xx names each generic code by status; Status, Last updated, trace targets, change-log line.
- [X] T003 [US2] `docs/specs/TESTSPEC.md`: section 31's row for `contract.feature` (11 scenarios, 1 outline) and its
  paragraph (every code the API sends, both ways, instead of the revisions codes); section 1's counts on this branch;
  Status, Last updated, trace targets, change-log line. Section 42 is updated after the branch's one full run.

## Phase 5: Independent review findings (2026-12-16)

The review of the branch at `3074c54` (a separate agent, read only): nothing blocking, one finding to fix and seven
nits. Each becomes a task with its own commit.

- [X] T004 Fix T001 (finding 1): the search also finds a code in double quotes or backticks, and one after a status
  given as a variable; a new outline in `contract.feature`, "The search finds a code however its error is built" (9
  rows), keeps the rules. Seen red on the old search (3 rows).
- [X] T005 Fix T001 (finding 3): the Given of the codes sent fails on an empty search, so "Every error code the API
  sends is in the Error schema's code enum" can't pass alone on nothing. Seen passing on an empty folder before.
- [X] T006 Fix T001 (finding 7): the code property's schema is held in `codeSchema` (was `errorProperties`).
- [X] T007 Fix T001 (finding 2): the contract test's comment and DEVSPEC 7.2 say a code is written as a string where
  its error is built, since the search does not see a code passed through a variable.
- [X] T008 Fix T002 (finding 4): DEVSPEC 7.2's enum sentence names the paragraph above the table, where
  `UNAUTHORIZED` and `CLIENT_ERROR` are.
- [X] T009 Fix T002 (finding 5): DEVSPEC 7.2 says which 400s of other middleware are `MALFORMED_BODY` (no type, or a
  body-reading type) and which `BAD_REQUEST`, as `error-handler.ts` decides.
- [X] T010 Fix the spec (finding 6): the PRD's R-41 names the error codes among what the API must match in its
  contract (v0.15, trace targets); the DEVSPEC's trace target, spec.md's FR-007 and answer, research R4 follow.
- [X] T011 Update `docs/specs/TESTSPEC.md` after the full gates on `0accb6b` (finding 8): section 42 (the run),
  sections 1 and 31 (T004's outline: 2969 scenario lines, 430 outlines, `contract.feature` 12), trace target PRD
  v0.15; T003's change-log sentence that looked ahead to section 42 is dropped.
- [X] T012 After the merge of `develop` at `f0b09a8` (documents only), `docs/specs/TESTSPEC.md` section 42 says the run
  on `0accb6b` stands for the branch's head: outside `docs/specs/` and this folder the tree equals `0accb6b`.
- [X] T013 Fix T011 and T012 (Bernhard's rule: the full test runs on the exact head that is pushed): `docs/specs/
  TESTSPEC.md` section 42 gives the full test of the final head that holds it, with the counts only and no commit id;
  the claim that an earlier run stands for the head is withdrawn, there and in the change log. The full test then runs
  on the head with this commit, and that head is pushed.

## Dependencies

- T001 first. T002 and T003 describe its result; T003 after T002 (the TESTSPEC's trace targets name the DEVSPEC's new
  version).

## Parallel opportunities

- None worth taking: three small commits in order.

## Implementation strategy

T001 is the whole change; T002 and T003 bring the living documents up to date. The independent review and the full
gates follow on the finished branch; their findings, and section 42 of the TESTSPEC, become tasks of their own.
