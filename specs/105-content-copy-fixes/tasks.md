# Tasks: Content copy fixes before it may run against production

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/copy-cli.md](contracts/copy-cli.md), [quickstart.md](quickstart.md)

**Tests**: required by the constitution (Principle III). Each task writes its Gherkin scenarios first, sees them fail
(red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: before every commit, one at a time in the foreground: `npm run typecheck`, `npm run lint`,
`npm run test:coverage -- --maxWorkers=2`. `npm run test:db` cannot run on this machine (no Docker); CI's `test-db`
job runs it on the pull request, and each commit body says so.

**Docs**: each finding's task also marks it fixed in the notices of `docs/content-copy.md` and
`docs/prod-cutover-runbook.md` and updates the body of `docs/content-copy.md` where the behaviour it describes changes.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Foundational

- [X] T001 [US5] (g) One snapshot. `src/shared/db/copy/tables.ts`: `CopyTables.snapshot(work)` giving `work` a
  `read(table)`; the memory implementation logs each read with the snapshot it ran in (`reads`). `tables.postgres.ts`:
  `snapshot` runs `work` in one `repeatable read`, `read only` transaction with `set local time zone 'UTC'`; `read`
  is a one-table snapshot. `export.ts` reads the languages and every moved table inside one snapshot, then the files;
  `verify.ts` reads the target's tables in one snapshot. Scenarios: `copy-export.service.feature` "Every table is read
  in one snapshot"; `copy-plan.service.feature` "A memory snapshot reads the tables"; `copy.db.feature` "A snapshot
  does not see a row written after it began" and "Timestamps read as UTC whatever the session's time zone".

## Phase 2: Findings (c), (d), (b), (a)

- [X] T002 [US3] (c) Requirement lists move. `copy-plan.ts`: `engine_requirement_versions` and
  `requirement_activations` in `MOVED_TABLES` after `cores` (no language, no files), out of `LEFT_BEHIND`.
  `copy-fixtures.ts` gets a requirement version and an activation. Scenarios: `copy-plan.service.feature` drops the
  `engine_requirement_versions` left-behind example and adds "The requirement lists move, after the engines and
  books"; `copy-export.service.feature` "What stays on test" no longer names it and "The requirement lists are in
  the bundle" is added. `docs/content-copy.md`: tables, left-behind list, (c) fixed.
- [X] T003 [US4] (d) Row digests. New `src/shared/db/copy/digest.ts` (`canonicalJson`, `tableDigest`). `bundle.ts`:
  manifest `version` 2 with `tables[].digest`; `checkBundle` also checks each table file's digest; a version 1
  manifest is refused naming the version. `export.ts` records digests. `verify.ts` compares counts, then digests:
  `contents DIFFER`. Scenarios: `copy-verify.service.feature` "A changed row with the same count is a difference";
  `copy-bundle.service.feature` "A version 1 bundle is refused" and "The digest does not depend on row or key order".
  `docs/content-copy.md`: bundle, verify, (d) fixed.
- [X] T004 [US2] (b) Stores. New `src/shared/db/copy/stores.ts` (store descriptions, `describeStore`,
  `checkTargetStores`). Manifest `source.stores`. `loadContent` checks the stores after the source deployment
  (exit 5); export, load and verify reports name both stores. `copy-commands.ts`: `--uploads-bucket`,
  `--content-bucket` on `copy-load`; `storesOf(env)` dependency (default: `loadObjectStoreConfig`,
  `loadContentStoreConfig`). Scenarios: `copy-load.service.feature` outline "Stores not meant for the target are
  refused before anything is written" (local on marked, missing or wrong bucket flag, flag with local, source's own
  bucket) and "An unmarked target may use local folders"; "The reports name the stores" in export, load and verify;
  `copy-commands.service.feature` flag examples. Existing load scenarios use gcs store descriptions with matching
  flags. `docs/content-copy.md`: load checks, (b) fixed.
- [X] T005 [US1] (a) API base. `src/config/env.ts`: `loadPublicApiBase(env)`. New `src/shared/db/copy/api-base.ts`
  (`resolvedUrlProblems`, `countResolvedUrls`, `rebaseResolved`). Manifest `source.apiBase`. Export checks the
  source base (exit 2 unknown, exit 1 mismatch); load rebases `app_content_versions.resolved` (exit 2 when the target
  base is unknown); verify computes the expected digest after the rebase. `--api-base` on the three commands.
  Scenarios: `copy-load.service.feature` "Resolved URLs point at the target's API after the load", "Equal bases leave
  the documents byte for byte", "An authored URL outside the references is not touched", "A target base is needed";
  `copy-export.service.feature` "A resolved URL that does not start with the source base stops the export", "Resolved
  URLs need a known base"; `copy-verify.service.feature` "A rebased load verifies ok"; `copy-commands.service.feature`
  flag examples. `docs/content-copy.md`: (a) fixed.

