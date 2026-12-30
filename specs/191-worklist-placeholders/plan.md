# Implementation Plan: Recording and upload worklist, slice 3 (API)

**Branch**: `41-worklist-slice3` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md) | **Issue**: #41

## Summary

The worklist already runs each game's requirement check and sums, per game, what the rules ask for beyond the library
(`notInLibrary`). This slice keeps that per rule and answers it as `toCreate`, with the rule's tag and longest text.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node 22. **Primary Dependencies**: no new one. **Storage**: none, no migration.

**Testing**: Jest + jest-cucumber; each rule once, at the lowest layer. **Performance**: no extra read; the same one
opened library.

## Decisions

- **The rule's words reach the worklist on the internal check.** `requirements`' internal `AssetCheck` (which already
  carries `matched` beside the public answer) carries each checked `rule`; the routes' answers strip both.
  `language-assets`' `checkMany`, whose callers are the worklist and the manifests' batch check (status and message
  only), adds the rule's `filter` and `validations`. `checkOne` and `forList`, which routes answer, do not. *Rejected*: adding the fields to the
  public check (four answers and their contracts would change), and reading the lists again in the worklist (the merge of
  engine and book rules would exist twice).
- **`toCreate` is worked out in `recording-worklist.service.ts`** by a pure function over the checks.

## Constitution Check

- I: ports unchanged in number; the worklist still knows only `language-assets`' public types. Pass.
- II: types derive from the rule's own. Pass.
- III: rules in the service features with fakes; one API scenario for the wiring and the create; the MCP tool's equality
  scenario covers its answer. Pass.
- IV, V: no input, error or schema change. Pass.
- VI, VII, VIII: one green commit per task, no new abstraction. Pass.

## Project Structure

```text
src/features/requirements/requirements.{types,service}.ts            # AssetCheck rules carry `rule`
src/features/language-assets/language-assets.{types,resolve,service}.ts, index.ts   # checkMany's rules
src/features/recording-worklist/recording-worklist.{types,service}.ts, mcp/
docs/openapi.yaml, docs/mcp-tools.md
```

Shape: [contracts/worklist.md](contracts/worklist.md). Nothing is stored, so there is no data-model.md.

## Complexity Tracking

None.
