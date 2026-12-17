# Tasks: MCP tokens read the clock once when a token is created

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required by the constitution (Principle III). The behaviour task writes its Gherkin scenario first, sees it
fail (red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode (asked for by the user for this work). Before each commit: `npm run typecheck`, `npm run lint`
and the tests of the files the commit touches; a documents-only commit runs lint and the `env-docs`,
`developer-spec.service` and `architecture` tests. The full gates (`typecheck`, `lint`, `build`, `test:coverage`,
`test:db`) run once before the pull request.

## Format: `[ID] [Story] Description`

---

## Phase 1: Behaviour

- [X] T001 [US1] Service. `src/features/mcp-tokens/mcp-tokens.service.ts`: `create` reads `now()` once and derives
  `createdAt` and `expiresAt` from it. Scenario first in `src/features/mcp-tokens/__tests__/mcp-tokens.service.feature`
  (`mcp-tokens.service.steps.ts`): with a clock that moves forward 1 ms on every read, the returned token is created
  at the first read and ends exactly 90 days later, in the answer and in the stored record.

## Phase 2: Living documents

- [ ] T002 `docs/specs/TESTSPEC.md`: section 9's counts (`mcp-tokens.service.feature` 4, the section's 39), section 1's
  scenario lines, the counting note, section 42's full gates, the version (v0.38), date and change-log line.

`PRD.md`, `DEVSPEC.md` and `UISPEC.md` are unchanged: R-04 and DEVSPEC section 11.2 already say a token ends 90 days
after its creation; the code now always does.
