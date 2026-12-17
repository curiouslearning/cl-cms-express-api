# Implementation Plan: MCP tokens read the clock once when a token is created

**Branch**: `142-token-clock-once` | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

## Summary

`createMcpTokensService().create` calls `now()` twice, for `createdAt` and for `expiresAt`. It will call it once and
derive both values from that one `Date`. A service scenario with a clock that advances on every read proves it. No
route, no answer shape, no table, no migration, no contract change.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5
**Storage**: unchanged (`mcp_tokens`; mock and Postgres repositories unchanged)
**Testing**: Jest + jest-cucumber: `mcp-tokens.service.feature` (mock repository, injected clock)
**Constraints**: no behaviour change other than the two times always agreeing

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | The change stays in `src/features/mcp-tokens/mcp-tokens.service.ts` and its scenario |
| II. Strict types | No new type; one local `Date` |
| III. BDD, test-first | The scenario is written first and seen red, then the service is fixed (green) |
| IV. Validated boundaries | Unchanged |
| V. Typed persistence | No schema change, no migration |
| VI. Green build | Fast mode per commit; full gates once before the pull request |
| VII. Simplicity | One variable; no new helper |
| VIII. Atomic commits | One commit per task |

## Project Structure

```
src/features/mcp-tokens/
  mcp-tokens.service.ts                     # create: one clock read for createdAt and expiresAt
  __tests__/mcp-tokens.service.feature      # scenario: a clock that moves on every read
  __tests__/mcp-tokens.service.steps.ts     # its steps
docs/specs/TESTSPEC.md                      # counts, change log
```

## Complexity Tracking

None.
