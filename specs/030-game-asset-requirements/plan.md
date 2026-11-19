# Implementation Plan: Game asset requirements (API)

**Branch**: `clt-129` (from `main` at `0b6a203`) | **Date**: 2026-11-18 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-129](https://curiouslearning.atlassian.net/browse/CLT-129)

**Input**: [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/game-asset-requirements-contract.md](contracts/game-asset-requirements-contract.md). This plan describes the
code built for CLT-129 before the spec was written; tasks.md records it as delivered (T003) and lists what is left
before merge.

## Summary

A new feature folder, `src/features/requirements/`, mirrors app schema versions (spec 017): insert-only versions and
activations per game and per book, a stale-save check, and a log. A pure check function (`checkRule`, `overallStatus`)
and a pure merge (`mergeRules`) do the work behind `GET …/check` and `POST …/dry-run`; the service reads the library
through a port wired in `app.ts`. The content-items upload gets one more port, `readPackage`, which reads a ZIP's
`asset-requirements.json` before the ZIP is stored and saves it once the upload is recorded. No new dependency.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js >= 22, ES modules

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM on `pg`, `fflate` (already used for previews and uploads),
`Intl.Segmenter` (the platform); nothing added

**Storage**: Postgres 16: `engine_requirement_versions`, `requirement_activations` (one migration); in-memory mock for
`npm test`

**Testing**: Jest + jest-cucumber (Gherkin) + supertest; `npm run test:db` on Postgres

**Target Platform**: the CMS API (`cl-cms-express-api`)

**Project Type**: web service

**Performance Goals**: one check for a game with two rules and FTM's English content (89 letters, 80 words) answers in
one request. The library is read once per rule, 200 items a page; word segments once per check, only when needed

**Constraints**: request bodies 100 kB; a ZIP's requirements file 1 MB unpacked and 64 kB packed; ZIP uploads up to
200 MB are read into memory to find the file (Known limitations)

**Scale/Scope**: up to 100 rules per list and 20 checks per rule; 9 routes per scope; two scopes (game, book)

## Constitution Check

| Principle | Status |
|---|---|
| I. Feature-driven | PASS. One folder `src/features/requirements/` with `requirementsModule(deps)` in `index.ts`. Cross-feature needs are ports wired in `app.ts`: the library list, word segments, engine, book, language and app existence, and the upload's `readPackage`. No feature imports another's internals |
| II. Strict types | PASS after T006. No `any`; request types from Zod; the check's unions are exhaustive. The two record types are written by hand today; T006 infers them from the tables |
| III. BDD, test-first | OPEN until T004 and T005. The delivered code has service, check, ZIP and upload scenarios (T003); the repository contract and the API scenarios are T004 and T005 |
| IV. Validated boundaries | PASS. Params, query and bodies are parsed with Zod in the routes, the import body included; a ZIP's file is parsed with the same file schema. Errors use the envelope (400, 403, 404, 409) |
| V. Typed persistence | PASS. Two Drizzle tables, one generated migration with a down file (`-- guard:` for both tables), round-tripped by `npm run test:db`; mock and Postgres repositories registered in `src/shared/data/repositories.ts`. Expand only: two new tables |
| VI. Green build | PASS. typecheck, lint, test, build and test:db pass on the branch (2026-11-18) |
| VII. Simplicity | PASS. Factory functions with explicit deps; no new dependency; no module-level mutable state (the grapheme segmenter holds none) |
| VIII. Atomic commits | DEVIATION for T003 (Complexity Tracking); every other task is one commit |

## Project Structure

### Documentation (this feature)

```text
specs/030-game-asset-requirements/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/game-asset-requirements-contract.md   # identical in cl-cms-react-app specs/018
├── tasks.md
└── checklists/requirements.md
```

### Source Code

```text
src/features/requirements/
├── index.ts                         # requirementsModule(deps) -> { router, openPackage }; tables, repositories, types
├── requirements.types.ts            # Rule, Validation, RuleFilter, Scope, VersionView, VersionSummary, RequirementList,
│                                    # LogEntry, CheckItem, LibraryItem, ItemFailure, RuleResult, CheckedRule, ListRef,
│                                    # CheckStatus, CheckResult
├── requirements.validation.ts       # rule, rules, save, dry-run and file schemas; toRules; parseRequirementsFile
├── requirements.check.ts            # visibleLength, checkRule, overallStatus (pure)
├── requirements.merge.ts            # mergeRules: a book's list on its game's (pure)
├── requirements.sets.ts             # FTM's built-in draft
├── requirements.package.ts          # readRequirementsFile(zipPath): where the file sits, size limits
├── requirements.service.ts          # createRequirementsService(deps)
├── requirements.routes.ts           # createRequirementsRouter(service): one set of routes per scope
├── requirements.repository.ts       # RequirementsRepository, ScopeKey, records
├── requirements.repository.mock.ts
├── requirements.repository.postgres.ts
├── requirements.schema.ts           # engine_requirement_versions, requirement_activations
└── __tests__/
    ├── requirements.check.feature / .steps.ts
    ├── requirements.lists.feature / .steps.ts      # service scenarios
    ├── requirements.package.feature / .steps.ts
    ├── requirements.api.feature / .steps.ts        # T005: routes, roles, status codes
    └── requirements.repository.feature / .steps.ts # T004: the contract, mock and Postgres

src/features/content-items/
├── content-items.uploads.ts         # readPackage port: read before the store, save after the record, `requirements`
├── content-items.types.ts           # RequirementsNotice; UploadResult.requirements
├── index.ts                         # passes readPackage through
└── __tests__/content-items.package.service.feature / .steps.ts

src/app.ts                           # wires the ports; mounts /api/requirements for signed-in users
src/shared/db/schema.ts              # re-exports the two tables
src/shared/data/repositories.ts      # the requirements repository (mock | postgres)
src/shared/db/__tests__/             # rollback and scripts scenarios: the new migration head
drizzle/0026_requirements.sql, drizzle/down/0026_requirements.sql, drizzle/meta/*
docs/openapi.yaml                    # the routes (tag requirements) and UploadResult.requirements
```

**Structure Decision**: one feature folder, as Principle I asks; the upload change stays in content-items behind a
port, so content-items never imports requirements.

## Design

### Ports (`RequirementsServiceDeps`, wired in `app.ts`)

| Port | Wired to |
|---|---|
| `library.list({ language, type, tag?, usedBy?, sort: 'text', limit, offset })` | the library's read service |
| `wordSegments(language)` → word id → segment count | phonics' library source |
| `languageExists`, `engineExists`, `coreExists`, `appExists` | the languages and engines repositories (a book exists when it is in `cores`), the apps references |
| `repository` | `repos.requirements` |
| `drafts` | `REQUIREMENT_SETS` (FTM) |
| `readPackage(zipPath)` | `readRequirementsFile` |

### A check

`ensureScope` (404 unknown game or book) → the game's list in use (active version, else the built-in draft) and, for a
book, the book's active version → `languageExists` (404) → no list: `no-requirements` → `mergeRules` → word segments
once if a rule has `maxStones` → per rule: `appExists` for `usedBy` (gone: 0 matching and a note), else every library
page → `checkRule` → `overallStatus`.

### A save

`ensureScope` → `checkList` (keys used once, a game's list not empty, every `usedBy` app exists) → stale check against
`baseRevision` (409) → `insertNext` (revision = max + 1, unique per scope: 409 on a race) → `activateIfFirst` (revision
1 with nothing active).

### Import and a ZIP's file: `importInto`

All versions of the list are read; one with JSON-equal rules is returned as `created: false`. Otherwise the next
version is saved; one imported by hand goes through `activateIfFirst`, one from a ZIP never.

### The upload

`content-items.uploads.ts`: `prepare` → for `engine` and `core`, `await readPackage({ kind, engineSlug, bookSlug,
zipPath, uploadedBy })` while the file is still in the upload's temporary folder → fences, `putFile` (the local store may
move the file), insert → `onContentChange` → the returned save step → the answer `{ item, autoAddedTo, deduped,
requirements }`. `requirements.openPackage` reads and parses at once (`invalid` on any error) and returns the save
step, which runs `checkList` (`invalid`), then `importInto` (`saved`, `unchanged`; `error` when the database fails).
`app.ts` logs `invalid` and `error` as warnings. Neither step throws, so the upload never fails because of the file.

## Gaps to close before merge

No behaviour changes; each is an open task in tasks.md:

| Today | Before merge | Principle | Task |
|---|---|---|---|
| No repository contract scenarios | `requirements.repository.feature`, passed by the mock and by Postgres | III, V | T004 |
| No API scenarios (routes, roles, status codes) | `requirements.api.feature`, on mocks and on Postgres | III | T005 |
| `RequirementVersionRecord` and `ActivationRecord` written by hand | Inferred from the tables (`$inferSelect`, minus `seq`) | II | T006 |

The migration is `0026_requirements`, after `main`'s `0025_language_app_overrides`: it was generated again in T008,
when `main`'s own 0023 arrived, and in T009, when `main`'s 0024 and 0025 arrived. If `main` gains another migration
before this merges, it is generated again with the next number: the migration runner skips a migration older than
the newest one applied.

## Known limitations (not requirements of this spec)

Found while building and reviewing CLT-129. Each is a candidate for a later change:

1. Saving and the first activation are two writes, not one transaction; the stale-save check isn't atomic with the
   insert (the revision's unique constraint only catches two saves of the same revision).
2. Two admins activating at the same moment: the later one wins.
3. Each rule reads the library on its own (one paged read per rule).
4. "The same rules" reads every version of the list and compares JSON; no stored fingerprint.
5. A ZIP is read whole into memory to find the file. The 64 kB packed limit bounds what unpacking costs only roughly
   (deflate packs about 1,000 to 1); reading only the ZIP's index and the one entry would be better.
6. A refused ZIP file leaves no trace on the requirements pages: only the upload's answer and the API log say why.
7. `docs/openapi.yaml` describes request and response bodies as plain objects; the contract file is the reference.
8. Renaming a game rule's key turns a book's replacing rule into an added one, with no warning.
9. A list can't be switched off; a book goes back to its game's list only by saving an empty list.
10. Lists start empty everywhere; FTM's built-in draft stands in until an admin saves or imports one.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| The implementation is one commit (T003), not one commit per task (Principle VIII) | CLT-129 was built first, one piece at a time with the product owner, to find out what the spec should say; the spec was written from the finished, tested code | Splitting it afterwards, or rebuilding it task by task from the spec, would redo finished and tested work |
| FTM's built-in draft in code, and no `requirements.fixtures.ts` (Principle V names fixtures) | Deployed databases are never seeded, so FTM needs its list from code until an admin saves one (PIN #16) | Seed data reaches only local and test databases; FTM would have no list on the VM |
| A rule list stored as one JSON column | A version is immutable and always read whole | Rule rows add tables and joins that no query needs |
| No foreign keys to engines or cores | As every table in the API (spec 008); the service checks existence | Foreign keys would differ from the rest of the schema |
