# Implementation Plan: Recording and upload worklist, slice 1 (API)

**Branch**: `41-recording-worklist` | **Date**: 2026-12-29 | **Spec**: [spec.md](spec.md) | **Issue**: #41

## Summary

A read model, `src/features/recording-worklist`, answers `GET /api/languages/{code}/worklist` and the MCP tool
`recording_worklist_get`. It opens the language's library once, takes the items missing audio from it, runs the existing
check of each game switched on in the language against the same opened library, and marks each item with the games whose
recording rule it fails. No table, no write; uploads are the existing routes.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node 22. **Primary Dependencies**: Express 5, Zod 4; no new one.

**Storage**: none. **Testing**: Jest + jest-cucumber; each rule once, at the lowest layer (TESTSPEC 2.1).

**Performance Goals**: one read of the language's library per call, whatever the number of games.

**Scale/Scope**: one language's library (thousands of items); pages of at most 200.

## Constitution Check

- I: a feature folder of its own; the library, the language apps and the language assets are ports wired in `src/app.ts`.
  Pass.
- II: types follow the ports' own types; strict flags untouched. Pass.
- III: rules in a service feature with fakes, the library's list in its own service feature, wiring in API and MCP
  scenarios. No repository, so no repository contract. Pass.
- IV: Zod for the code and the query; `AppError` subclasses; no new error code. Pass.
- V: no schema change. Pass.
- VI, VIII: one green commit per task. Pass.
- VII: no abstraction beyond the ports. Pass.

## Project Structure

```text
src/features/recording-worklist/
  index.ts                          # recordingWorklistModule(deps): { router, service }, the tools
  recording-worklist.routes.ts      # GET /:code/worklist
  recording-worklist.service.ts     # the rules
  recording-worklist.types.ts
  recording-worklist.validation.ts
  mcp/recording-worklist.tools.ts, recording-worklist.tool-schemas.ts
  __tests__/                        # service, api and mcp features
src/features/library/library.read.service.ts        # OpenedLibrary.toRecord()
src/features/language-assets/language-assets.service.ts  # checkMany takes an already opened library
```

Shapes: [contracts/worklist.md](contracts/worklist.md). Decisions: [research.md](research.md). Nothing is stored, so there
is no data-model.md; how to try it: [quickstart.md](quickstart.md).

## Merging with #40 (review status on assets)

That branch works in the library too. This one adds one method to `OpenedLibrary` and its scenarios there, and touches
no list, table or tool of the library.

## Complexity Tracking

None.
