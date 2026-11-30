# Implementation Plan: Game library MCP tools

**Branch**: `clt-159` (from `main` at `5f5c811`) | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-159](https://curiouslearning.atlassian.net/browse/CLT-159)

**Input**: [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/game-library-mcp-tools-contract.md](contracts/game-library-mcp-tools-contract.md). This plan describes the
code built for CLT-159 before the spec was written; tasks.md records it as delivered (T002) and lists what is left before
merge.

## Summary

Three tool modules, one per feature, each in a `mcp/` folder next to the feature's service and registered from
`buildCms`, following `docs/mcp-tools.md` "Add a tool module" and spec 022's languages tools: `enginesTools` (eight
tools), `contentItemsTools` (three) and `requirementsTools` (two). The engines and content-items REST routes and tools
share one deps object each, so a write through either schedules the same rebuild. The inventory adds `newest` (from
`pickLiveVersion`, passed in as a port) and `inLiveRevision` (from the pack references the service already gets). The
registry's write log learns `<x>Slug` subjects. A contract scenario guards against release tools, and the catalogue
gains the REST upload's curl example. No migration, no REST change, no new dependency.

## Technical Context

**Language/Version**: TypeScript (strict, `exactOptionalPropertyTypes`), Node.js >= 22

**Primary Dependencies**: Express 5, Zod 4, `@modelcontextprotocol/sdk` (pinned, spec 021); nothing added

**Storage**: none new; the tools read and write through the existing services (Postgres 16, or the mocks)

**Testing**: Jest + jest-cucumber; MCP scenarios in `*.mcp.feature` with `*.mcp.api.steps.ts`, so `npm test` runs them
on the mocks and `npm run test:db` on Postgres

**Target Platform**: the CMS API (`cl-cms-express-api`), `POST /api/mcp`

**Project Type**: web service

**Performance Goals**: none new; an inventory call adds one read of the revisions (three or four queries)

**Constraints**: results equal REST for the same input (P2); no tool carries pack bytes (D18); the MCP core imports no
feature (spec 021)

**Scale/Scope**: 13 tools; 38 registered in all

## Constitution Check

| Principle | Status |
|---|---|
| I. Feature-driven | PASS. Each feature publishes its tools from its own `mcp/` folder and `index.ts`; the core imports none (its architecture scenario). Cross-feature needs are ports from `buildCms`: `pickLiveVersion` (language-apps) for the inventory, the pack references (revisions) as before |
| II. Strict types | PASS. No `any`; every input and output is a Zod schema; outputs are checked by the registry before they leave |
| III. BDD, test-first | PASS. Each tool has `@tool:` scenarios (mock and Postgres); the core's authorization, error and contract scenarios cover the matrix, the new subject suffix and the release-tool guard. Each piece's scenarios were seen to fail first |
| IV. Validated boundaries | PASS. Strict Zod inputs built from each feature's `*.validation.ts`; errors are the registry's tool errors |
| V. Typed persistence | PASS. No schema change |
| VI. Green build | See tasks.md T002 for the gates at the commit |
| VII. Simplicity | PASS. Factory functions with explicit deps; no module-level state; no new dependency |
| VIII. Atomic commits | DEVIATION for T002 (Complexity Tracking); every other task is one commit |

## Project Structure

### Documentation (this feature)

```text
specs/036-game-library-mcp-tools/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/game-library-mcp-tools-contract.md
├── tasks.md
└── checklists/requirements.md
```

### Source Code

```text
src/features/engines/mcp/
├── engines.tools.ts               # enginesTools(deps: EnginesServiceDeps): 8 tools; steered next steps
└── engines.tool-schemas.ts        # inputs from engines.validation.ts; Engine, Core, reservation outputs
src/features/engines/index.ts      # exports enginesTools, EnginesServiceDeps

src/features/content-items/mcp/
├── content-items.tools.ts         # contentItemsTools({ ...ContentItemsServiceDeps, pickLiveVersion }): 3 tools
└── content-items.tool-schemas.ts  # inputs from content-items.validation.ts; InventoryVersion output
src/features/content-items/index.ts            # exports contentItemsTools, ContentItemsToolsDeps

src/features/requirements/mcp/
├── requirements.tools.ts          # requirementsTools({ get, check }): 2 tools
└── requirements.tool-schemas.ts   # scope and check inputs; RequirementList, CheckResult outputs
src/features/requirements/index.ts # RequirementsModule gains get and check; exports requirementsTools

src/features/mcp/mcp.registry.ts   # TouchedField: <x>Slug (PIN P4)
src/features/language-apps/language-apps.live-version.ts   # guarded folders + src/features/content-items/mcp
src/features/mcp-tokens/mcp-tokens.types.ts                 # the token comment (PIN P7)
src/app.ts                         # enginesDeps, contentItemsDeps; three mcp.register calls
docs/mcp-tools.md                  # catalogue (3 sections), "Upload a game pack (REST, not a tool)", stale lines

src/features/engines/__tests__/engines.mcp.feature (+ .mcp.api.steps.ts)
src/features/content-items/__tests__/content-items.mcp.feature (+ .mcp.api.steps.ts)
src/features/requirements/__tests__/requirements.mcp.feature (+ .mcp.api.steps.ts)
src/features/mcp/__tests__/        # authorization (read and upload tools), errors (slug subjects), contract (guard,
                                   # upload snippet) features; contract steps
test/support/mcp-steps.ts          # listing step, subject suffix, publish and newer-version set-up, "apart from"
test/support/mcp-write-samples.ts  # four write samples
```

## Design

### Wiring (`buildCms`)

| Module | Deps |
|---|---|
| `enginesTools(enginesDeps)` | `{ repository: repos.engines, onChange }`, the object `enginesModule` gets |
| `contentItemsTools({ ...contentItemsDeps, pickLiveVersion })` | the object `contentItemsModule` gets (repository, engines, languages, pack references, pending deletions, stores, logger, the manifest-and-rebuild `onChange`, ...), plus language-apps' `pickLiveVersion` |
| `requirementsTools(requirements)` | the requirements module's `get` and `check` |

### The live fields

`content_items_list` groups its result by slot and asks `pickLiveVersion` for each slot's newest; its filters (kind,
engine, language) never split a slot. `content_items_get` and `content_items_update_notes` read the version's slot
(`list({ kind, engineSlug, langCode })`) first. `inLiveRevision` is `packReferences().live.has(id)`. The tools never
compare versions or read `status`, and the live-version guard scans their folder.

### Next steps

A small `steered` wrapper in each tools file catches the service's `NotFoundError` (and, for the slug reservations,
`ConflictError`) and attaches a next step with `withNextStep`, so the model is sent to the right list tool instead of the
core's generic hint.

## Gaps to close before merge

None in the code against this constitution. Open tasks (tasks.md): the independent QA verification (T003) and, from the
shared `curiouslearning/claude` template's workflow, a security review of the branch diff (T004).

## Known limitations (not requirements of this spec)

The contract's [section 8](contracts/game-library-mcp-tools-contract.md#8-known-limitations-not-requirements).

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected because |
|---|---|---|
| T002 is one commit for the whole implementation (Principle VIII) | The code was built first, piece by piece with the product owner, to find out what this spec should say; the spec was written from it afterwards (as CLT-129 and CLT-130 did). Splitting it now into task commits would re-create history that never happened, and several files (`app.ts`, `docs/mcp-tools.md`, the test support) belong to more than one piece | Rebuilding task by task from the spec would redo working code for no change in behaviour |
