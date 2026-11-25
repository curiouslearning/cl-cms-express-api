# Feature Specification: Backfill packs and icons of existing content items into the public content store

**Feature Branch**: `claude/clt-205-backfill-4048cf` (from `main` at `74fa79b`)

**Created**: 2026-11-25

**Status**: Ready for implementation (no open product question)

**Jira**: [CLT-205](https://curiouslearning.atlassian.net/browse/CLT-205) ("[CMS] Manifest v2 · API · Backfill script:
put existing pack versions at the public paths"), T4 of the manifest v2 plan, epic CLT-198. Depends on
[CLT-204](https://curiouslearning.atlassian.net/browse/CLT-204) (spec 028, merged). Blocks CLT-217 (prod environment).

**Roadmap**: Manifest v2 infrastructure (epic CLT-198, "Manifests and release"); not a numbered F-feature. It is what
lets the first v2 Publish (CLT-209) ship items uploaded before spec 028, which the Stage 1 work (F25, spec 033) builds on.

**Input**: the ticket (6 ACs, out of scope, technical notes, the TL decision) and Miguel's audit comment of 2026-11-20:
report language packs with no icon (CLT-238 made icons required only for new uploads; the CLT-206 app list hides an
app with no icon), and set `packBytes` ("pack ready" means `packBytes` is not null).

## Overview

Since spec 028 every upload extracts its ZIP into the public content store (`static/packs/<itemId>/files/...`, then
`static/packs/<itemId>/manifest.json`) and copies a language icon to `static/icons/<itemId>.png`, and records
`packBytes`, `packFileCount`, `iconBytes` and `iconSha256` on the row. Items uploaded **before** spec 028 have none of
that: their ZIP and icon sit only in the private uploads store, and their pack columns are null, so the app list
(CLT-206) treats them as not ready and Publish (CLT-209) cannot ship them.

This feature adds a one-off operator command, `db backfill-packs`, that walks every content item and gives each one the
same public files and row values a new upload gets, **reusing spec 028's `extractPack` and `storePackIcon`** (no second
extraction, no new path logic). It is safe to run again, has a dry run, and prints a report.

## Words used in this spec

- **Complete pack**: a pack whose `static/packs/<itemId>/manifest.json` exists (spec 028 writes it last, after every
  file, so its presence means every file is there).
- **Half-written pack**: pack files of an item without its `manifest.json` (an upload or a backfill stopped before the
  end and could not clean up).
- **Stored ZIP / stored icon**: the objects at the row's `storageKey` / `iconStorageKey` in the private uploads store.
- **Public icon**: `static/icons/<itemId>.png` in the content store.

## Clarifications

### Session 2026-11-25 (decided by the implementer from the ticket, its comments and spec 028; nothing needs Miguel)

- Q: A separate script file, or a `db` command? → A **`db` command** (`backfill-packs`), run through `scripts/db.ts`
  with the same `tsx` setup (`npm run db:backfill-packs`) and, on the VM, as `node dist/db.js backfill-packs` in the
  stack's one-off `migrate` container, which has the API's settings (database, both buckets). A second file under
  `scripts/` would not be in the production image (Vite builds `server` and `db` only). `register-library` (spec 019)
  is the precedent: a one-off catch-up for a deployed database, with `--dry-run` and `--deployment`.
- Q: How is a half-written pack found and cleaned, with no "list by prefix" in the object store? → The backfill first
  tries the extraction as a new upload would. `extractPack` writes create-only, so a half-written pack makes it fail
  with "already exists" (and it removes what it wrote itself). The backfill then deletes every key the pack would have
  (`packFilePath` of every file the stored ZIP keeps, from spec 028's own classification) and extracts again, once. The
  keys of a half-written pack are exactly those: the item id names one ZIP, and the stored ZIP never changes. No
  listing, no new store method, no new path logic.
- Q: When is an item "done", given the row and the icon too? → Three independent steps, each skipped when already
  done: the pack (skipped when its manifest exists), the public icon (skipped when it exists), the row values (skipped
  when already set). A run stopped between steps is finished by the next run: a complete pack with an empty row gets
  its row values from its stored manifest; a missing public icon is copied.
- Q: Exit code? → `0` when no item failed and none is missing its stored ZIP or icon; `1` otherwise (the report is
  printed either way), so an operator or a script sees that something needs a person. The dry run uses the same rule.
- Q: The dry run? → It reads only (the row, `exists` on the stores) and reports what a real run would do, including
  missing stored files; it does not open ZIPs, so a ZIP that a real run would refuse shows as "would extract".
- Q: Which items? → Every content item of every kind and status (development, production, superseded and the rest);
  versions and history stay as they are (the TL decision: backfill in place, no re-upload).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Existing items get their public pack, icon and row values (Priority: P1)

An operator runs the backfill once on test. Afterwards every item uploaded before spec 028 has its pack and manifest in
the content store, its icon (language packs that have one), and `packBytes`, `packFileCount`, `iconBytes`,
`iconSha256` on its row, exactly as if it had been uploaded today.

**Why this priority**: the reason for the ticket: Publish (CLT-209) and the app list (CLT-206) need these.

**Independent Test**: seed rows without pack values and their stored ZIPs and icons; run the backfill against empty
content store; compare the content store and rows with what spec 028's extraction gives for the same ZIPs.

**Acceptance Scenarios**:

1. **Given** an engine, a core and a language item without a public pack, **When** the backfill runs, **Then** each
   has `static/packs/<id>/manifest.json` and its files, produced by `extractPack` from its stored ZIP with the row's id
   and version, and the row's `packBytes` and `packFileCount` equal the manifest's `totalBytes` and number of files.
2. **Given** a language item with a stored icon, **When** the backfill runs, **Then** `static/icons/<id>.png` holds the
   stored icon's exact bytes (via `storePackIcon`) and the row's `iconBytes` and `iconSha256` match them.
3. **Given** an engine or core item, or a language item without a stored icon, **When** the backfill runs, **Then** no
   public icon is written and the row's icon values stay empty.
4. **Given** the backfill ran, **When** the stored ZIPs and icons are read, **Then** they are unchanged (nothing is
   deleted from the uploads store), and the rows' versions, statuses and every other column are unchanged.

---

### User Story 2 - It can be run again safely (Priority: P1)

The operator may run it twice, or after a run that stopped half-way (a lost connection, a killed container).

**Acceptance Scenarios**:

1. **Given** an item with a complete pack, its public icon and its row values, **When** the backfill runs, **Then** it
   is reported skipped and nothing is written to either store or the row.
2. **Given** an item with some pack files at its pack path but no `manifest.json` (half-written), **When** the backfill
   runs, **Then** those files are deleted, the pack is extracted again, and the item is reported done.
3. **Given** an item whose pack is complete but whose row values are empty (a run stopped before the row update),
   **When** the backfill runs, **Then** the pack is not rewritten, and the row gets `packBytes` and `packFileCount` from
   the stored `manifest.json`.
4. **Given** a language item whose pack is complete but whose public icon is missing, **When** the backfill runs,
   **Then** the icon is copied and the row's icon values set.
5. **Given** a language item whose public icon exists but whose row has no icon values, **When** the backfill runs,
   **Then** the row's icon values are computed from the public icon (not rewritten).
6. **Given** a backfill just completed, **When** it runs again, **Then** every item is skipped.

---

### User Story 3 - It reports what it did and what needs a person (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a run, **When** it ends, **Then** it prints one line per item (id, kind, tile and version, outcome) and a
   totals line: done, skipped, failed, missing.
2. **Given** an item whose stored ZIP is not in the uploads store, **When** the backfill runs, **Then** it is reported
   "missing" naming the stored ZIP, nothing is written for it, and the run goes on with the next item.
3. **Given** a language item whose row names a stored icon that is not in the uploads store, **When** the backfill
   runs, **Then** it is reported "missing" naming the stored icon, and nothing is written for it.
4. **Given** an item whose stored ZIP the extraction refuses (for example two files that differ only by case) or a
   store that fails, **When** the backfill runs, **Then** it is reported "failed" with the reason (spec 028's editor
   message), nothing of its pack is left behind, and the run goes on.
5. **Given** language items with no icon (`iconStorageKey` empty), **When** the backfill runs, **Then** the report lists
   them under a separate heading saying the app list hides them until they get an icon; they are still backfilled.
6. **Given** a failed or missing item, **When** the run ends, **Then** it exits 1; otherwise 0.

---

### User Story 4 - A dry run only reports (Priority: P2)

**Acceptance Scenarios**:

1. **Given** items in every state above, **When** `--dry-run` runs, **Then** neither store nor any row changes, and the
   report says per item what a real run would do ("would extract", "would copy the icon", "would set the row"),
   skipped items, missing stored files and language packs with no icon.

---

### User Story 5 - The command is safe to point at a deployed database (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a database marked as a deployment (spec 015), **When** the command runs without `--deployment <marker>`
   (or with another name), **Then** it exits 5 and changes nothing; an unmarked database refuses `--deployment`.
2. **Given** a schema that is not at this image's head, **When** the command runs, **Then** it exits 7 (6 when the
   database has a migration this image does not know) and changes nothing.
3. **Given** an unknown flag or an argument, **When** the command runs, **Then** it exits 2 with the usage line.
4. **Given** the configuration, **When** the command runs, **Then** it reads the uploads store from
   `OBJECT_STORE_DRIVER`/`OBJECT_STORE_DIR`/`GCS_CMS_BUCKET`, the content store as the API does (`data/content` or
   `GCS_CONTENT_BUCKET`) and the limits from `PACK_MAX_FILES`/`PACK_MAX_BYTES`.

### Edge Cases

- An item whose stored ZIP is over `PACK_MAX_FILES`/`PACK_MAX_BYTES`: failed with spec 028's message naming the
  setting; raise the setting for the run (environment variable) and run again.
- A complete pack whose stored `manifest.json` cannot be read or fails the spec 026 validator: failed ("the stored
  manifest is not valid"); not deleted or rewritten (it is immutable and may already be cached; a person decides).
- A public icon that exists already is trusted (it is written only from that item's stored icon, create-only).
- Two backfills at once on one environment: not supported (README says run one at a time); a clash shows as a failed
  item ("already exists"), and the next run finishes it.
- An upload running during the backfill: its item has no row yet, so the backfill never sees or cleans it.
- Items are processed one at a time, in the repository's order (newest first); each item's extraction uses spec 028's
  16 write slots.
- The stored ZIP is downloaded to a temporary file (`extractPack` reads a file), deleted after the item.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (AC1): `db backfill-packs` reads every content item. For each item without a complete pack it reads the
  stored ZIP from the uploads store and runs spec 028's `extractPack` (item id, row version, the content store,
  the configured limits); for a language item with a stored icon and no public icon it runs `storePackIcon`.
- **FR-002** (AC2, comment): it sets the row's `packBytes`, `packFileCount`, `iconBytes` and `iconSha256` exactly as an
  upload would (`packBytes` = manifest `totalBytes`; `packFileCount` = manifest file count; icon size and SHA-256).
  The repository's update accepts these four fields (mock and Postgres alike, contract scenarios).
- **FR-003** (AC3): a complete pack is not extracted again; a public icon that exists is not written again; row values
  already set are not updated. An item with nothing to do is reported skipped.
- **FR-004** (AC3): a half-written pack (extraction refused with "already exists") is cleaned (every key the stored ZIP's
  kept files map to, through `packFilePath`) and extracted once more; a second refusal fails the item.
- **FR-005** (AC3): a complete pack with empty row values gets them from its stored `manifest.json`, checked with the
  spec 026 pack manifest validator; a public icon with empty row values gets them from the public icon's bytes.
- **FR-006** (AC4): the report has one line per item and a totals line (done, skipped, failed, missing); a failed item
  names its reason, a missing item names the missing stored key; language items with no icon are listed separately.
- **FR-007** (AC4): one item's failure or missing file does not stop the run; exit code 1 when any item failed or is
  missing, 0 otherwise.
- **FR-008** (AC5): `--dry-run` writes nothing (no store write or delete, no row update) and reports what a real run
  would do.
- **FR-009**: `--deployment <name>` is required on a marked database and refused on an unmarked one (exit 5); the schema
  must be at head (exit 7 or 6); flags are checked first (exit 2). These are decided before anything is read or written.
- **FR-010**: it never deletes or changes an object in the uploads store, never deletes a key outside the item's own
  pack path, and never deletes a complete pack or a public icon.
- **FR-011** (AC6): the API README documents what it does, how to run it on test (dry run first, `--deployment test`)
  and locally, the exit codes and the report.
- **FR-012**: The work is a function of the content-items feature (`backfillPacks`), independent of the CLI and HTTP;
  the db command only parses flags, checks the database and wires the stores.

### Key Entities

- **Content item** (existing row): unchanged schema; the backfill sets `packBytes`, `packFileCount`, `iconBytes`,
  `iconSha256` (the columns of spec 028, migration 0023). **No migration.**
- **Backfill report**: one entry per item (outcome `done` | `skipped` | `failed` | `missing`, the steps taken or
  planned, a reason) and the list of language items with no icon.

## Success Criteria *(mandatory)*

- **SC-001**: After one real run on a database seeded with the fixtures (13 items, none extracted), every item has a
  valid pack manifest and non-null `packBytes`, and each language item with an icon has its public icon and icon values.
- **SC-002**: A second run reports 13 skipped and writes nothing.
- **SC-003**: A dry run leaves both stores and all rows exactly as they were.

## Assumptions

- The stored ZIPs fit in the command's memory one at a time (uploads are limited to 200 MB): the uploads store's `get`
  reads the object whole, then it is written to a temporary file.
- `PACK_MAX_FILES`/`PACK_MAX_BYTES` from the environment apply (defaults 2000 / 300 MiB), as for uploads.
- Running it on test is a Miguel action (it needs the VM's database and buckets); the migrate container already has
  the API's settings and the VM's credentials.

## Out of Scope

- Deleting old private objects (`zips/`, `icons/`) (ticket).
- Copying data between environments (T16, CLT-217) (ticket).
- Giving language packs an icon (they are only reported; CLT-238).
- Listing or sweeping orphan objects that no row points at.
- Any HTTP route or CMS screen.
