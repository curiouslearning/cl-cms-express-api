# Implementation Plan: Language app list MCP tools

**Branch**: `claude/clt-236-app-list-mcp-a7be70` (from `origin/main` at `7e04829`) | **Date**: 2026-12-02 |
**Spec**: [spec.md](spec.md)

**Jira**: [CLT-236](https://curiouslearning.atlassian.net/browse/CLT-236)

**Input**: [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-apps-mcp-contract.md](contracts/language-apps-mcp-contract.md).

## Summary

One tool module, `languageAppsTools` in `src/features/language-apps/mcp/`, registered from `buildCms` with the
dependencies the `/api/languages/:code/apps` routes already get (one shared `languageAppsDeps` object). Five tools
call the overrides service (`createLanguageAppOverridesService`) and parse their inputs with the REST validation
schemas. The MCP core changes in one place only: the write-log subject pattern accepts `<x>Key` so the writes can log
`appKey`. No migration, no REST change, no new dependency.

## Technical Context

**Language/Version**: TypeScript (strict, `exactOptionalPropertyTypes`), Node.js >= 22

**Primary Dependencies**: Express 5, Zod 4, `@modelcontextprotocol/sdk` (via the MCP core); nothing added

**Storage**: none new; the overrides repository of spec 035 (Postgres 16 or the mock)

**Testing**: Jest + jest-cucumber. `language-apps.mcp.feature` (reads) and `language-apps.write.mcp.feature` (writes),
bound with `bindMcpFeature` in `*.mcp.api.steps.ts` (so `test:db` runs them in CI); the registry's subject pattern in
`mcp.registry.service.feature`; the contract scenarios in `mcp.contract.feature`; the write samples in
`test/support/mcp-write-samples.ts` (the authorization scenario calls every write tool).

**Target Platform**: the CMS API, `POST /api/mcp`

**Project Type**: web service

**Performance Goals**: none new: each tool makes the same service call as its REST route

**Constraints**: results equal REST's; the MCP core imports no feature; edits to `src/features/mcp/` and
`docs/mcp-tools.md` additive (a parallel session, CLT-131, also adds tools); the language-apps folder is under the
live-version guard (no `.status` reads, no version comparisons)

**Scale/Scope**: 5 tools (1 read, 4 edit)

**Gates (fast mode, agreed for this card)**: `npm run typecheck`, `npx eslint <changed files>`, `npx jest <paths>` for
the language-apps and MCP tests and any shared test touched; full suite, coverage and `test:db` in CI.

## Constitution Check

| Principle | Status |
|---|---|
| I. Feature-driven | PASS. The tools live in the language-apps feature's `mcp/` folder, exported from its `index.ts`; the core imports no feature |
| II. Strict types | PASS. Zod inputs from `language-apps.validation.ts` and the languages code schema; a Zod output schema for the list, checked by the registry |
| III. BDD, test-first | PASS. `@tool:` scenarios written first and seen failing (red), then the module |
| IV. Validated boundaries | PASS. Strict inputs; the service's own errors (`NotFoundError`, `ValidationError`) mapped by the registry |
| V. Typed persistence | PASS. No schema change |
| VI. Green build | Fast mode per commit (above); the full gates in CI before merge |
| VII. Simplicity | PASS. One factory with explicit deps; no new state; the service reused, not copied |
| VIII. Atomic commits | PASS. One commit per task |

## Project Structure

### Documentation (this feature)

```text
specs/039-language-apps-mcp/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/language-apps-mcp-contract.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code

```text
src/features/language-apps/
├── index.ts                                   # + export languageAppsTools
├── mcp/
│   ├── language-apps.tools.ts                 # languageAppsTools(deps): ToolModule, 5 tools
│   └── language-apps.tool-schemas.ts          # inputs from the REST schemas; the list output schema
└── __tests__/
    ├── language-apps.mcp.feature              # @tool:language_apps_list
    ├── language-apps.mcp.api.steps.ts
    ├── language-apps.write.mcp.feature        # the four writes, permissions, the write log
    └── language-apps.write.mcp.api.steps.ts
src/features/mcp/mcp.registry.ts               # TouchedField also <x>Key (one pattern)
src/features/mcp/__tests__/mcp.registry.service.feature   # + the <x>Key scenario
src/features/mcp/__tests__/mcp.contract.feature           # + the language-apps write tools are exactly four
src/app.ts                                     # languageAppsDeps shared by the routes and the tools; mcp.register
test/support/mcp-steps.ts                      # + PUT/DELETE in the REST helpers; subjects ending in Key
test/support/mcp-write-samples.ts              # + the four samples
docs/mcp-tools.md                              # + "Language apps" section (5 entries); appKey in the write log
```

**Structure Decision**: the gameplay data and inventory tools' layout (`<feature>/mcp/`), so the module is found where
the catalogue's "Add a tool module" says.

## Complexity Tracking

None.
