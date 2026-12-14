# Feature Specification: Content copy fixes before it may run against production

**Feature Branch**: `105-content-copy-fixes` (from `origin/develop` at `7579bca`)

**Created**: 2026-12-14

**Status**: Ready (clarified and analysed by the agent from the issue, the review findings and the living documents;
see Clarifications)

**Input**: Git Issue #105 "Content copy: fixes before it may run against production": fix the findings (a) to (h) of
the review of the content copy tool (Git Issue #84), listed in the "not yet cleared" notices of
`docs/content-copy.md` and `docs/prod-cutover-runbook.md`.

**Issue**: #105 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: **R-50** (copy content between environments). R-44 (database operations) is unchanged. No
route, table or migration changes.

**Scope**: this repository only. The last part of the issue (a full trial on real Postgres with a storage bucket, then
removing the "not cleared" notice) is for a person and is not part of this change: the notices stay, with each finding
marked fixed.

## Overview

The content copy (R-50) exports one environment's content into a bundle, loads the bundle into an empty environment
and verifies the target against the bundle. A review found eight problems that make it unsafe against production:

- (a) copied gameplay documents keep the source API's address in their resolved URLs;
- (b) nothing ties the file stores to the marked database, and the reports do not name them;
- (c) the requirement lists and their activations are left behind;
- (d) the verify compares counts and file bytes only, not row contents;
- (e) the Postgres test covers about 3 of the 25 moved tables and never runs export, load and verify together;
- (f) file uploads run inside the database transaction;
- (g) the export reads the tables in separate statements, not from one snapshot;
- (h) the runbook lacks the container command with a bundle volume, the API restart, an undo and the unclear-commit
  case.

This change fixes all eight.

## Words used in this spec

- **Source**, **target**, **bundle**, **moved content**, **marked database**: as in spec 084.
- **API base**: the address the API publishes its own public URLs under (`PUBLIC_API_BASE`, or the request's origin
  when it is unset). A gameplay document's resolved form holds URLs that start with it.
- **Resolved document**: the stored copy of a gameplay document version in which each library reference is replaced
  by the referenced item, its URLs made absolute with the API base (`app_content_versions.resolved`).
- **Row digest**: a checksum over a table's rows in a stable form (each row's keys sorted, rows sorted), so two
  databases holding the same rows give the same digest whatever order they return them in.

## Clarifications

### Session 2026-12-14 (answered by the agent from the issue, the review and the living documents; no human was asked)

- Q: (a) Rewrite the API base in resolved documents on load, or resolve them again on the target? → A: **Rewrite.**
  The export records the source's API base in the bundle; the load replaces it with the target's API base, only in the
  URLs that resolving put there (the `…Url` values inside the replaced references, at the paths the version's
  reference rows name). Resolving again would run the apps feature's projection on the target and could change
  documents and fingerprints; the rewrite leaves every byte as it was where the bases are equal, and touches only
  the base prefix where they differ. The reference fingerprints are computed with an empty base, so they never
  change.
- Q: (a) Where do the source and target bases come from? → A: The same setting as the API, `PUBLIC_API_BASE`, or the
  flag `--api-base <url>` (which wins). The export refuses (exit 1, listing them) when a resolved URL does not start
  with the source base, and refuses (exit 2) when resolved URLs exist but no base is known. The load and the verify
  refuse (exit 2) a bundle with resolved URLs when the target base is unknown. A source run without `PUBLIC_API_BASE`
  resolved with request origins, which may differ from document to document; the export's check catches that.
- Q: (b) How must the load prove the stores are the ones meant for the marked database? → A: Three rules, all checked
  before anything is written (the dry run too), exit 5 like the other "wrong target" refusals:
  1. A marked target (a deployment) must use the `gcs` driver: the `local` driver is refused for it. An unmarked target
     (a local or throwaway database) may use `local`. R-44 and `docs/deploy.md` say every deployment keeps its files
     in GCS buckets; no deployment marker names a local environment, so "marked" is the test for "not local".
  2. With the `gcs` driver, `--uploads-bucket <name>` and `--content-bucket <name>` are required and must equal
     `GCS_CMS_BUCKET` and `GCS_CONTENT_BUCKET`. With the `local` driver they are refused (they name buckets that are
     not in use). The operator types the bucket names, so a wrong environment file cannot satisfy the check by
     accident.
  3. The target's buckets must not be the buckets the bundle came from (recorded in the bundle), like the source
     deployment check.
  Export, load and verify reports name each store: driver and bucket (or local folder).
