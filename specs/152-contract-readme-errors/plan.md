# Implementation Plan: The contract, the README and the db failure lines say what the API does

**Branch**: `152-contract-readme-errors` | **Date**: 2026-12-22 | **Spec**: [spec.md](spec.md)

## Summary

`describeFailure` sends any error with a `code` or a `cause` to `describeDatabaseError`, whose fallback is
`database error: <message>`, so a file-system error from `copy-export` reads as a database error. A predicate next to
`describeDatabaseError`, `isDatabaseFailure`, says which failures are the database's (a SQLSTATE, a network code the
hint explains, pg-pool's connect timeout, on the error or its causes); `describeFailure` uses it. The contract's four
descriptions, the two code comments on `TierSummary` and the README's "Getting started" are brought in line with the
code. No route, answer or stored data changes.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5
**Storage**: unchanged
**Testing**: Jest + jest-cucumber; `cli.service.feature` and `startup.service.feature` run in `npm test` and in
`npm run test:db`; the contract test reads `docs/openapi.yaml`
**Constraints**: one stderr line, never a password; exit codes unchanged

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | The rule sits in `src/shared/db/startup.ts`, beside the hint it decides on and the codes it reuses (`NETWORK_CODES`, `findCode`, `findTimeout`); `cli.ts` imports it as it imports `describeDatabaseError` |
| II. Strict types | One exported function `(error: unknown) => boolean`; no new type |
| III. BDD, test-first | The outline and the new row are written first and seen to fail against the old rule (moved unchanged into the new function), then the rule changes (green) |
| IV. Validated boundaries | Unchanged; the failure line keeps its one-line form |
| V. Typed persistence | No schema change, no migration |
| VI. Green build | Fast mode per commit; the full test once, on the head that is pushed |
| VII. Simplicity | Reuses `findCode`, `findTimeout` and `NETWORK_CODES`; no new dependency |
| VIII. Atomic commits | One commit per task |

## Project Structure

```
src/shared/db/startup.ts                                  # isDatabaseFailure: the database's own failures
src/shared/db/cli.ts                                      # describeFailure uses it (was: any code or cause)
src/shared/db/__tests__/startup.service.feature (+ steps) # outline: which failures are the database's
src/shared/db/__tests__/cli.service.feature (+ steps)     # row: copy-export cannot write its bundle
docs/openapi.yaml                                         # createLanguage and updateLanguage displayNameNative; the
                                                          # activity library's description; TierSummary.newest
src/features/activity-library/activity-library.types.ts   # TierSummary's comment
src/features/activity-library/activity-library.tree.ts    # summaryOf's comment
README.md                                                 # Getting started: the backfill after the first start
docs/specs/DEVSPEC.md, TESTSPEC.md                        # 33 (the failure line); 34 (its scenarios)
docs/specs/changes/152-devspec.md, 152-testspec.md, 152-testspec-42.md
```

## Complexity Tracking

None.
