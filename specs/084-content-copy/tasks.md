# Tasks: Copy content from test to prod

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/copy-cli.md](contracts/copy-cli.md), [quickstart.md](quickstart.md)

**Tests**: required by the constitution (Principle III). Each task writes its Gherkin scenarios first, sees them fail
(red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode (the user's instruction): typecheck, lint and the touched tests per commit, with the body line
`Gates (fast mode): ...`. `npm run test:db` cannot run on this machine (no Postgres, no Docker); CI runs it before merge.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Foundational (blocks every story)

- [X] T001 Copy plan and the `CopyTables` port. `src/shared/db/copy/copy-plan.ts`: `MOVED_TABLES` in the load order
  of data-model.md "Copy plan" (each with `language`: `{ column }`, `{ parent, via }` or `null`, and `files`: the
  uploads-store key columns), `LEFT_BEHIND` (table → reason), `languageOfRow` helpers. `src/shared/db/copy/tables.ts`:
  the `CopyTables` port (`read(table)`, `count(table)`, `transaction(work)` returning `{ locked: false }` or
  `{ locked: true, value }`, with a writer that has `count`, `insert(table, rows)` and `resetCounters(table)`) and
  `createMemoryCopyTables(seed)` (snapshot and restore on a thrown error; a lock flag). Scenarios
  `src/shared/db/__tests__/copy-plan.service.feature` (+ `.steps.ts`): every table of `@/shared/db/schema` is in
  exactly one list; the issue's left-behind tables are left behind; parents come before children; the memory
  transaction rolls back on an error and refuses a second concurrent transaction.
- [X] T002 Bundle format in `src/shared/db/copy/bundle.ts`: the manifest Zod schema (data-model.md "Bundle manifest":
  `format` exactly `"cl-cms-content-bundle"`, `version` exactly `1`, tables `{ name, rows, sha256 }`, files `{ store:
  "uploads" | "content", key, bytes, contentType, sha256 }`, `missing` `{ store, key, table }`), `sha256Hex`,
  `bundleFilePath` (refuses a key that fails the store's key rule), `writeTableFile`, `writeBundleFile`,
  `writeManifest`, `readManifest`, `readTableRows`, `readBundleFile`, `checkBundle` (every checksum; errors name the
  table or key). Scenarios `src/shared/db/__tests__/copy-bundle.service.feature` (+ steps) on temporary folders: a
  round trip; a changed table file or media file is named; a key with `..` is refused; an invalid manifest is refused.

## Phase 2: User Story 1 — Export (P1)

**Independent test**: export memory tables and stores into a temporary folder; check manifest, files and checksums.

- [X] T003 [US1] `exportContent` in `src/shared/db/copy/export.ts` (plan "Export"): reads only; refuses a non-empty
  `outDir`; refuses an excluded code that is not a language; drops excluded languages' rows directly and through
  parents; collects uploads-store keys from file columns and, per moved content item, `static/packs/<id>/` and
  `static/icons/<id>.png` from the content store; never `static/v2/`; a missing file fails (naming it) unless
  `allowMissing`, then it is listed; manifest written last. `formatExportReport`. Scenarios
  `src/shared/db/__tests__/copy-export.service.feature` (+ steps): spec Story 1 scenarios 1 to 5, the empty source,
  the unknown excluded language.

## Phase 3: User Story 2 — Load with dry run, then apply (P1)

**Independent test**: load a bundle from a temporary folder into memory tables and stores.

- [X] T004 [US2] `loadContent` in `src/shared/db/copy/load.ts` (plan "Load", contract `copy-load`): the FR-008 checks
  in order with `DbCommandError` exit codes (1 checksum, 5 deployment and own source, 7 head, 8 not empty or file
  conflict); dry run by default; apply in one `transaction`: re-check empty, write files create-only (content store
  with `public, max-age=31536000, immutable`), skip files already present with the same checksum, insert rows in plan
  order in chunks of 500, reset counters; a held lock → exit 1; a failed insert → exit 1 naming the files written.
  Adds `notEmpty: 8` to `src/shared/db/exit-codes.ts`. `formatLoadReport`. Scenarios
  `src/shared/db/__tests__/copy-load.service.feature` (+ steps): spec Story 2 scenarios 1 to 9.

## Phase 4: User Story 3 — Verify (P2)

- [X] T005 [US3] `verifyContent` in `src/shared/db/copy/verify.ts`: bundle checked first (exit 1); per table and per
  language counts (bundle vs target); per file `ok`, `missing` or `differs`; the bundle's missing list; summary line
  `verify: ok` or `verify: <n> difference(s)`. Scenarios `src/shared/db/__tests__/copy-verify.service.feature`
  (+ steps): spec Story 3 scenarios 1 and 2.

## Phase 5: Commands and the Postgres port (US1 to US3)

- [X] T006 Postgres `CopyTables` in `src/shared/db/copy/tables.postgres.ts` (research R1 to R3: `row_to_json`,
  `json_populate_recordset` with `overriding system value`, `setval` on `pg_get_serial_sequence`,
  `pg_try_advisory_xact_lock(hashtext('cl-cms:copy-load'))`). Scenarios `src/shared/db/__tests__/copy.db.feature`
  (+ `copy.db.steps.ts`, `npm run test:db` only): round trip of rows with json, timestamps and `seq`; counters
  continue; a second transaction is refused while one holds the lock.
- [X] T007 Commands in `src/shared/db/copy-commands.ts`, wired in `src/shared/db/cli.ts` (`copy-export`,
  `copy-load`, `copy-verify`, `local: false`, `objects: true`, the content store as `backfill-packs`), scripts in
  `package.json` (`db:copy-export`, `db:copy-load`, `db:copy-verify`), header comment of `scripts/db.ts`. Flags per the
  contract (`parseArgs` + Zod, exit 2 with the usage line). Scenarios
  `src/shared/db/__tests__/copy-commands.service.feature` (+ steps): flag parsing and usage errors; each command run
  with injected memory tables and stores; `copy-load` without `--apply` writes nothing.

## Phase 6: User Story 4 — Documents (P2)

- [X] T008 [P] [US4] `docs/content-copy.md`: what moves and what stays (with reasons), the bundle, the three
  commands with flags and exit codes, the verify report, the cross-check before Publish (Publish preview and language
  asset set per language, test vs target), and the offline play checklist.
- [X] T009 [P] [US4] `docs/prod-cutover-runbook.md`: freeze test, export, move the bundle, migrate prod, dry run,
  apply, backfill packs, verify, cross-check, publish every live language, switch authoring, invite staff, delete the
  bundle; each step with its check and what to do when it fails; a sign-off table per language.

## Phase 7: Living documents (one commit each)

- [X] T010 `docs/specs/PRD.md`: new R-50 in 6.11, traceability row, Status v0.3 and Last updated, change-log line.
- [X] T011 `docs/specs/DEVSPEC.md`: section 33 lists the three commands and exit code 8; section 35 and 36 notes;
  Status, Last updated, change-log line.
- [ ] T012 `docs/specs/TESTSPEC.md`: section 34 counts the copy scenarios; section 39 maps R-50; section 41 notes
  `copy.db.feature` not run locally; Status, Last updated, change-log line.

UISPEC is unchanged (no screen changes).

## Dependencies

T001 → T002 → T003 → T004 → T005 → T006 → T007; T008, T009 after T007 (they name the commands); T010 to T012 last.

## Parallel Example

T008 and T009 touch different files and can be written together.

## Implementation Strategy

MVP: T001 to T004 (export and a guarded load). Verify (T005), commands (T006, T007) and documents follow; the
living documents close the change.

## Notes

- Exactly one commit per task (code + tests + `[X]`).
- Checkpoints are agent self-checks, not human review stops.
