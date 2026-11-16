# Implementation Plan: v2 device file format

**Branch**: `feature/CLT-202-v2-format` | **Date**: 2026-11-16 | **Spec**: [spec.md](spec.md) | **Jira**: CLT-202

## Summary

A pure module, `src/features/v2-format/`, that defines the v2 device files: JSON Schema files (index, language file,
pack manifest), hand-written TypeScript types with a drift test against the schemas, checked-in examples, a validator
(Ajv 2020, already a dependency) that adds two writer-only checks (language order, app id), and the one module of
bucket path rules. No I/O, no routes, no tables.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js >= 22, ES modules
**Primary Dependencies**: Ajv 8 (`ajv/dist/2020.js`, existing); no new dependency
**Storage**: N/A (JSON files checked into the repo)
**Testing**: Jest + jest-cucumber Gherkin scenarios (`*.steps.ts`)
**Target Platform**: the API (later the publisher); the Expo app copies the schema and examples later
**Project Type**: web service (module inside it)
**Constraints**: no Docker or database needed by any scenario of this feature

## Constitution Check

- I. Feature-Driven: one folder `src/features/v2-format/` with `index.ts` as the public API. Nothing imports another
  feature. PASS.
- II. Strict types: no `any`; types single-sourced in `v2-format.types.ts`, enums from `as const` arrays, drift test
  against the schema. PASS.
- III. BDD/test-first: Gherkin scenarios per task, written first and seen red. Only service-level style scenarios: no
  API or repository exists (Complexity Tracking). PASS with justification.
- IV. Validated boundaries: the validator is the boundary for the files; no HTTP input. PASS.
- V. Persistence: no tables. N/A.
- VI. Green build: typecheck, lint and tests at each commit. PASS.
- VII. Simplicity: reuses Ajv; `createV2Validator()` factory (no module-level compiled state). PASS.
- VIII. Atomic commits: four tasks, one commit each. PASS.

## Project Structure

```text
specs/026-v2-format/  spec.md plan.md research.md data-model.md quickstart.md contracts/v2-format.md tasks.md checklists/

src/features/v2-format/
  index.ts                       # public API: types, enums, paths, createV2Validator
  v2-format.types.ts             # V2Index, V2IndexLanguage, V2LanguageFile, V2App, V2Icon, V2Pack, PackManifest, PackFile
  v2-format.paths.ts             # indexPath, languagePath, packManifestPath, packFilePath, iconPath, appKey, appId
  v2-format.validate.ts          # createV2Validator(): index, languageFile, packManifest -> { valid } | { valid:false, issues }
  schema/index.schema.json
  schema/language.schema.json
  schema/pack-manifest.schema.json
  examples/index.json
  examples/languages/spanish.json       # two-tier (ftm) + three-tier book (crwp:my-family)
  examples/languages/arabic.json        # RTL language
  examples/packs/manifest.json          # a pack manifest
  __tests__/v2-format.paths.feature / .steps.ts
  __tests__/v2-format.schema.feature / .steps.ts
  __tests__/v2-format.writer.feature / .steps.ts
  __tests__/v2-format.drift.feature / .steps.ts
```

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected |
| --- | --- | --- |
| No `*.api.feature` / `*.repository.feature` (Principle III) | The feature has no route and no repository; it is a format definition and pure functions | Adding a route only to test it would be YAGNI (VII) |
| A feature folder without a `*Module(deps)` router | `index.ts` re-exports the public API; there is nothing to mount | Putting it in `src/shared/` would put business rules in shared code (Principle I) |
