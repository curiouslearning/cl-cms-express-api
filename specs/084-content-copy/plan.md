# Implementation Plan: Copy content from test to prod

**Branch**: `084-content-copy` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md) | **Issue**: #84

## Summary

Three new db commands, `copy-export`, `copy-load` and `copy-verify` (`npm run db:copy-export` …, `node dist/db.js
copy-export` in the image), built on one copy core in `src/shared/db/copy/`. The core works on two ports: `CopyTables`
(read a table's rows as JSON, count, and write rows in one locked transaction) and the existing `ObjectStore` (the
private uploads store and the public content store). The Postgres implementation of `CopyTables` is generic over the
moved tables (`row_to_json` to read, `json_populate_recordset` with `overriding system value` to write, then
`setval` for identity and serial columns). A memory implementation serves the tests, so every rule is tested without a
database. The bundle is a folder: `bundle.json` (the manifest, Zod-validated), `tables/<table>.json`,
`files/<store>/<key>`. The load is a dry run unless `--apply`, and refuses before writing on: bad flags, a bundle that
fails its checksums, a wrong or missing `--deployment` (marked target), the bundle's own source deployment, a
different schema head, a non-empty target, a conflicting file. Two documents are added: `docs/content-copy.md` (recipe,
verify report, cross-check before Publish, offline play checklist) and `docs/prod-cutover-runbook.md`.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js >= 22, ES modules
**Primary Dependencies**: existing only (Drizzle `sql`, Zod, `node:util` `parseArgs`, `node:crypto`, `node:fs`). No
new dependency.
**Storage**: Postgres (read on the source; written on the target in one transaction); the uploads store and the content
store as the API configures them (`createConfiguredObjectStore`); the bundle folder on the local disk.
**Testing**: Jest + jest-cucumber service scenarios on the memory `CopyTables`, memory object stores and temporary
bundle folders (`fs.mkdtempSync`); a `copy.db.feature` round-trips the Postgres `CopyTables` in `npm run test:db`
(written, **not run here**: no Postgres or Docker on this machine).
**Target Platform**: the operator's shell or the image's one-off container (`node dist/db.js`).
**Performance Goals**: none beyond finishing; files are copied one at a time, rows inserted in chunks of 500.
**Constraints**: the export never writes to the source; the load never writes without `--apply`; tests never touch a
real database, bucket or deployed environment.
**Scale/Scope**: test's content: tens of languages, thousands of library rows, hundreds of content items with packs
(up to 300 MiB each).

## Constitution Check

- **I. Feature-Driven**: the copy is operator infrastructure over many features' tables, like the schema aggregator
  (`src/shared/db/schema.ts`), so it lives in `src/shared/db/copy/`. It holds no business rule of any feature: only
  which tables and files move, by name (see Complexity Tracking). It imports features only through their `index.ts`
  (`assertContentKey`). PASS (justified).
- **II. Strict types**: rows are JSON objects (`Record<string, unknown>`) by design: the copy must not depend on each
  table's TypeScript shape. The manifest type is `z.infer` of its schema. No `any`. PASS.
- **III. BDD/test-first**: each task carries its Gherkin scenarios, written and seen failing first. The copy has no
  repository; its Postgres port has a `.db.feature`. PASS.
- **IV. Validated boundaries**: flags through `parseArgs` + Zod (exit 2); `bundle.json` through Zod; every key through
  the store's key rule before it is used as a path. PASS.
- **V. Persistence**: no schema change, no migration. Raw SQL only through Drizzle's `sql` with `sql.identifier` for
  table names taken from the fixed plan, never from input. PASS.
