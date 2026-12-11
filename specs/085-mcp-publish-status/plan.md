# Implementation Plan: MCP read-only publish status

**Branch**: `085-mcp-publish-status` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/085-mcp-publish-status/spec.md` (issue #85)

## Summary

Add one read tool, `revisions_get_status`, in a new `mcp/` folder of the `revisions` feature. It calls the revisions
service the `/api/revisions` routes use (`status`, `preview`, `get`) and two ports wired in `src/app.ts`
(`personOf(email)` from the users repository, `languageExists(code)` from the languages repository). It answers the
live revision and the running publish (people as `{ userId, role, active }`), each language's live entry and pending
change, the preview's summary and problems, optionally narrowed to one language. No table, no route, no write.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js >= 22, ES modules

**Primary Dependencies**: Express 5, Zod 4, `@modelcontextprotocol/sdk` (through the `mcp` feature's registry); no new
dependency

**Storage**: none new (reads the `revisions`, `users` and `languages` repositories through the service and ports)

**Testing**: Jest + jest-cucumber; MCP scenarios through the app's registry (`bindMcpFeature`), REST parity steps

**Target Platform**: Linux container (Cloud Run), same as the API

**Project Type**: web service (REST + MCP)

**Performance Goals**: one call = one `status`, one `preview` (the same work as `GET /api/revisions/preview`) and at
most one stored revision read

**Constraints**: read-only; no email in the output; result narrowed by `language` when given

**Scale/Scope**: tens of languages, tens of apps each; one tool, ~250 lines with its schemas

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Status |
|---|---|---|
| I. Feature-driven | Tool lives in `src/features/revisions/mcp/`; other features reached through ports wired in `src/app.ts`; imports only public indexes (`@/features/mcp`, `@/features/languages`) | Pass |
| II. Strict types | Output types are the Zod schemas; service types reused; no `any` | Pass |
| III. BDD, test-first | `revisions.mcp.feature` (tagged `@tool:revisions_get_status`) written first and seen red | Pass |
| IV. Validated boundaries | Input parsed by the registry with a strict Zod schema; errors are `AppError`s mapped by the registry | Pass |
| V. Typed persistence | No schema change, no migration | Pass (n/a) |
| VI. Green build | Fast mode per commit (user's instruction); full `typecheck`, `lint`, `test:coverage` at branch end; `test:db` not runnable here (no Postgres), must run before merge | Pass with the fast-mode exception |
| VII. Simplicity | One tool, one module function, two small ports; the service is reused, not copied | Pass |
| VIII. Atomic commits | Tasks sized one commit each; document tasks last | Pass |

Post-design re-check: unchanged, all pass.

## Project Structure

### Documentation (this feature)

```text
specs/085-mcp-publish-status/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/revisions_get_status.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/features/revisions/
├── index.ts                               # + export revisionsTools, RevisionsToolsDeps
├── mcp/
│   ├── revisions.tool-schemas.ts          # input and output Zod schemas
│   └── revisions.tools.ts                 # revisionsTools(deps): ToolModule
└── __tests__/
    ├── revisions.mcp.feature              # @tool:revisions_get_status scenarios
    └── revisions.mcp.api.steps.ts         # bindMcpFeature(__dirname, 'revisions.mcp.feature')
src/app.ts                                 # revisions deps hoisted, tool registered, ports wired
docs/mcp-tools.md                          # catalogue entry (with the tool, the contract test needs it)
docs/specs/DEVSPEC.md, PRD.md, TESTSPEC.md # living documents
```

**Structure Decision**: the established per-feature `mcp/` folder (as `language-apps`, `requirements`).

## Complexity Tracking

No violations.
