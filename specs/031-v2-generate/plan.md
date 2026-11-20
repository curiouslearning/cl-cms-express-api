# Implementation Plan: Generate the v2 files (pure function)

**Branch**: `feature/031-v2-generate` | **Date**: 2026-11-20 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-207](https://curiouslearning.atlassian.net/browse/CLT-207)

**Input**: Feature specification from `specs/031-v2-generate/spec.md`. The plan follows the recommended answers to the
open questions Q1 to Q4; [research.md](research.md) says what changes for each other answer.

## Summary

Add `generateV2Files(snapshot, validator?)` in a new, route-less feature folder `src/features/v2-publish/`. It takes a
plain snapshot (`revision`, `publishedAt`, and per language: seven language fields plus the spec 029
`LanguageAppList`) and returns an ordered `ReadonlyMap<bucketPath, compactJsonText>`: one
`static/v2/languages/<code>.json` per `active` language with at least one visible app, then `static/v2/index.json`.
It keeps the builder's visible apps in the builder's order, maps fields to the spec 026 types with object literals in a
fixed key order, sorts the index by `englishName` then `code`, validates every file with `createV2Validator()` and
throws a `V2GenerateError { file, issues }` on any failure. No repository, clock, network, route or `app.ts` wiring.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22, ES modules

**Primary Dependencies**: none new. Uses `@/features/v2-format` (types, `indexPath`, `languagePath`,
`createV2Validator`, `SCHEMA_VERSION`, `V2Issue`), `@/features/language-apps` (`LanguageAppList`, `LanguageApp`;
`assembleLanguageApps` in one test), `@/features/languages` (`Language` type).

**Storage**: N/A (pure function; T7 writes the bucket)

**Testing**: Jest + jest-cucumber (Gherkin `.feature` + `*.steps.ts`), `npm run test:coverage` ≥ 80%

**Target Platform**: the API server process (called by T7 publish and T19 preview)

**Project Type**: web service (in-process library feature, no HTTP surface)

**Performance Goals**: one call per publish/preview; tens of languages, tens of apps each; one Ajv compile per call at
most (callers may pass a compiled validator)

**Constraints**: deterministic, byte-identical output; never returns an invalid file; no I/O

**Scale/Scope**: ~200 lines of source, 3 Gherkin features

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check |
| --- | --- |
| I. Feature-driven | New folder `src/features/v2-publish/` with `index.ts` as its only public surface. Imports other features only through their `index.ts` (`v2-format`, `language-apps`, `languages`). Edits `language-apps.live-version.ts` only to add the folder to the guard list (spec 029 hand-off). ✅ |
| II. Strict types | Input types are `Pick<Language, …>` and `LanguageAppList` (no duplicated shapes); output types are the spec 026 `V2Index` / `V2LanguageFile`. Nullable builder fields are narrowed with explicit checks, no `!`. ✅ |
| III. BDD, test-first | Three `.feature` files written first (red), then the code. No `api.feature` / `repository.feature`: there is no HTTP surface and no repository (see Complexity Tracking). ✅ with recorded deviation |
| IV. Validated boundaries | The output is validated with the spec 026 JSON Schemas before it is returned. The function is not an HTTP boundary; errors are a plain `Error` subclass, T7 maps them to an HTTP status. ✅ |
| V. Persistence | No tables, no repository, no migration. ✅ |
| VI. Green build | typecheck, lint, test:coverage at every task commit. ✅ |
| VII. Simplicity | One function, explicit validator parameter, no new dependency, no module state. ✅ |
| VIII. Atomic commits | 3 tasks, each green on its own (see tasks.md). ✅ |

Re-check after design: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/031-v2-generate/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── v2-generate.md
├── checklists/
│   └── requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/features/v2-publish/                       # NEW (Q1); T7 (CLT-209) adds publish service, revisions, writes
  index.ts                                     # exports generateV2Files, V2GenerateError, types
  v2-publish.types.ts                          # V2Snapshot, V2SnapshotLanguage, V2SnapshotLanguageFields, V2Files
  v2-publish.errors.ts                         # V2GenerateError { file, issues }
  v2-publish.generate.ts                       # generateV2Files(snapshot, validator = createV2Validator())
  __tests__/
    v2-publish.generate.feature                # US1: selection, mapping, order, revision (AC2-5, 8-11)
    v2-publish.generate.steps.ts
    v2-publish.errors.feature                  # US2: schema failures and broken snapshots (AC6)
    v2-publish.errors.steps.ts
    v2-publish.determinism.feature             # US3: same input same bytes; golden vs spec 026 examples (AC7)
    v2-publish.determinism.steps.ts
    v2-publish.snapshot.ts                     # test helper: builds LanguageApp / snapshot objects from table rows

src/features/language-apps/language-apps.live-version.ts            # + 'src/features/v2-publish' in the guard list
src/features/language-apps/__tests__/language-apps.live-version.feature  # + the guarded folders include it
```

**Structure Decision**: a new feature folder (Q1, research R1). The test helper `v2-publish.snapshot.ts` is not a
`*.steps.ts` file, so Jest does not run it on its own; the three step files import it.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| No `v2-publish.api.feature` or `v2-publish.repository.feature` (constitution III) | The feature has no route and no repository in this ticket; T7 adds them with its service. | Adding a route now would be T7's work (YAGNI); spec 026 and 029 took the same deviation. |
| The generator reads the language status by destructuring (research R10) | The spec 029 live-version guard flags any `.status` text, including a language's. | Weakening or rewriting the guard is out of scope; destructuring is the normal mapping style and the guard still catches pack status reads. |

## Phase 0 / Phase 1 outputs

- [research.md](research.md): R1 to R11.
- [data-model.md](data-model.md), [contracts/v2-generate.md](contracts/v2-generate.md), [quickstart.md](quickstart.md).

## Hand-offs

- **T7 (CLT-209)**: loads languages (`languages.findAll()`) and the app-list inputs once
  (`loadLanguageAppsInputs(deps)` with no codes), assembles each language, builds the snapshot with the next revision
  and `clock().toISOString()`, calls `generateV2Files(snapshot, validator)` with a validator compiled once, refuses an
  index with no languages, and writes the map (language files first, `index.json` last). It catches
  `V2GenerateError` and reports `file` and `issues` to the editor.
- **T19 (preview)**: calls the same function with the same kind of snapshot.
- **Jira (if Q2/Q3 accepted)**: AC8 reworded to "All files share the same `revision`; `index.json` carries
  `publishedAt`"; AC9 gets "(slugs need no encoding)".
- **Follow-up (if Q4 accepted)**: a small ticket to require a native name before a language can be activated
  (languages feature + cl-cms-app form).
- **cl-cms-app**: nothing; no API change.
