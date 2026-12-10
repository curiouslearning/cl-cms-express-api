# Implementation Plan: UI text in the language library

**Branch**: `issue-43` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/043-ui-text/spec.md` (Git Issue #43, F4)

## Summary

UI text joins the library feature (`src/features/library/`) as a sixth asset type, `ui_text`, with its own table
(`ui_texts`, migration `0033_ui_texts`) and the shared library registry, so stable keys, snapshots, usages and
recordings work as for syllables and sentences. A UI text service adds what the other types don't have: the import of
the app's English file (preview, then one all-or-nothing import), translations checked against their English
(placeholders), the review state worked out from the English each translation was made from, approval from a
signed-in session, the audit and the export. The routes reuse the text asset router, with UI text's own routes
declared first. The MCP library tools take `ui_text` through an adapter, a new read tool lists what a language still
needs, and the bulk write applies the same rules itself. The five game types are named apart (`GAME_ASSET_TYPES`) so
UI text never reaches the published language file or game requirements.

## Technical Context

**Language/Version**: TypeScript 6 (strict), Node 22

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM, `@modelcontextprotocol/sdk` (existing); no new dependency

**Storage**: PostgreSQL 16: new table `ui_texts`; rows in `library_assets` (type `ui_text`); recordings in the object
store under `ui-texts/<id>/audio.<ext>`

**Testing**: Jest with `jest-cucumber`: API scenarios on the mocks (`npm test`) and on Postgres (`npm run test:db`),
repository contract scenarios on both, service scenarios with fakes, the MCP contract and the OpenAPI contract test

**Target Platform**: the CMS API container (Linux)

**Project Type**: web service (REST and MCP)

**Performance Goals**: one language (139 strings) in one import and in one MCP bulk write (500 items a call)

**Constraints**: expand/contract migrations (the table only adds); no change to published files

**Scale/Scope**: 139 English strings today, a handful of languages; at most 2,000 strings per import

## Constitution Check

| Principle | Check |
|---|---|
| I. Feature-driven architecture | UI text lives in the existing `library` feature: its schema, repository, service, routes and MCP adapter. Other features see it only through `index.ts` (the module's `uiTexts` router and services) and the shared registry types. `app.ts` wires the import's unit of work, the registry writer and the language list. ✅ |
| II. Strict types | Public types in `library.types.ts` (`UiText`, `UiTextState`, `UiTextAudit`, `UiTextExport`, `UiTextImport`, `UiTextsToTranslate`); input types from `z.infer`; `GameAssetType` narrows the published file, language assets and requirements to the five game types at compile time. ✅ |
| III. BDD, test-first | API scenarios: `library.uitexts.api.feature` (import, strings, translations, access), `library.uitexts.review.api.feature` (review, audit, export), `library.uitexts.mcp.feature` (MCP), plus `rollback.db.feature` for the migration. Repository contract (`library.uitexts.repository.feature`, mock and Postgres) and service scenarios (`library.uitexts.service.feature`, fakes) are added in T002 and T003. Red is seen for each task's new scenarios against the tree before it. ⚠️ see Complexity Tracking |
| IV. Validated boundaries | Body, params and query parsed with Zod (`importUiTextsSchema`, `createUiTextSchema`, `updateUiTextSchema`, `idParamsSchema`, `languageQuerySchema`); refusals are `ValidationError` (400), `ConflictError` / `DuplicateError` (409), `NotFoundError` (404), `ReferencedError`; 403 from the auth middleware. ✅ |
| V. Typed persistence | `uiTextsTable` in `library.schema.ts`, re-exported by `src/shared/db/schema.ts`; generated migration `0033_ui_texts` with its down file and `-- guard: table ui_texts`; mock and Postgres repositories; expand only (a new table). ✅ |
| VI. Green build gate | Full gates at every task commit: typecheck, lint, `test:coverage`, `test:db`. No fast mode. Docs-only commits (the spec folder and `docs/specs/`) do not re-run them: no test reads those files (Bernhard's yes, 2026-12-10). ✅ |
| VII. Simplicity | Reuses the text asset repository, router, media and registry; the review state is computed from two columns, not stored; no new dependency. ✅ |
| VIII. Atomic task commits | Four code tasks, each one commit with its tests and `[X]`; three living-document tasks (the UISPEC is unchanged), each its own commit. ✅ |

Post-design re-check: unchanged, apart from the order note below.

## Project Structure

### Documentation (this feature)

```text
specs/043-ui-text/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── ui-text-api.md
├── checklists/
│   └── requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
drizzle/0033_ui_texts.sql, drizzle/down/0033_ui_texts.sql, drizzle/meta/   migration (T002)
src/shared/data/asset-registry.ts      GAME_ASSET_TYPES, ASSET_TYPES with ui_text, RegistryEntry.keyText (T001, T002)
src/shared/data/fingerprint.ts         uiTextContentFingerprint (T002)
src/features/library/
├── library.schema.ts                  uiTextsTable (T002)
├── library.repository.ts, library.registry.ts, library.textassets.{mock,postgres}.ts   UI text store (T002)
├── library.facts.ts, library.sources.ts, library.source.ts, library.read.service.ts   registry facts, reads, counts (T002)
├── library.media.ts                   ui-texts prefix (T002)
├── library.uitexts.service.ts         import, rules, review, audit, export, drafting read (T003, T004)
├── library.uitexts.routes.ts          import, approval, audit, export (T003)
├── library.textassets.routes.ts       `before` hook for a type's own routes (T003)
├── library.validation.ts, library.types.ts, index.ts   (T003)
└── mcp/                               ui_text adapter, drafting read tool, upsert check (T004)
src/features/language-assets/, src/features/requirements/, src/features/v2-format/   game types only (T001)
src/app.ts                             wiring and the /api/ui-texts mount (T002, T003, T004)
docs/openapi.yaml (T003), docs/mcp-tools.md (T004)
```

**Structure Decision**: no new feature folder. UI text is a language-library type, so it belongs to `library`, next
to syllables and sentences, whose repository, media and router it reuses.

## Complexity Tracking

| Item | Why | Simpler alternative rejected because |
|---|---|---|
| The code was built before this spec | Issue #43 was built with Bernhard in pieces (2026-12-09 and 2026-12-10), each tried in the running CMS, before the SDAD rules landed on `main` (`26051ef`, 2026-12-09 17:47). This spec, the plan and the tasks are written from that code, and the code is committed task by task after them. Red is shown per task by running its new scenarios against the tree of the task before. | Rebuilding from the spec would redo work Bernhard has already tried and accepted. |
| Repository and service scenarios added after the API ones | The pieces were tested through the API scenarios (which also run on Postgres in `test:db`). Principle III asks for the repository contract and service layers too, so T002 and T003 add them. | Leaving them out would rely on the API layer alone, against Principle III. |
| UI text has its own table and the shared registry | Its key is the app's key, not its text (11 English texts repeat), and it needs the English it was made from and the approval. | Reusing `sentences` would break its "one text per language" rule and mix two meanings. |
| The MCP bulk write repeats the placeholder and draft rules | `library_upsert_assets` writes rows in batches without the service (`writeAssets`), so the rules are applied there too, from the same functions (`placeholderProblem`, the English lookup). | Routing the bulk write through the service one row at a time would lose its single transaction and its dry-run plan. |
| The spec merged ahead of the code | This folder merged into `main` on its own on 2026-12-10, before the code. The code follows from the same branch, one commit per task with its `[X]` in tasks.md, on top of that merge. | Taking the spec back out of `main` to merge it again with the code would rewrite `main`. |
