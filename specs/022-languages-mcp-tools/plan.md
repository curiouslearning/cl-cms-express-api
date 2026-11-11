# Implementation Plan: Languages MCP tools

**Branch**: `022-languages-mcp-tools` | **Date**: 2026-11-11 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-156](https://curiouslearning.atlassian.net/browse/CLT-156)

**Input**: [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/languages-mcp-tools-contract.md](contracts/languages-mcp-tools-contract.md); builds on
`specs/021-library-mcp-tools` (registry, catalogue, contract test) and `specs/020-language-status` (machine, service).

## Summary

The languages feature's `ToolModule` grows from `languages_list` to seven tools: two reads (`languages_list` with a
status filter, `languages_get`) and five writes (`languages_create` with optional seeding, `languages_update`,
`languages_change_status`, `languages_seed_from_template`, `languages_delete`). Handlers call `languages.service` only;
input schemas reuse `languages.validation.ts` and live in `languages/mcp/languages.tool-schemas.ts`.
`languages_change_status` is built by a new, reusable `changeStatusTool` in `src/shared/state-machine/` that derives
the status enum, description and refusal text from the machine, takes a pluggable id schema and can refuse targets to
AI callers. The MCP registry's write log learns named subjects (`ctx.touched(ids, 'languageCode')`), generically. No
migration, no REST or OpenAPI change, no new dependency.

## Technical Context

**Language/Version**: TypeScript on Node.js >= 22 (ES modules). **Dependencies**: Zod 4, `@modelcontextprotocol/sdk`
(unchanged, through the registry). **Storage**: unchanged. **Testing**: Jest + jest-cucumber; MCP scenarios through
`cms.mcp.callTool` on the wired app (`*.mcp.api.steps.ts`: mocks in `npm test`, Postgres in `npm run test:db`);
builder and registry scenarios service-level with fakes. **Project Type**: REST API service with an MCP endpoint.
**Constraints**: constitution I-VIII; no `any`; input through Zod; one commit per task.

## Constitution Check

| Principle | How this plan complies |
|---|---|
| I Feature-driven | Tools stay in `src/features/languages/mcp/`; the builder is cross-cutting infrastructure in `src/shared/state-machine/` with no feature rule in it (the language text is passed in by the languages module); it imports only `@/features/mcp`'s public index (research R1). The registry change keeps `src/features/mcp` free of feature imports. |
| II Types | `defineTool<I, O>` typing; `TouchedField` is a template-literal type; inputs inferred from the reused validation schemas; no `any`. |
| III BDD | Every task writes its scenarios first and sees them red; MCP scenarios run on mocks and Postgres; the builder gets service-level scenarios with a dummy second machine. |
| IV Boundaries | Every tool input is a strict Zod schema; errors are `AppError`s mapped by the registry; nothing internal leaks; the write log never carries input. |
| V Persistence | No repository or schema change, no migration. |
| VI Green build | Gates (typecheck, lint, test:coverage, build, test:db) before every commit. |
| VII Simplicity | Reuses the service and schemas; one builder, generic enough for review tools and no more (YAGNI: no transition guards, no batch moves). |
| VIII Revertable | 6 tasks, one commit each, each green; each tool task adds its catalogue entry, `@tool:` scenarios and write sample in the same commit. |

## Project Structure

```text
specs/022-languages-mcp-tools/      spec, plan, research, data-model, contracts/, quickstart, tasks, checklists/

src/features/mcp/
  mcp.registry.ts                   TouchedField; Touched → assetIds + named subjects; logWrite
  index.ts                          export type TouchedField
  __tests__/mcp.errors.service.feature (+ steps)   subject scenarios

src/shared/state-machine/
  state-machine.tools.ts            changeStatusTool (new)
  index.ts                          export changeStatusTool, ChangeStatusToolOptions
  __tests__/state-machine.tools.feature (+ .steps.ts)  dummy review machine

src/features/languages/
  mcp/languages.tool-schemas.ts     (new) input/output schemas
  mcp/languages.tools.ts            seven tools
  __tests__/languages.mcp.feature                  reads (extended)
  __tests__/languages.write.mcp.feature (+ .mcp.api.steps.ts)   create, update, seed, delete
  __tests__/languages.status.mcp.feature (+ .mcp.api.steps.ts)  change_status

test/support/mcp-steps.ts           step: write lines with a named subject; authorization log check generalised
test/support/mcp-write-samples.ts   samples for the five write tools
docs/mcp-tools.md                   catalogue entries; "Add a tool module" (subjects, builder)
```

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected |
|---|---|---|
| `src/shared/` imports `@/features/mcp` (public index) | The ticket places the builder in `src/shared/state-machine/`; it must produce a registry tool | Copying the tool types into shared would duplicate the registry's contract (constitution II) |