- Q: (c) Move the requirement lists, or a runbook step? → A: **Move them.** `engine_requirement_versions` and
  `requirement_activations` belong to engines and books, not to a language; their ids are text the app generates,
  their references (engine slug, book slug, version id) point at moved rows, and the active version is the latest
  activation by time then insertion order, which the copy keeps (the `seq` identity values move as they are). No reason
  to leave them was found. They load after `engines` and `cores`.
- Q: (d) What does the verify compare? → A: Per table: the row count and the row digest. The export records each
  table's digest in the bundle; the verify recomputes it on the target. For `app_content_versions` the expected
  digest is computed from the bundle's rows after the same API base rewrite the load does, so a correct load whose
  bases differ verifies `ok`. A table whose counts agree but whose digests differ prints `contents DIFFER`.
- Q: (d) Timestamps read as text depend on the session time zone. → A: Every copy read runs with the session time zone
  set to UTC, so source and target serialise the same instant the same way.
- Q: (f) Where do the files go, and what if the commit fails? → A: Files are written first, outside the database
  transaction, create-only (a file already there with the same bytes counts as present; with other bytes the load
  refused before writing). Then one transaction holding the copy lock checks the target is still empty and writes the
  rows and counters. If the transaction fails, no row is written, the files stay and a new load skips them. If the
  outcome of the commit is unknown (the connection dropped during commit), running the dry run again tells: exit 8
  (the tables hold rows) means it committed, exit 0 means it did not. The load's error says so.
- Q: (f) A file put that finds the key taken by a concurrent writer? → A: Read it: the same bytes count as present;
  other bytes stop the load (exit 8) before any row is written.
- Q: (g) Which snapshot? → A: The export reads every moved table in one read-only repeatable-read transaction (one
  snapshot), then reads the files. The verify reads the target's tables the same way.
- Q: Bundle format? → A: The manifest gains the source API base, the source stores and each table's digest, so the
  format version becomes **2**. A version 1 bundle is refused (exit 1) with a message to export again with this image
  (it also lacks the requirement tables).
