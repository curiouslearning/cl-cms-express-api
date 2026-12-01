# Implementation Plan: Gameplay data MCP tools

**Branch**: `clt-158` (from `main` at `91feac1`) | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-158](https://curiouslearning.atlassian.net/browse/CLT-158)

**Input**: [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/gameplay-data-mcp-tools-contract.md](contracts/gameplay-data-mcp-tools-contract.md). This plan describes the
code built for CLT-158 before the spec was written; tasks.md records it as delivered (T002) and lists what is left before
merge.

## Summary

One tool module, `appsTools` in `src/features/apps/mcp/` (D17), registered from `buildCms` with the services the
`/api/apps` routes use: four reads (schema apps, the active schema, documents, one document) and five edits (create,
update, delete, prepare a version, re-resolve), following `docs/mcp-tools.md` "Add a tool module" and spec 036's
pattern. Documents are read whole or one part at a time by JSON pointer (a new shared helper), and a value above
`MCP_MAX_RESULT_BYTES` comes back as an outline (D16); a change can replace one value by pointer. The apps service's
422 refusals become `VALIDATION` with REST's messages inside the tools. No migration, no REST change, no new dependency.

## Technical Context

**Language/Version**: TypeScript (strict, `exactOptionalPropertyTypes`), Node.js >= 22

**Primary Dependencies**: Express 5, Zod 4, `@modelcontextprotocol/sdk` (pinned, spec 021); nothing added

**Storage**: none new; the tools read and write through the apps service and its schema versions service (Postgres 16,
or the mocks)

**Testing**: Jest + jest-cucumber; MCP scenarios in `*.mcp.feature` with `*.mcp.api.steps.ts`, so `npm test` runs them
on the mocks and `npm run test:db` on Postgres; unit scenarios in `*.service.feature`

**Target Platform**: the CMS API (`cl-cms-express-api`), `POST /api/mcp`

**Project Type**: web service

**Performance Goals**: none new; a path change reads the document once more than a whole-document update; a 1 MB create
and 15 reads finish within a minute on Postgres in the test

**Constraints**: results equal REST for the same input, apart from the slice fields and the left-out data (P2, P3); the
MCP core imports no feature (spec 021); `/api/mcp` takes 8 MB bodies

**Scale/Scope**: 9 tools; 47 registered in all (23 for an `upload` token)

## Constitution Check

| Principle | Status |
|---|---|
| I. Feature-driven | PASS. The tools live in the apps feature's own `mcp/` folder and are exported from its `index.ts`; the core imports none of it (its architecture scenario). The shared pointer helper has no feature imports |
| II. Strict types | PASS. No `any`; every input and output is a Zod schema; outputs are checked by the registry before they leave; `exactOptionalPropertyTypes` kept with conditional spreads |
| III. BDD, test-first | PASS. Each tool has `@tool:` scenarios (mock and Postgres); the pointer helper and the slice have unit scenarios; the guards, the 1 MB round trip and the config have scenarios. Each piece's main checks were seen to fail on a deliberate break |
| IV. Validated boundaries | PASS. Strict Zod inputs built from `apps.validation.ts` (`data` as a record: REST's custom check can't be described as JSON Schema); the service still checks every document; errors are the registry's tool errors |
| V. Typed persistence | PASS. No schema change |
| VI. Green build | See tasks.md T002 for the gates |
| VII. Simplicity | PASS. A factory with explicit deps; no module-level state; no new dependency; the core unchanged |
| VIII. Atomic commits | DEVIATION for T002 (Complexity Tracking); every other task is one commit |

## Project Structure

### Documentation (this feature)

```text
specs/037-gameplay-data-mcp-tools/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/gameplay-data-mcp-tools-contract.md
├── tasks.md
└── checklists/requirements.md
```

### Source Code

```text
src/shared/json-pointer.ts                   # parsePointer, getAt, replaceAt, childPointer, isJsonPointer (PIN P7)
src/shared/__tests__/json-pointer.service.feature (+ .steps.ts)

src/features/apps/mcp/
├── apps.tools.ts           # appsTools({ apps, versions, maxResultBytes }): 9 tools; refused() (next steps, PIN P11)
├── apps.tool-schemas.ts    # inputs from apps.validation.ts; REST's outputs; the slice shape
└── apps.slice.ts           # sliceOf (limit, outline, hint; PIN P2), replacedIn (PIN P5), jsonBytes
src/features/apps/index.ts  # AppsModule hands out service and versions (PIN P9); exports appsTools

src/features/mcp/mcp.config.ts     # McpConfig.maxResultBytes; DEFAULT_MAX_RESULT_BYTES (exported from the core)
src/config/env.ts, app-options.ts  # MCP_MAX_RESULT_BYTES
src/app.ts                         # mcp.register(appsTools({ apps: apps.service, versions: apps.versions, ... }))
env.README.md, .env.example        # MCP_MAX_RESULT_BYTES
docs/mcp-tools.md                  # "Gameplay data" section (9 entries), conventions, error codes, ticket line
docs/claude-connector.md           # the tool families

src/features/apps/__tests__/
├── apps.mcp.feature              # the reads, the slices, the outline (+ .mcp.api.steps.ts)
├── apps.write.mcp.feature        # the edits, refusals, permissions (+ .mcp.api.steps.ts)
├── apps.large.mcp.feature        # the 1 MB round trip over HTTP (+ .mcp.api.steps.ts, its own steps)
├── apps.slice.service.feature    # sliceOf and replacedIn (+ .steps.ts)
└── apps.tools.guard.service.feature  # no admin method called (+ .steps.ts)
src/features/mcp/__tests__/mcp.contract.feature   # no app or schema management tool
src/config/__tests__/              # app-options and env scenarios for MCP_MAX_RESULT_BYTES
test/support/mcp-steps.ts          # REST-document slices and sizes, outlines, remembered documents, REST lists,
                                   # statuses and errors, the public document
test/support/mcp-write-samples.ts  # five write samples (a document of its own)
```

## Design

### Wiring (`buildCms`)

`appsModule` builds its schema versions service and apps service once, mounts the routes on them, and now hands both
out. `buildCms` registers `appsTools({ apps: apps.service, versions: apps.versions, maxResultBytes })`, the limit from
`McpConfig.maxResultBytes` (default `DEFAULT_MAX_RESULT_BYTES`). One service for REST and MCP keeps one validator cache
and one write path (the previous release's adopt step included).

### Reading a document

`app_contents_get` calls `getContent` (the version shown for `schemaRevision`, else the served one, else the newest
live, else the stored document), then `sliceOf(data, path, limit)`: the value at the pointer, whole if its compact JSON
fits, else an outline of its children. `app_contents_prepare_version` slices its copy the same way, naming itself in the
hint.

### Changing one value

`app_contents_update` with `path` calls `getContent` for the same `schemaRevision`, `replacedIn(data, path, value)` (only
the containers on the way are copied; a missing value is `NOT_FOUND`), then `updateContent` with the whole document and
`basedOnVersionId` set to the shown version. Everything after is REST's PATCH: the schema check, the reference
resolution, one new version.

### Refusals

`refused(call, notFound)` wraps each service call: `NotFoundError` gets the list tool to call, `ConflictError` (a name
taken) and `CONTENT_VERSION_MISSING` their own next steps, and an `AppError` with status 422 becomes an `AppError` 400
`VALIDATION_ERROR` with the same message and details, plus a next step per code (PIN P11). The core maps the rest as
before.

## Gaps to close before merge

None in the code against this constitution. Open tasks (tasks.md): the independent QA verification (T003) and, from the
shared `curiouslearning/claude` template's workflow, a security review of the branch diff (T004).

## Known limitations (not requirements of this spec)

The contract's [section 8](contracts/gameplay-data-mcp-tools-contract.md#8-known-limitations-not-requirements).

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected because |
|---|---|---|
| T002 is one commit for the whole implementation (Principle VIII) | The code was built first, piece by piece with the product owner, to find out what this spec should say; the spec was written from it afterwards (as CLT-129, CLT-130 and CLT-159 did). Splitting it now into task commits would re-create history that never happened, and several files (`apps.tools.ts`, `docs/mcp-tools.md`, the test support) belong to more than one piece | Rebuilding task by task from the spec would redo working code for no change in behaviour |
