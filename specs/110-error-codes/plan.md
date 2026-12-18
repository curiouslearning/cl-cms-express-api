# Implementation Plan: The contract lists every error code the API sends

**Branch**: `110-error-codes` | **Date**: 2026-12-16 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/110-error-codes/spec.md`

## Summary

Add the 19 missing codes to the `Error` schema's `code` enum in `docs/openapi.yaml`, with a description of the two
generic ones, and replace the contract test's revisions-only scenario with two scenarios over all of `src/` (the
`__tests__` folders left out): every code the API sends is in the enum, and every code in the enum is sent. Then the
DEVSPEC (6.2, 7.2) and the TESTSPEC (1, 31, and 42 after the full run). No runtime code changes.

## Technical Context

**Language/Version**: TypeScript 6 on Node 22 (the step definitions); YAML (the contract)

**Primary Dependencies**: none new (`yaml` and `node:fs`, which the contract test already uses)

**Storage**: N/A

**Testing**: Jest + jest-cucumber; `src/shared/http/__tests__/contract.feature` and `contract.steps.ts`; the other test
that reads the contract, `src/shared/runtime/__tests__/data-source.service.feature`, runs at each commit too

**Target Platform**: the API's test suite (`npm test`); the contract is read by the web app's snapshot script

**Project Type**: web service (contract document and its guard test only)

**Performance Goals**: the search reads the 374 non-test source files once per scenario; well under a second

**Constraints**: no change to which codes the API sends or when; no new dependency; the contract's version stays
`0.4.0`

**Scale/Scope**: one YAML schema, one feature file, one step file, two living documents

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check |
|---|---|
| I. Feature-Driven Architecture | No feature folder changes; the guard stays in `src/shared/http/__tests__/`. Pass |
| II. Strict Type Safety | Step definitions in strict TypeScript; no `any`; the parsed YAML is narrowed with the file's `isRecord`. Pass |
| III. Test-First | The two scenarios are written first and fail on `develop`'s enum (19 codes named); the reverse one is also seen to fail on a made-up enum code. They run in `npm test` (no network, no clock). Pass |
| IV. Validated Boundaries & Consistent Errors | Strengthens it: the envelope's codes are all documented. Pass |
| V. Typed Persistence | Not touched. Pass |
| VI. Green Build Gate | No runtime change; build unaffected. Pass |
| VII. Simplicity | No new dependency; the search is a recursive `readdirSync` and two regular expressions. Pass |
| VIII. Atomic Commits | One commit per task; fast mode as the user asked (`Gates (fast mode): …` in each body), full gates once at the end. Pass |

Re-checked after design: unchanged, Pass.

## Project Structure

### Documentation (this feature)

```text
specs/110-error-codes/
├── spec.md
├── plan.md
├── research.md
├── quickstart.md
├── contracts/error-codes.md   # the 44 codes, status and source
├── checklists/requirements.md
└── tasks.md
```

No `data-model.md`: nothing is stored.

### Source Code (repository root)

```text
docs/openapi.yaml                                # Error.code: 19 codes and a description
src/shared/http/__tests__/contract.feature       # the revisions-only scenario → two scenarios over src/
src/shared/http/__tests__/contract.steps.ts      # the search over src/ and the two checks
docs/specs/DEVSPEC.md, docs/specs/TESTSPEC.md     # living documents
```

**Structure Decision**: the guard stays where the old scenario was; the search lives in the step file, as the old one
did, because nothing outside the test uses it.

## Complexity Tracking

None.
