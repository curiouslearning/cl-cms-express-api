# Implementation Plan: Rollback that cannot be recorded says to roll back again

**Branch**: `71-rollback-message` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/075-rollback-not-recorded/spec.md` (Git Issue #71, a finding of the
independent review of #109)

## Summary

`PublishNotRecordedError` takes the run's `rollbackOf` (the revision rolled back to, or `null` for a publish) and picks
its message from it. `run` in `revisions.service.ts` already holds `rollbackOf`; it passes it to `notRecorded`, the one
place that builds the error. Status, code and details are unchanged, so the contract test and the Error enum stay as
they are. The openapi rollback 503 description and DEVSPEC 25.2 step 7 say what a rollback's answer advises.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5
**Storage**: unchanged (no table, no migration)
**Testing**: Jest + jest-cucumber: `revisions.service.feature` (the service with an in-memory repository whose
`finish` can be made to fail). No HTTP scenario: the API harness has no way to make `finish` fail (spec,
Clarifications).
**Constraints**: the answer's status, code and details stay as documented
**Scale**: one error class, one call site

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | The change stays inside `src/features/revisions/` |
| II. Strict types | `rollbackOf: number \| null`, required, so no caller can forget it |
| III. BDD, test-first | The rollback scenario's message and the retry are written first and seen red; the publish scenario keeps its message |
| IV. Validated boundaries | Errors stay `AppError` subclasses thrown to the central handler |
| V. Typed persistence | No change |
| VI. Green build | Fast mode per commit (asked for by the user); full gates once before the pull request |
| VII. Simplicity | A parameter on the existing error; no new class or helper; no new dependency |
| VIII. Atomic commits | One commit per task |

No violations.

## Project Structure

### Documentation (this feature)

```
specs/075-rollback-not-recorded/
  spec.md, plan.md, research.md, quickstart.md, tasks.md, checklists/requirements.md
```

No `data-model.md` (no data change) and no `contracts/` (the contract does not change; only a message and the
openapi description's wording).

### Source Code

```
src/features/revisions/
  revisions.errors.ts        PublishNotRecordedError(revision, written, rollbackOf)
  revisions.service.ts       run → notRecorded(number, written, record, rollbackOf)
  __tests__/revisions.service.feature, revisions.service.steps.ts
docs/openapi.yaml            rollbackRevision's 503 description
docs/specs/DEVSPEC.md        25.2 step 7
docs/specs/TESTSPEC.md       counts and the section 24 note
```

**Structure Decision**: existing feature, no new files outside the feature folder.

## Complexity Tracking

None.
