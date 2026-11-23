# Implementation Plan: Language asset sets (API)

**Branch**: `clt-130` (from `main` at `5764f6a`) | **Date**: 2026-11-23 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-130](https://curiouslearning.atlassian.net/browse/CLT-130)

**Input**: [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-asset-sets-contract.md](contracts/language-asset-sets-contract.md). This plan describes the code
built for CLT-130 before the spec was written; tasks.md records it as delivered (T002) and lists what is left before
merge.

## Summary

A new feature folder, `src/features/language-assets/`, works out a language's asset set from the spec 029 app list
(visible apps only), CLT-129's check of each app (through a new internal port, `checkAssets`, that returns every rule's
matched items) and the library's "used by any app" list, all read from one copy of the language's library (`open` on
the library's read service). Sizes come from five new nullable columns, filled wherever a library file is stored. The
v2 format gains an optional `assets` field; Publish's snapshot loader works the set out for each language it publishes
and passes it to the pure generator, catching anything that goes wrong so Publish never fails because of it. No new
dependency.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js >= 22, ES modules

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM on `pg`, Ajv 2020 (the v2 schemas); nothing added

**Storage**: Postgres 16: `image_bytes` on `graphemes`, `audio_bytes` on `grapheme_sounds`, `words`, `syllables` and
`sentences` (migration `0028_library_file_sizes`, with its down file); the in-memory mocks for `npm test`

**Testing**: Jest + jest-cucumber (Gherkin) + supertest; `npm run test:db` on Postgres

**Target Platform**: the CMS API (`cl-cms-express-api`)

**Project Type**: web service

**Performance Goals**: one read of the language's library per set (route and Publish). FTM English: the route answers
in about 21 ms and a one-language Publish takes about 25 ms locally (before review finding #3: 48 ms and 49 ms, about
six library reads per language)

**Constraints**: the check informs only (CLT-129 D18); the generator stays pure and deterministic (CLT-207 AC7);
`schemaVersion` stays 2 (CLT-202 AC10)

**Scale/Scope**: one route; one migration; the set grows with a language's library (89 letters for FTM English)

## Constitution Check

| Principle | Status |
|---|---|
| I. Feature-driven | PASS. One new folder `src/features/language-assets/` with `languageAssetsModule(deps)` in `index.ts`. Cross-feature needs are ports wired in `app.ts`: the language, the app list builder, CLT-129's `checkAssets`, the library's `open`. Other features change only through their own files and public `index.ts` (requirements' `checkAssets`, library's `files` and `open`, v2-format's types, revisions' snapshot loader) |
| II. Strict types | PASS. No `any`; the route's param through Zod; the record types still come from the tables (the new columns join them); the v2 types match the schema (the drift test) |
| III. BDD, test-first | PASS. Service and API scenarios for the new feature; service scenarios for the port, the library's `open`, the snapshot loader and the generator; schema, writer and drift scenarios for the format; API scenarios for the stored sizes; the migration's head and guard in the database scenarios. Each piece's scenarios were seen to fail first |
| IV. Validated boundaries | PASS. The route's param is parsed with Zod; errors use the envelope (400, 401, 404) |
| V. Typed persistence | PASS. One generated migration, expand only (five nullable columns), with a down file that guards each column; round-tripped by `npm run test:db`. The previous image ignores the columns (Known limitation 2) |
| VI. Green build | See tasks.md T002 for the gates at the commit |
| VII. Simplicity | PASS. Factory functions with explicit deps; no new dependency; no module-level mutable state |
| VIII. Atomic commits | DEVIATION for T002 (Complexity Tracking); every other task is one commit |

## Project Structure

### Documentation (this feature)

```text
specs/033-language-asset-sets/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/language-asset-sets-contract.md   # identical in cl-cms-react-app specs/020
├── tasks.md
└── checklists/requirements.md
```

### Source Code

```text
src/features/language-assets/
├── index.ts                        # languageAssetsModule(deps) -> { router, forList }; public types
├── language-assets.types.ts        # LanguageAsset, SizeEstimate, RuleAssetCheck, AppCheckStatus, AppAssetCheck,
│                                   # LanguageAssetSet, LanguageAssets
├── language-assets.resolve.ts      # pure: crossCheck, estimateOf, resolveLanguageAssets
├── language-assets.service.ts      # createLanguageAssetsService: get (route), forList (Publish); OpenLibrary port
├── language-assets.routes.ts       # GET /:code/assets (mounted at /api/languages)
└── __tests__/                      # language-assets.service.feature, language-assets.api.feature (+ steps)

src/features/requirements/          # AssetCheck, CheckReader, LibraryItemsQuery (types); checkAssets (service, index)
src/features/library/               # library.read.service.ts: files, open, listFrom; library.source(s).ts: files;
                                    # library.media.ts: sizes; library.schema.ts: audio_bytes
src/features/phonics/               # phonics.schema.ts: image_bytes, audio_bytes; phonics.media.ts and
                                    # phonics.seed-ftm.ts: sizes; phonics.library-source.ts: files
src/features/v2-format/             # assets in the types, schema, writer checks and spanish example
src/features/v2-publish/            # V2SnapshotLanguage.assets; the generator writes and sorts it
src/features/revisions/             # the snapshot loader works the sets out and catches; PIN P1 at checkReferences
src/shared/data/file-bytes.ts       # FileBytes, totalFiles
src/app.ts                          # wiring; the second /api/languages mount
drizzle/0028_library_file_sizes.sql, drizzle/down/0028_library_file_sizes.sql, drizzle/meta/
docs/openapi.yaml, docs/language-asset-sets.md
```

## Design

### Ports (`LanguageAssetsDeps`, wired in `app.ts`)

| Port | Wired to |
|---|---|
| `language(code)` | `repos.languages.findByCode` |
| `apps.build(code)` | the spec 029 builder (shared with Publish) |
| `checkApp(scope, code, reader)` | `requirements.checkAssets` |
| `library.open(code)` | `library.services.read.open` |

### The set (`forList`)

Open the language's library once; check each visible app against that copy (an `AppError` becomes `check-failed`,
anything else is thrown); list the letters and words "used by any app" from the same copy; join the matched and
referenced keys, sort them, give each its size from the copy's files, and add the estimate. `get` adds the language's
existence (404) and `published` (the generator's own `isPublishableLanguage`).

### At Publish

`createV2SnapshotLoader({ languages, apps, assets: { forList, logger } })` calls `forList` only for languages that will
be published, one at a time. Any error leaves that language without `assets` and logs a warning; each `check-failed`
app is logged. The generator copies the set into the file in key order.

### Sizes

`replace` in `phonics.media.ts` hands the stored size to each `link` callback; `library.media.ts` and the FTM loader
write `audioBytes` from the store's answer; every removal writes `null`. Each source item carries `files: FileBytes`
(`totalFiles`: the bytes of files with a known size, and the count of those without).

## Gaps to close before merge

None in the code against this constitution. Open tasks (tasks.md): the independent QA verification (T003) and, from the
shared `curiouslearning/claude` template's workflow, a security review of the branch diff (T004); an optional timing of
Publish with many languages (T005).

## Known limitations (not requirements of this spec)

The contract's [section 10](contracts/language-asset-sets-contract.md#10-known-limitations-not-requirements), plus:

1. Local `npm run lint` reads the git-ignored `data/` folder, so a locally uploaded pack with a `.js` file breaks it
   (a repository-wide gap outside this feature; the test pack carries no `.js`).
2. The route doesn't catch errors other than an API error from a check: it shows them, unlike Publish.

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected because |
|---|---|---|
| T002 is one commit for the whole implementation (Principle VIII) | The code was built first, piece by piece with the product owner, to find out what this spec should say; the spec was written from it afterwards (as CLT-129 did). Splitting it now into task commits would mean re-creating history that never happened, and several files (`app.ts`, `openapi.yaml`, the test support) belong to more than one piece | Rebuilding task by task from the spec would redo working, reviewed code for no change in behaviour |
