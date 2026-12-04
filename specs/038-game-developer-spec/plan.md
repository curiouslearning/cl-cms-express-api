# Implementation Plan: Game developer spec, served publicly and through MCP

**Branch**: `feature/038-game-developer-spec` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/038-game-developer-spec/spec.md` (CLT-131, roadmap Stage 1 · F27)

## Summary

Move the game developer spec into this repository as two Markdown documents under `docs/game-developer-spec/` (the main
spec v2.0 and the asset requirements reference v1.0), rewritten for AI readers with a short human orientation and
updated for Manifest v2 and the Stage 1 features. A new `developer-spec` feature reads them once at start-up (fixed
list of ids in code, header parsed and checked), serves them publicly at `GET /api/public/developer-spec` (the index)
and `GET /api/public/developer-spec/{id}` (Markdown), and registers one MCP read tool, `developer_spec_get`, which
returns a document with its version and absolute public URL. No database, no migration, no new dependency.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node.js 22

**Primary Dependencies**: Express 5, Zod, `@modelcontextprotocol/sdk` (existing registry in `src/features/mcp`)

**Storage**: Markdown files in the repository (`docs/game-developer-spec/`), read with `node:fs` at start-up; copied
into the production image by the `Dockerfile` (as `drizzle/` is)

**Testing**: Jest + jest-cucumber Gherkin: service scenarios (loader), API scenarios (public routes), MCP scenarios
(`@tool:developer_spec_get`), the OpenAPI contract test, the MCP contract test

**Target Platform**: Linux container (Cloud Run), `npm start` locally

**Project Type**: Web service (REST API + MCP)

**Performance Goals**: Documents are served from memory; no measurable cost

**Constraints**: Each document stays below `MCP_MAX_RESULT_BYTES` (default 262,144 bytes) so the tool never cuts it;
the public route sets `Cache-Control: no-cache` (revalidate with the ETag) and is readable from any origin

**Scale/Scope**: Two documents of about 40–70 KB each; one feature folder; one mount; one tool

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check |
|---|---|
| I. Feature-driven architecture | New folder `src/features/developer-spec/` with `index.ts` as its composition root; `src/app.ts` imports only the index; the feature imports `@/features/mcp` index only (as every tool module does). |
| II. Strict type safety | Types from Zod (`z.infer`) for the id parameter and the header; no `any`. No persisted data (no ORM types needed). |
| III. BDD, test-first | Scenarios written first and seen failing for each task (loader, routes, tool, docs). |
| IV. Validated boundaries | The `:id` path parameter and the tool input are Zod-parsed; unknown → `NotFoundError` (404 / `NOT_FOUND`), malformed → 400 / `VALIDATION`; nothing internal leaks. |
| V. Typed persistence via ORM | Not applicable: no database. |
| VI. Green build gate | `npm start` must find `docs/game-developer-spec/` (cwd-relative like `drizzle/`); the `Dockerfile` copies it. Fast mode for this ticket: typecheck, lint on changed files, targeted tests; full suite and `test:db` in CI. |
| VII. Simplicity | No markdown renderer, no resource capability, no storage layer, no repository interface (nothing to swap). |
| VIII. Atomic task commits | One commit per task, scenarios with the code. |

Result: pass, no violation to justify.

## Project Structure

### Documentation (this feature)

```text
specs/038-game-developer-spec/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/developer-spec-contract.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
docs/game-developer-spec/
├── game-developer-spec.md        # main spec v2.0 (orientation + AI spec + data contract + upload/delivery)
└── asset-requirements.md         # asset-requirements.json reference v1.0
src/features/developer-spec/
├── index.ts                      # developerSpecModule, developerSpecTools, loadDeveloperSpec, DEVELOPER_SPEC_PATH
├── developer-spec.documents.ts   # the fixed catalogue, the header parser, the loader (fail fast)
├── developer-spec.routes.ts      # GET / (index JSON), GET /:id (text/markdown)
├── developer-spec.validation.ts  # id schema
├── developer-spec.types.ts       # DeveloperSpecDocument, DeveloperSpecSummary
├── mcp/developer-spec.tools.ts   # developer_spec_get
└── __tests__/
    ├── developer-spec.service.feature / .steps.ts   # loader: catalogue, headers, fail-fast, sizes
    ├── developer-spec.api.feature / .steps.ts       # public REST
    └── developer-spec.mcp.feature / .mcp.api.steps.ts # the tool
src/app.ts                        # load once in buildCms, mount public, register tool (additive)
docs/openapi.yaml                 # two operations (security: [])
docs/mcp-tools.md                 # catalogue entry; "MCP resources are CLT-131" line updated
Dockerfile                        # COPY docs/game-developer-spec
```

**Structure Decision**: single web-service project, one new feature folder following `CLAUDE.md` "Adding a feature"
minus the persistence files (no repository, schema, fixtures or migration).

## Complexity Tracking

No violations.
