# Implementation Plan: Backfill packs and icons of existing content items

**Branch**: `claude/clt-205-backfill-4048cf` | **Date**: 2026-11-25 | **Spec**: [spec.md](spec.md) |
**Jira**: [CLT-205](https://curiouslearning.atlassian.net/browse/CLT-205)

## Summary

A new `db` command, `backfill-packs` (`npm run db:backfill-packs`, `node dist/db.js backfill-packs`), runs
`backfillPacks` from the content-items feature over every content item: when the pack's manifest is missing it reads
the stored ZIP into a temporary file and runs spec 028's `extractPack` (on "already exists" it cleans the pack's keys,
taken from the ZIP by spec 028's own classification, and extracts once more); when a language icon is missing from
the content store it runs `storePackIcon`; then it sets the four pack columns on the row. Each step is skipped when
already done, so the command is idempotent and finishes a run that stopped half-way. `--dry-run` only reports;
`--deployment` and an at-head check guard a deployed database, as `register-library` does. No migration.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js >= 22, ES modules
**Primary Dependencies**: existing only (Drizzle, Zod, yauzl through `src/shared/zip`, Ajv through v2-format). No new
dependency.
**Storage**: Postgres `content_items` (existing columns of migration 0023); uploads store (read only) and content store
(GCS on test, `data/content` locally, memory in tests).
**Testing**: Jest + jest-cucumber; the service scenarios use the mock repository and memory stores seeded with the
fixture blobs (`contentItemBlobs`); the command runs end to end on Postgres in `npm run test:db`.
**Target Platform**: the test VM's one-off `migrate` container (same image and settings as the API); WSL locally.
**Performance Goals**: one item at a time; each extraction uses spec 028's 16 write slots. Not time-critical (one-off).
**Constraints**: never writes or deletes in the uploads store; never deletes outside the item's own pack path; never
touches a complete pack or an existing public icon; create-only writes (spec 028).
**Scale/Scope**: the test database's items (tens to low hundreds).

## Constitution Check

- **I. Feature-Driven**: the work (`backfillPacks`, `formatBackfillReport`) lives in `src/features/content-items/`
  (`content-items.backfill.ts`), exported from its `index.ts`; it imports v2-format only through its index. The db
  command (`src/shared/db/backfill-packs.ts`) only parses flags, checks the database, opens the stores and calls it,
  like `register-library`. PASS.
- **II. Strict types**: the four fields join `ContentItemPatch` (picked from the `$inferSelect` record); the report type
  is declared once. New env loaders reuse the Zod env shape. PASS.
- **III. BDD/test-first**: every task lists its scenarios, written and seen failing first. Repository change: contract
  scenario on mock and Postgres. PASS.
- **IV. Validated boundaries**: flags parsed with `parseArgs` + Zod (exit 2); settings through the env shape; the stored
  manifest validated with the spec 026 validator before use. PASS.
- **V. Persistence**: no schema change, no migration; the Postgres repository's `update` already writes any column of
  the patch. PASS.
- **VI. Green build**: each task green on typecheck, lint, test:coverage and test:db. PASS.
- **VII. Simplicity**: no new store method (no list-by-prefix): the cleaning keys come from the stored ZIP; no new
  dependency; dependencies injected (`backfillPacks(deps)`, `backfillPacksCommand(deps)`). PASS.
- **VIII. Atomic commits**: 4 implementation tasks, each one commit. PASS.

## Design

### Repository (`content-items.repository.ts`)

`ContentItemPatch` gains `packBytes`, `packFileCount`, `iconBytes`, `iconSha256`. Mock (`Object.assign`) and Postgres
(`.set(patch)`) need no code change; a contract scenario proves both.

### Backfill (`content-items.backfill.ts`) — [contracts/backfill-packs.md](contracts/backfill-packs.md)

`backfillPacks({ repository, uploads, content, limits, dryRun, tempDir?, logger?, extract?, openZip? })` →
`BackfillReport`. Per item (data-model.md "Item states"):

1. Look: `content.exists(manifest)`, `content.exists(icon)` (items with `iconStorageKey`), the row's four values →
   the steps needed: `extract`, `icon`, `row`. None → `skipped`.
2. Missing stored files: `uploads.exists(storageKey)` when `extract` is needed, `uploads.exists(iconStorageKey)` when
   `icon` is needed → `missing` (naming the key), nothing written.
3. Dry run: report the steps as planned (`done`, "would ...").
4. `extract`: `uploads.get` → temp file → `extractPack`. On `PackConflictError`: `packKeys(zip)` (open, entries,
   `classifyEntries`, `packFilePath`) → `deleteKeys` (spec 028) → `extractPack` again; step `clean` recorded.
   Else, when the row lacks pack values: read the stored manifest, validate, take `totalBytes` and the file count.
5. `icon`: `uploads.get` → temp file → `storePackIcon`. Else, when the row lacks icon values: read the public icon,
   size and SHA-256.
6. `row`: `repository.update(id, patch)` with only the values that were null.
7. Any error → `failed` with a reason (spec 028 domain messages; a conflict on the second try gets its own sentence);
   the temp folder is removed in `finally`.

`formatBackfillReport(report)` → lines (contract); `backfillNeedsAttention(report)` → any failed or missing.

### Command (`src/shared/db/backfill-packs.ts`, `cli.ts`)

`backfillPacksCommand({ status?, deploymentOf?, openContent?, backfill? })`: `objects: true` (the uploads store),
`local: false`. Order: flags (2) → `confirmDeployment` (5) → at head (6/7, shared with `register-library` through a
new `assertAtHead(status, usage)` helper in `cli.ts`) → content store (`loadContentStoreConfig` +
`createConfiguredObjectStore(..., { assertKey: assertContentKey })`) and `loadPackLimits` → `backfillPacks` →
report; any failed or missing item → `DbCommandError(..., DB_EXIT.failed, report)` (exit 1, report on stdout).
`src/config/env.ts` gains `loadContentStoreConfig(source)` and `loadPackLimits(source)`. `package.json` gains
`db:backfill-packs`.

### Docs

README "Backfilling packs (CLT-205)": what it does, the test VM commands (dry run, then real, both with
`--deployment test`), local use, exit codes, the report. README Operations table row. `env.README.md` not changed (no
new variable).

## Rollout and back-out

- No migration (the columns exist since 0023). Deploy the image, then Miguel runs the dry run and the real run on test.
- Back-out: nothing to undo in the schema; objects written are the same ones an upload would write (immutable, item
  id paths); row values can be nulled by hand if ever needed.

## Project Structure

```
specs/034-pack-backfill/        spec, plan, research, data-model, quickstart, contracts/backfill-packs.md, tasks, checklists
src/features/content-items/
  content-items.repository.ts   ContentItemPatch + 4 fields
  content-items.backfill.ts     NEW backfillPacks, formatBackfillReport, backfillNeedsAttention
  index.ts                      exports
  __tests__/content-items.backfill.service.feature / .steps.ts   NEW
  __tests__/content-items.repository.feature / .contract.ts      + pack values scenario
src/config/env.ts               loadContentStoreConfig, loadPackLimits (+ env.feature scenarios)
src/shared/db/
  backfill-packs.ts             NEW flags + run
  cli.ts                        command registered; assertAtHead shared
  __tests__/backfill-packs.service.feature / .steps.ts           NEW (flags)
  __tests__/backfill-packs.db.feature / .db.steps.ts             NEW (end to end on Postgres)
  __tests__/scripts.db.feature  usage line
package.json, README.md
```

## Complexity Tracking

None.
