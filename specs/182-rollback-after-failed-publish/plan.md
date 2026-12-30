# Implementation Plan: Roll back to the live revision after a later attempt

**Branch**: `182-rollback-after-failed-publish` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/182-rollback-after-failed-publish/spec.md` (Git Issue #182)

## Summary

`rollback` in `revisions.service.ts` refuses the target when it is the live revision. It will refuse it only when the
target is the newest revision of all. The target is already known to be published at that point, so "the newest revision
of all" means exactly "live, with no later attempt". One repository read replaces another; nothing else in the flow
changes.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5

**Primary Dependencies**: unchanged

**Storage**: PostgreSQL 16 through Drizzle, unchanged: no table, no migration, no new repository method (`findPage`)

**Testing**: Jest + jest-cucumber. The rule in `revisions.service.feature`, where recording can be made to fail; the
wiring and the files in `revisions.rollback.api.feature`, which runs on the mocks and on Postgres

**Target Platform**: Linux server

**Project Type**: web service

**Performance Goals**: none new (one indexed read replaces another on a manual action)

**Constraints**: codes, statuses, details and messages stay as documented

**Scale/Scope**: one condition; the contract's wording; one tool description

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | The change stays inside `src/features/revisions/` |
| II. Strict types | No new type |
| III. BDD, test-first | The scenarios are written first and seen red; each rule once in the service, the wiring in the API |
| IV. Validated boundaries | Errors stay `AppError` subclasses; the route is unchanged |
| V. Typed persistence | No schema change; `findPage` exists on both repositories and has its contract scenarios |
| VI. Green build | Fast mode per commit; the full gates once at the end, as asked for this branch |
| VII. Simplicity | One condition changes; no helper, no dependency |
| VIII. Atomic commits | One commit per task |

No violations, before or after the design.

## Project Structure

### Documentation (this feature)

```text
specs/182-rollback-after-failed-publish/
  spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
  contracts/rollback.md, checklists/requirements.md
```

### Source Code (repository root)

```text
src/features/revisions/
  revisions.service.ts          rollback: the condition, and the interface's comment
  revisions.errors.ts           RollbackTargetLiveError: its comment
  mcp/revisions.tools.ts        revisions_get_status: the description
  __tests__/revisions.service.feature, revisions.service.steps.ts, revisions.rollback.api.feature
docs/openapi.yaml, docs/mcp-tools.md
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md and their fragments in docs/specs/changes/
```

**Structure Decision**: the existing `revisions` feature; no new source file.

## Complexity Tracking

None.