- **VI. Green build**: fast mode (user's instruction): typecheck, lint and the touched tests per commit; full
  `test:coverage` at the end; `test:db` cannot run here and must run in CI before merge. PASS with that note.
- **VII. Simplicity**: no new dependency; ports injected; no sync, merge or resume logic (an empty target only). PASS.
- **VIII. Atomic commits**: one commit per task. PASS.

## Design

### Copy plan (`copy/copy-plan.ts`) — [data-model.md](data-model.md)

`MOVED_TABLES`: ordered parents first, each with `language` (`{ column }`, `{ parent, via }` or none) and `files`
(columns holding uploads-store keys). `LEFT_BEHIND`: every other table with its reason. A scenario compares both lists
with every table exported from `@/shared/db/schema` (`getTableName`).

### Bundle (`copy/bundle.ts`)

`writeBundle` and `readBundle` over a folder; `sha256Hex`; the manifest schema (format `cl-cms-content-bundle`,
version 1). `bundleFilePath(dir, store, key)` refuses keys that fail the store's rule, so no `..` can escape the
folder. `checkBundle(dir)` checks every table file and media file against the manifest.

### Export (`copy/export.ts`)

`exportContent({ tables, uploads, content, outDir, excludeLanguages, allowMissing, source, now })` → `ExportReport`.
Reads tables in plan order, drops rows of excluded languages (directly or through a parent's kept ids), sorts rows by
their JSON text, collects file references (row columns; for each content item `content.list("static/packs/<id>/")`
and `static/icons/<id>.png`), copies each file, writes the manifest last.

### Load (`copy/load.ts`)

`loadContent({ bundleDir, target, confirm, apply })` → `LoadReport`. Checks in FR-008 order; a dry run stops there
with the plan. Apply: `tables.transaction(async (tx) => { re-check empty; write files (create-only, the content store
with the immutable cache time); insert rows; reset counters })`; a held lock → exit 1. A failed insert rolls back and
reports the files written.

### Verify (`copy/verify.ts`)

`verifyContent({ bundleDir, target })` → report lines and `ok`. Counts per table and per language from bundle rows and
target rows (the export's language attribution); file presence and SHA-256 in the target stores.

### Commands (`src/shared/db/copy-commands.ts`, `cli.ts`, `exit-codes.ts`, `package.json`)

Flags per [contracts/copy-cli.md](contracts/copy-cli.md). `DB_EXIT.notEmpty = 8`. All three are `local: false` (prod
is not local) and `objects: true`; the content store opens as `backfill-packs` opens it.

### Documents

`docs/content-copy.md` (M1, M2) and `docs/prod-cutover-runbook.md` (M3).

## Project Structure

### Documentation (this feature)

```text
specs/084-content-copy/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/copy-cli.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/shared/db/
├── copy/
│   ├── copy-plan.ts           # moved tables, language attribution, file columns, tables left behind
│   ├── bundle.ts              # manifest schema, read/write, checksums, safe paths
│   ├── tables.ts              # CopyTables port + memory implementation
│   ├── tables.postgres.ts     # Postgres CopyTables
│   ├── export.ts
│   ├── load.ts
│   └── verify.ts
├── copy-commands.ts           # flags, wiring for cli.ts
└── __tests__/
    ├── copy-plan.service.feature / .steps.ts
    ├── copy-export.service.feature / .steps.ts
    ├── copy-load.service.feature / .steps.ts
    ├── copy-verify.service.feature / .steps.ts
    ├── copy-commands.service.feature / .steps.ts
    └── copy.db.feature / copy.db.steps.ts
docs/content-copy.md
docs/prod-cutover-runbook.md
```

**Structure Decision**: single project; operator code under `src/shared/db/` as the other db commands.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| `src/shared/db/copy/` names feature tables and file columns | The copy spans every feature's tables; one list is the reviewable record of what moves | Per-feature export functions would spread one decision over ten features and need ten new ports, for a one-off |
| Rows as untyped JSON | The copy must move rows exactly, whatever their TypeScript shape | Typed per-table copies would duplicate every record type (Principle II forbids hand-duplicated shapes) |
| `test:db` not run locally | No Postgres or Docker on this machine | Faking it is not allowed; CI's `test-db` job runs it before merge |
