# Implementation Plan: The refused-token audit scenario waits for its entries

**Branch**: `160-audit-log-test-wait` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Summary

The scenario at `audit-log.publish.api.feature:122` reads `GET /api/audit-log` once, straight after two bearer-token
refusals whose entries the API stores in the background. A new shared step sends the GET again inside `eventually`
until the response field holds the value; the scenario uses it for its read. No product change.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5
**Storage**: unchanged
**Testing**: Jest + jest-cucumber; the scenario runs in `npm test` (mock repositories) and `npm run test:db` (Postgres)
**Constraints**: no behaviour change; the check still fails when the entries never arrive

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | The step is in the shared API steps (`test/support/api-steps.ts`), next to the plain GET step; the scenario stays in its feature |
| II. Strict types | No new type |
| III. BDD, test-first | Red first with a mutation (the recorder waits 300 ms; not committed), then the step (green) |
| IV. Validated boundaries | Unchanged |
| V. Typed persistence | No schema change, no migration |
| VI. Green build | Fast mode per commit; the full test once on the head that is pushed |
| VII. Simplicity | One step built on the existing `send`, `field` and `eventually`; no new helper |
| VIII. Atomic commits | One commit per task |

## Project Structure

```
test/support/api-steps.ts                                   # step: I GET "<url>" until the response field "<path>" equals <json>
src/features/audit-log/__tests__/audit-log.publish.api.feature   # line 131: the scenario's read uses it
docs/specs/TESTSPEC.md                                      # section 47's sentence; section 42's entry
docs/specs/changes/160-testspec.md, 160-testspec-42.md      # their change-log lines
```

## Complexity Tracking

None.
