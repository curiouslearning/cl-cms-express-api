---
description: "Tasks for spec 086, MCP: what core data a game is missing for a language (API)"
---

# Tasks: MCP: what core data a game is missing for a language (API)

**Issue**: [#86](https://github.com/curiouslearning/cl-cms-express-api/issues/86)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/requirements_list_missing.md](contracts/requirements_list_missing.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `086-mcp-game-gaps` from `085-mcp-publish-status` (`204c64c`, PR #94).

**Tests**: MANDATORY (constitution Principle III). Each task writes its scenarios first and sees them fail (red).

## Commits (constitution Principle VIII)

- One task = one commit: its code, its tests and its `[X]` here.
- Subject `<type>(086-mcp-game-gaps): <TaskID> <summary>`; body `Spec: specs/086-mcp-game-gaps/tasks.md#<TaskID>`,
  `Issue: #86` and `Gates (fast mode): <what was run>`.
- Fast mode: before each commit `npm run typecheck`, `npm run lint` and the tests of the files the commit touches.
  At the end of the branch: `npm run typecheck`, `npm run lint`, `npm run test:coverage` in full. `npm run test:db`
  needs Postgres, which this machine lacks: it is not run here and must run before merge.

---

## Phase 1: Spec

- [X] T001 Spec artifacts in `specs/086-mcp-game-gaps/`, one `docs(086-mcp-game-gaps)` commit.

## Phase 2: Foundation

None: the tool reuses the requirements service, the language apps builder and the MCP registry unchanged.

## Phase 3: User Stories 1, 2 and 3 - the tool (P1, P2, P2)

**Independent Test**: `npx jest --maxWorkers=2 src/features/requirements/__tests__ src/features/mcp/__tests__/mcp.contract.steps.ts`.

One task: the contract test fails for a registered tool without a catalogue entry and a tagged scenario.

- [X] T002 [US1] [US2] [US3] Write the `@tool:requirements_list_missing` scenarios in
  `src/features/requirements/__tests__/requirements.mcp.feature` (listed read-only with #72 in its description; FTM
  English agrees with the REST check, app `ftm`; crwp is `no-requirements` with no rules; `maxItemsPerRule: 1` caps;
  unknown engine, book or language `NOT_FOUND` naming `languages_list`; bad input `VALIDATION`), the step "the gaps in
  the result agree with the REST check of GET" in `test/support/mcp-steps.ts`, and
  `requirements.gaps.service.feature` with its steps (filter, cap, per-type sums, distinct keys, app null); see them
  fail. Then add `mcp/requirements.gaps.ts`, the schemas and the tool in `mcp/requirements.tools.ts`
  (`requirementsTools(service, { appOf })`), wire `appOf` in `src/app.ts`, and add the catalogue entry to
  `docs/mcp-tools.md`.

## Phase 4: QA

QA findings become tasks here, each its own commit.

- [X] T007 [US1] [US2] QA (medium, low): the REST-parity step takes the cap (`capped at N`) and pins each rule's
  `failing` length and `failingTruncated`, and compares `byType.missingAudio` and `byType.failingItems` with the REST
  rules; new scenarios: a book without its own list checked against its engine's (app `crwp:the-cat`), and a language
  with no pack of the game (`app` null).
- [X] T008 [US1] QA (medium, low): the description, schema and catalogue say that `short` counts passing items still
  needed, includes items failing a blocking check, and is a sum over rules (an upper bound when rules overlap); that
  `missingAudio` counts items failing an `audioRequired` check; that sounds are phonemes and missing recordings; rule
  `note` described as possibly quoting typed text; `GameApp` typed as the schema; the registration placed after the
  language apps builder.

## Phase 5: Living documents (one commit each)

- [X] T003 [P] `docs/specs/DEVSPEC.md`: section 20 (the MCP read tools), section 28.5 (tool count, table row, totals),
  section 28.2 (an upload token's count); version, date, change log.
- [X] T004 [P] `docs/specs/PRD.md`: R-27 (read through MCP, gaps only), R-38 (the tool list); version, date, change log.
- [X] T005 [P] `docs/specs/TESTSPEC.md`: the requirements scenario counts and the MCP catalogue count; version, date,
  change log.
- [X] T006 [P] `docs/game-developer-spec/game-developer-spec.md` section 11.9: the new tool a game team uses; version
  bump (2.1) and change log as its section 15 asks; the three developer-spec scenarios that pin the served version.