- Q: (e) How is the Postgres test built without a local Postgres? → A: Rows for every moved table are inserted through
  the typed Drizzle tables (the compiler checks each row's columns), a test asserts every moved table holds rows, and
  one scenario runs the three commands export → load → verify between two scratch databases, the stores in memory. It
  first runs in CI's `test-db` job.
- Q: (h) The undo? → A: The target was empty before the load, so the undo is: stop the API, empty the moved tables in
  one statement, delete the bundle's files from the target buckets, start the API. The runbook gives the commands and
  takes a database backup before the apply.

### Session 2026-12-14 (analyze, answered by the agent)

- Q: Does adding two moved tables change the left-behind list's test? → A: Yes: `copy-plan.service.feature`'s
  "What the issue keeps on test stays behind" loses its `engine_requirement_versions` example, and the export's "What
  stays on test" scenario no longer names it. Both are edited in the task that moves the tables.
- Q: Does `--api-base` on export conflict with the existing flag parsing scenarios? → A: No; new examples are added
  and the existing ones keep passing.
- Q: Exit code for a store mismatch: a new one? → A: No: 5 already means "this is not the target you named"
  (`--deployment`, the source deployment). The DEVSPEC's exit-code list says 5 now covers the stores too.

### Session 2026-12-14 (independent review of pull request #106, answered by the agent)

Each finding was checked against the code first; all nine hold.

- Q: (R1) Older document versions keep source URLs, because `storeVersion` keeps `app_content_references` rows only
  for the newest version of each content and schema. Check every `...Url` anywhere, or derive the positions? → A:
  Derive them, without the references table: a `...Url` string in a version's `resolved` document is one the API made
  when the version's `data` does not hold the same string at the same place. `resolved` is `data` with each reference
  replaced by its projection (`replaceAt`), so this finds exactly the projected URLs of every version, newest or not.
  Checking every `...Url` anywhere was rejected: authored documents may hold their own `...Url` values (links to other
  sites), which the export would then refuse and the load could rewrite.
- Q: (R6) A too-short base? → A: An API-made URL must start with `<base>/api/` (the projections' URLs are `/api/...`
  paths); the export refuses any other and the load rebases only those.
- Q: (R2) The target's API base? → A: On a marked target the load and the verify take it from `--api-base` only
  (`PUBLIC_API_BASE` is not used there; exit 2 names the flag when the bundle holds resolved URLs). A target base equal
  to the bundle's source base is refused (exit 5) when the bundle's source deployment is set and is not the target's
  marker. An unmarked target (a trial) keeps the `PUBLIC_API_BASE` fallback.
- Q: (R3) Where does the verify go in the runbook? → A: Straight after the apply, before the API restart and the pack
  backfill, which may change copied rows afterwards: the start-up sync adopts contents the source had not synced yet
  (new `app_content_versions` and `app_content_references` rows, `app_contents` updated) and may save schema versions
  written by an older release; the reconcile writes the development manifest (a table that stays behind); the backfill
  writes packs and icons into the content bucket and fills `content_items` pack and icon values. On a source that ran
  the same image and was backfilled, they change nothing. Undo removes every key under `static/packs/` and
  `static/icons/` of prod's content bucket (it held none before), so the backfill's files go too.
- Q: (R4) Exit 8 in the unknown-commit advice? → A: Exit 8 naming the tables (`the target already holds content in
  ...`) means committed; exit 8 naming files is another writer; if `--apply` then says another load is running, wait
  and run the dry run again. The load's message and the runbook say the same.
- Q: (R5) An existing file with the same bytes but another content type or Cache-Control? → A: Compared: the content
  type always, the Cache-Control when the driver keeps it (the local driver does not); a difference is a conflict
  (exit 8).
- Q: (R8) Head and marker outside the snapshot? → A: The export reads both inside the read snapshot, before the
  tables (the port's snapshot also offers its SQL executor; the memory port has none).
- Q: (R9) An unmarked target with local folders? → A: A `local` store is refused whenever the bundle's source kept
  that store in GCS, marked target or not. The documented trial copies into throwaway databases and buckets, so it is
  not affected; a local-to-local trial still works.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Copied gameplay documents point at the target (Priority: P1)

An operator copies test to prod. Games on prod read gameplay documents whose audio and picture URLs point at prod's
API, not test's.

**Why this priority**: finding (a): a copied document pointing at test breaks prod when test is reset.

**Independent Test**: export a source whose resolved documents use base A, load into a target with base B, read the
target's resolved documents.

**Acceptance Scenarios**:

1. **Given** a bundle exported with API base A, **When** it is loaded into a target with base B, **Then** every URL
   inside the resolved references starts with B and every other byte of the document is unchanged.
2. **Given** base A on both sides, **When** loaded, **Then** the resolved documents are identical to the bundle's.
3. **Given** a document whose authored (non-reference) part holds a `…Url` value starting with A, **When** loaded,
   **Then** that value is unchanged.
4. **Given** a source resolved document whose URL does not start with the source base, **When** exported, **Then**
   the export fails (exit 1) naming the version and writes no manifest.
5. **Given** resolved URLs and no base known, **When** exporting or loading, **Then** exit 2 naming `--api-base`.

---

### User Story 2 - A load writes only to the stores meant for the marked database (Priority: P1)

**Why this priority**: finding (b): a load into the right database with the wrong stores silently loses the files.

**Independent Test**: load with each store configuration and flag combination.

**Acceptance Scenarios**:

1. **Given** a target marked `prod` with the local driver, **When** loaded (dry run or apply), **Then** exit 5 naming
   the local driver, nothing written.
2. **Given** the gcs driver, **When** `--uploads-bucket` or `--content-bucket` is missing or differs from the
   configuration, **Then** exit 5 naming the configured bucket.
3. **Given** the gcs driver and buckets equal to the bundle's source buckets, **Then** exit 5.
4. **Given** an unmarked target with the local driver and no bucket flags, **Then** the load runs.
5. **Given** the local driver and a bucket flag, **Then** exit 5.
6. Export, load and verify reports each name the uploads and content stores.

---

### User Story 3 - Requirement lists move with the content (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a source with requirement versions and activations, **When** exported, loaded and verified, **Then** both
   tables are in the bundle and on the target with the same rows, and each engine's active requirement version on the
   target is the source's.
2. The plan lists both tables as moved, after `engines` and `cores`, and no longer as left behind.

---

### User Story 4 - The verify compares row contents (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a target loaded from the bundle, **When** verified, **Then** every table line says `ok` and `verify: ok`.
2. **Given** a target row changed after the load (same count), **When** verified, **Then** that table's line says
   `contents DIFFER` and the verify exits 1.
3. **Given** bases A and B, **When** a correct load is verified with base B, **Then** `verify: ok`; verified with base
   A, `app_content_versions` differs.

---

### User Story 5 - Files outside the transaction, export from one snapshot (Priority: P2)

**Acceptance Scenarios**:

1. **Given** an apply, **When** files are written, **Then** no database transaction is open; the rows are written in
   one transaction after every file.
2. **Given** a file write fails midway, **Then** no row is written, the error lists the files written, and a new load
   skips them and completes.
3. **Given** the row transaction fails, **Then** no row is written, the files stay, the error lists them and says how
   to tell a committed load from one that was not.
4. **Given** the export, **Then** every moved table is read inside one snapshot.

---

### User Story 6 - Postgres coverage of every moved table, end to end (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a migrated scratch source with rows in every moved table, **When** export, load and verify run through
   the commands into a second migrated scratch database, **Then** the verify reports `verify: ok`, every moved table
   reads back equal, and the requirement activation rules hold on the target.

---

### User Story 7 - A runbook a person can follow (Priority: P2)

**Acceptance Scenarios**:

1. The runbook gives the container command with a bundle volume, the API restart after the load, a backup and an undo,
   and what to do when the commit's outcome is unknown. The notices mark (a) to (h) fixed and stay.

### Edge Cases

- A bundle of format version 1: refused, exit 1.
- A resolved document with no references (`resolved` null): unchanged.
- `--api-base` with a trailing slash: normalised as `PUBLIC_API_BASE` is (trailing `/` removed).
- A source without any resolved URL: the base may be unknown; the bundle records null and the load needs none.
- A file put refused because the key appeared meanwhile: the same bytes count as present; other bytes stop the load.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (a): The bundle MUST record the source API base. The load MUST rewrite, in `app_content_versions.resolved`
  only, the base prefix of `…Url` string values inside the references (at the paths the version's reference rows name)
  from the source base to the target base, and leave everything else byte-identical.
- **FR-002** (a): The export MUST refuse resolved URLs that do not start with the source base; export, load and verify
  MUST refuse (exit 2) when a needed base is unknown. `--api-base` overrides `PUBLIC_API_BASE`.
- **FR-003** (b): The load MUST refuse (exit 5), before writing anything: the local driver on a marked target; the gcs
  driver without matching `--uploads-bucket` and `--content-bucket`; bucket flags with the local driver; target buckets
  equal to the bundle's source buckets.
- **FR-004** (b): The bundle MUST record the source stores; the export, load and verify reports MUST name the stores.
- **FR-005** (c): `engine_requirement_versions` and `requirement_activations` MUST be moved tables (no language, no
  files), loaded after `engines` and `cores`.
- **FR-006** (d): The bundle MUST record a row digest per table; the verify MUST compare each table's count and digest
  (the expected digest of `app_content_versions` after the base rewrite) and report `contents DIFFER`.
- **FR-007** (f): The load MUST write files before and outside the row transaction, create-only and idempotent; a
  failure MUST leave no row and name the files written; the error MUST explain how to tell a committed load.
- **FR-008** (g): The export MUST read every moved table in one read-only repeatable-read snapshot; copy reads MUST use
  the UTC time zone.
- **FR-009** (e): `copy.db.feature` MUST hold rows for every moved table and run export → load → verify end to end.
- **FR-010** (h): The runbook and `docs/content-copy.md` MUST cover the container command with a bundle volume, the API
  restart, a backup and undo, and the unclear-commit case; both notices MUST stay, each finding marked fixed.
- **FR-011**: The bundle format version MUST be 2; version 1 is refused.

### Key Entities

- **Bundle manifest v2**: v1 plus `source.apiBase` (string or null), `source.stores` (uploads and content: driver
  and bucket or folder) and `tables[].digest`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A copy into a target with another API base leaves 0 resolved URLs pointing at the source.
- **SC-002**: 0 of the store-misconfiguration cases of User Story 2 write anything.
- **SC-003**: All 27 moved tables hold rows in the Postgres test, and its end-to-end run ends `verify: ok`.
- **SC-004**: A single changed column value on the target makes the verify fail.
- **SC-005**: Findings (a) to (h) are marked fixed in both notices; the notices stay until a person's trial.

## Assumptions

- The full trial on real Postgres with a storage bucket is done by a person (issue's last part).
- `test:db` cannot run on the author's machine; the Postgres scenarios first run in CI's `test-db` job.
- Deployments keep files in GCS (R-44, `docs/deploy.md`); a marked database is a deployment.