## Phase 3: Findings (f), (e), (h)

- [X] T006 [US5] (f) Files before and outside the row transaction. `load.ts`: files first, create-only, an
  `ObjectExistsError` re-read (same bytes present, other bytes exit 8); then the row transaction; the failure message
  lists the files and the unknown-commit check. Scenarios: `copy-load.service.feature` "No file is written inside the
  row transaction", "A failed file write leaves no row and a new load completes", "A file written meanwhile with other
  bytes stops the load before any row", and the existing failed-insert scenario checks the message.
  `docs/content-copy.md`: apply, (f) fixed.
- [X] T007 [US6] (e) Postgres coverage. `copy.db.feature`: the background inserts rows into every moved table through
  the typed Drizzle tables (`copy-db-rows.ts` helper beside the steps), "Every moved table holds rows" asserts it, the
  existing write-back scenarios then cover all 27; new "Export, load and verify end to end between two databases"
  runs the three commands from a source marked `test` to a target marked `prod` with gcs store descriptions, memory
  stores and two API bases, and checks `verify: ok`, equal tables, rebased URLs and the active requirement version.
  `docs/content-copy.md` and the runbook: (e) fixed.
- [X] T008 [US7] (h) Runbook. `docs/prod-cutover-runbook.md`: the container command with a bundle volume, a backup
  before apply, the API restart after the load, the undo, the unknown-commit case, the new flags in every step;
  `docs/content-copy.md` the same in its sections; both notices keep (a) to (h), all marked fixed, and stay.
  Scenarios: none new (documents only); lint and the document tests run.

## Phase 4: Living documents (one commit each)

- [X] T009 `docs/specs/PRD.md`: R-50 (requirement lists move, stores, API base, row contents); Status, Last updated,
  change-log line.
- [X] T010 `docs/specs/DEVSPEC.md`: section 33 (commands, exit code 5 covers stores) and 33.1; Status, Last updated,
  change-log line.
- [X] T011 `docs/specs/TESTSPEC.md`: section 34 counts, section 41 gap, R-50 row; Status, Last updated, change-log line.

UISPEC is unchanged (no screen changes).

## Phase 5: Independent review of pull request #106 (one commit each)

- [X] T012 (R1, R6) API-made URLs found in every version: `api-base.ts` compares `resolved` with `data` instead of
  reading `app_content_references`, and requires `<base>/api/`. Scenarios: two versions of one content under one
  schema (the older without reference rows) checked at export, rebased at load, `ok` at verify; a too-short base
  refused; the Postgres end-to-end fixture gets an older version.
- [ ] T013 (R2) The target's API base: `--api-base` required on a marked target (no `PUBLIC_API_BASE` fallback); a
  target base equal to the source's refused (exit 5) when the source deployment is set and is not the target's
  marker; the verify the same. Scenarios in `copy-load`, `copy-verify` and `copy-commands`.
- [ ] T014 (R4, R5) The load: the unknown-commit advice names the tables and the "another load is running" case; an
  existing file is compared on content type and Cache-Control too. Scenarios in `copy-load`.
- [ ] T015 (R8) The export reads the schema head and the deployment marker inside its read snapshot. Scenarios in
  `copy-plan` (memory port) and `copy-commands`.
- [ ] T016 (R9) A `local` store is refused whenever the bundle's source kept that store in GCS. Scenarios in
  `copy-load`.
- [ ] T017 (R3, R4, R7) Runbook and `docs/content-copy.md`: verify straight after the apply, what the restart and the
  backfill change afterwards, undo removing the backfill's files, exit 8 and the busy lock in the unknown-commit
  section, the missing exit codes of steps 2 and 4, `--api-base` required on prod. Documents only.
- [ ] T018 `docs/specs/DEVSPEC.md` section 33.1; Status, Last updated, change-log line.
- [ ] T019 `docs/specs/TESTSPEC.md` section 34 counts and text, section 1; Status, Last updated, change-log line.

`docs/specs/PRD.md` and `UISPEC.md` stay unchanged by this phase: R-50's wording already covers the changes.

## Dependencies

T001 → T002 → T003 → T004 → T005 → T006 → T007 → T008 → T009 → T010 → T011 (each changes files the next reads).

## Parallel Example

None: one agent, one gate process at a time.

## Implementation Strategy

Findings first in the order that keeps each commit green: the port change (T001) before the reads that use it, the
plan change (T002) before digests cover the new tables, the manifest version (T003) before the fields T004 and T005
add, file handling (T006) after the load's checks settle, the Postgres scenarios (T007) once the commands are final.

## Notes

- Exactly one commit per task (code + tests + `[X]`).
- Checkpoints are agent self-checks, not human review stops.
