# Implementation Plan: v2 reading contract for the parent app team

**Branch**: `feature/087-parent-app-contract` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/087-parent-app-contract/spec.md` (GitHub issue #87)

## Summary

Add a third document, `parent-app-contract`, to the developer spec catalogue (`src/features/developer-spec`), written
in `docs/game-developer-spec/parent-app-contract.md` from the v2 format, generator, revisions and pack-extraction code.
Commit sample files under `docs/game-developer-spec/parent-app-samples/` (bucket layout) generated from the repository
fixtures by the real pipeline: `backfillPacks` (spec 034, which runs spec 028's `extractPack` and `storePackIcon`) and
a Publish through `POST /api/revisions`. A new Gherkin scenario file regenerates them on every `npm test` and fails on
any difference, and checks the samples embedded in the page. The main spec points to the new document (2.0 → 2.1).
No route, no table, no migration, no dependency, no change to the published format.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Node.js 22

**Primary Dependencies**: Express 5, Zod, jest-cucumber, supertest (all existing)

**Storage**: Markdown and JSON files in `docs/game-developer-spec/` (the `Dockerfile` already copies the folder)

**Testing**: Jest + jest-cucumber: developer-spec service, API and MCP scenarios (lists updated), a new samples
scenario file using the test app (mock repositories, in-memory content store)

**Target Platform**: Linux container (Cloud Run)

**Project Type**: Web service (REST API + MCP)

**Performance Goals**: none new (documents served from memory)

**Constraints**: the new document stays below half the default MCP result limit (existing scenario); samples compared
as parsed JSON (the CMS writes compact JSON, the samples are pretty-printed)

**Scale/Scope**: one document (~20 KB), 7 sample files, one catalogue entry

## Constitution Check

| Principle | Check |
|---|---|
| I. Feature-driven architecture | Only `developer-spec` changes in `src/`. The samples test imports `@/features/content-items` (index export `backfillPacks`) and test support, which the architecture test allows. |
| II. Strict type safety | No new types beyond test helpers; no `any`. |
| III. BDD, test-first | Scenarios first (lists of three documents, the samples drift, embedded samples), seen failing, then the files. |
| IV. Validated boundaries | Unchanged: the new id passes the existing id schema. |
| V. Typed persistence | Not applicable: no database. |
| VI. Green build gate | Fast mode (the user asked): typecheck, lint, touched tests per commit; full typecheck, lint and `test:coverage` at the end; `test:db` not run here (no Postgres). |
| VII. Simplicity | No new route for samples (embedded in the page); no new dependency; regeneration is an env flag on the same test. |
| VIII. Atomic task commits | One commit per task, scenarios with their files. |

Result: pass, no violation.

## Project Structure

### Documentation (this feature)

```text
specs/087-parent-app-contract/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/parent-app-contract.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
docs/game-developer-spec/
├── game-developer-spec.md          # 2.1: companion line + 11.8 point to the contract
├── parent-app-contract.md          # NEW: the reading contract, v1.0
└── parent-app-samples/             # NEW: samples at their bucket paths
    └── static/
        ├── v2/index.json
        ├── v2/languages/en.json
        └── packs/<engine|core|lang id>/manifest.json (+ the core pack's one file)
src/features/developer-spec/
├── developer-spec.documents.ts     # catalogue: third entry
├── mcp/developer-spec.tools.ts     # input description names the new id
└── __tests__/
    ├── developer-spec.service.feature / .api.feature / .mcp.feature  # three documents
    ├── developer-spec.samples.feature   # NEW
    └── developer-spec.samples.steps.ts  # NEW: pipeline → compare (or rewrite with UPDATE_PARENT_APP_SAMPLES=1)
docs/mcp-tools.md                    # developer_spec_get: the new id
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md   # living documents (UISPEC unchanged)
```

**Structure Decision**: extend the existing `developer-spec` feature through its catalogue, as spec 038 designed it.

## Complexity Tracking

No violations.
