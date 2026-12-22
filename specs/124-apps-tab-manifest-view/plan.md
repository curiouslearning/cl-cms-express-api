# Implementation Plan: The Apps tab and the language app tools are views of the manifest (API)

**Branch**: `124-apps-tab-manifest-view` | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md) | **Issue**: #124

## Summary

Keep the Apps tab routes and the `language_apps_*` tools as they are (editable, writing the language manifest) and
finish #121's change-over: the overrides service stops writing `language_app_overrides` (no dual write, no
`keepOrder`, no `previousList`), a re-added game takes its default title, the games not in the manifest are described
without the old rows, and the builder always reads the manifests. No schema change, no migration.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. No new dependency.
Storage: the `game_manifests` and `game_manifest_entries` tables (#121); `language_app_overrides` stays, unwritten.

## Constitution Check

- I (feature-driven): changes stay in `src/features/language-apps` and the wiring in `src/app.ts`; the manifest is
  still reached through the `LanguageManifestPort`. Pass.
- II (types): the port and deps lose fields; no `any`. Pass.
- III (tests first): each task writes or rewrites its scenarios first and sees them fail; removed code takes its tests
  in the same commit (the override-row scenarios, `game-manifests.expand.db.feature`, the builder's automatic mode).
  Pass.
- IV (boundaries): the routes' schemas are unchanged. Pass.
- V (persistence): no schema change; the table is kept because the previous image reads it (expand/contract). Pass.
- VII (simplicity): code is removed, nothing is added. Pass.
- VIII (commits): one commit per task, fast mode. Pass.

## Design

### Overrides service (`language-apps.overrides.ts`)

- `LanguageAppOverridesDeps = { builder, languageExists, manifest: LanguageManifestPort }`; `LanguageManifestPort =
  { change }`. `repository`, `now`, `previousList`, `keepOrder`, `nextOverride`, `isDefaultOverride` go.
- `requireKnownApp`: language, then the app must be in the built list (else 404 `Language <code> has no app <key>`).
- State, title, order and reset only call `manifest.change` with the edits #121 wrote; a game added back gets
  `title: null`. Each write answers `builder.build(code)` (reset still answers nothing: 204).

### List (`language-apps.assemble.ts`)

- `assemblePublishedApps` describes the games not in the manifest with `assembleLanguageApps({ ...inputs, overrides:
  [] }, code)`: default title, order null, sorted by title then key.

### Builder (`language-apps.builder.ts`)

- `manifests` becomes required; `buildAll` always loads inputs and published manifests and calls
  `assemblePublishedApps`. `assembleLanguageApps` stays exported for the change-over (`game-manifests.adopt.ts`).

### Wiring (`src/app.ts`)

- `previousImageApps` goes; `languageAppsDeps = { builder: languageApps, languageExists, manifest: { change } }`.

### Contracts

- REST (`docs/openapi.yaml`): same operations and schemas; descriptions of the state and reset operations and the
  list's `order` say that a game added back has its default title and that nothing but the manifest is written.
- MCP: same tools, inputs, output schema and annotations; `language_apps_set_state`'s description no longer says
  "keeps its saved title"; `docs/mcp-tools.md` follows.

## Project Structure

```text
specs/124-apps-tab-manifest-view/   spec.md, plan.md, research.md, tasks.md, checklists/requirements.md
src/features/language-apps/         overrides service, assemble, builder, tools, their tests
src/features/game-manifests/__tests__/game-manifests.expand.db.*   removed (T001)
src/features/content-items/__tests__/content-items.uploads.service.steps.ts   builder with its manifests port (T003)
src/app.ts                          wiring
test/support/api-steps.ts, mcp-steps.ts   the language manifest steps replace the override-row steps
docs/openapi.yaml, docs/mcp-tools.md, docs/specs/{PRD,DEVSPEC,TESTSPEC}.md + fragments
```

UISPEC unchanged (web screens are the web repository's).

## Complexity Tracking

None.
