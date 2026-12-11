# Feature Specification: Copy content from test to prod

**Feature Branch**: `084-content-copy` (from `origin/develop` at `2cc80f2`)

**Created**: 2026-12-11

**Status**: Ready (clarified by the agent from the issue and the living documents; see Clarifications)

**Input**: Git Issue #84 "Copy content from test to prod": a repeatable recipe moves the content on test to the new
prod environment once, at cutover phase 3. Tasks M1 to M3 of the Cutover Plan's Data migration tab.

**Issue**: #84 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: new **R-50** (copy content between environments: bundle, dry run, apply, verify report,
runbook). R-44 (database operations) is kept as it is; the new commands sit next to the other operator commands.

**Scope**: this repository only. The web app does not change. The real prod run waits for #50 and is done by a
person; this change builds and tests the tooling and writes the documents.

## Overview

The CMS will get a production environment (#50). Its content must start as a copy of what staff built on test:
languages, the language library and its recordings and pictures, engines, apps with their schemas and gameplay data,
the uploaded game files and their extracted packs and icons, and each language's app list. It is a one-off move, done
again only if a trial fails, so it is a **recipe, not a sync**: export the source's content into a **bundle** (table
data, media files, checksums), then **load** the bundle into the target, first as a dry run that writes nothing, then
for real. A **verify report** compares the target with the bundle, and a **runbook** tells the person doing the
cutover each step.

## Words used in this spec

- **Source**: the environment the content comes from (test). **Target**: the one it goes to (prod, or a throwaway
  database for a trial).
- **Bundle**: a folder holding the moved tables' rows, the media files they point to, and a manifest with every
  table's row count and every file's size and checksum.
- **Moved content**: the tables and files listed in FR-002. Everything else stays behind.
- **Marked database**: a database carrying a deployment name (`CMS_DEPLOYMENT`, R-44), such as `test`.

## Clarifications

### Session 2026-12-11 (answered by the agent from the issue and the living documents; no human was asked)

- Q: Which tables are "moved content"? → A: The issue's list, mapped to tables: languages; the library (graphemes,
  phonemes, letter sounds, words and their sounds, syllables, sentences, UI text, the registry, snapshots and their
  items); engines, books and their slug reservations; content items (game files) and their version counters; apps,
  schema versions and activations, gameplay documents, their versions and references; each language's app overrides.
- Q: Are asset requirements (R-26, R-27) moved? → A: **No.** The issue's list does not name them, and the schema marks
  them as the CLT-129 POC; the issue says POC data does not move. Flagged for the user: if prod needs them, they are
  imported again on prod (requirements have an import source) or added to the copy in a later change.
- Q: How are QA fixtures left out? → A: Test has no marker for QA data. The export takes `--exclude-language <code>`
  (repeatable): the language and every row that belongs to it (its library, gameplay documents, packs, app overrides)
  stay behind. The person names the QA languages in the runbook.
- Q: Are revisions (publish history) moved? → A: No. Prod publishes its own first revision (runbook step "publish
  every live language"); test's published files are not copied.
- Q: Can the load merge into a target that already has content? → A: No. The load refuses a target where any moved
  table holds a row: one copy into an empty target, matching "once, at cutover". A failed apply rolls its table
  writes back, so the target stays empty and the load can run again.
- Q: What about "who" columns (uploaded by, created by, approved by)? → A: They are history and move unchanged. The
  users table does not move; staff are invited on prod by hand.
- Q: Does the load need the same schema? → A: Yes. The bundle records the source's schema head; the load refuses a
  target at a different head (migrate it first, with the same image).
- Q: What if a row points to a file that is not in the store? → A: The export stops and lists the missing files,
  unless `--allow-missing` is given; then the bundle lists them and the load and verify report show them.
- Q: What is "the cross-check before Publish"? → A: Comparing, language by language, what Publish would produce on the
  target with what it produces on test, using the existing Publish preview (R-33) and the language asset set (R-28).
  The verify report prints source and target counts per language; the preview comparison is a written step in the
  runbook, because it runs through the API with a signed-in editor.
- Q: Who signs off the verify report for each language? → A: Still open in the issue; the runbook leaves a sign-off
  column for a named person per language and does not decide who.

### Session 2026-12-11 (speckit-clarify pass, answered by the agent)

- Q: What form does the verify report take? → A: Plain text on standard output, one line per table, language and
  difference, ending with a summary line; the person saves it (`> verify.txt`) and attaches it to the cutover record.
- Q: Does a bundle hold anything secret? → A: No secrets: tokens, sessions, OAuth data and users stay behind. It does
  hold staff emails in "who" columns, so it is handled as internal data (a private bucket or the operator's machine,
  deleted after the cutover). The runbook says so.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Export the source's content into a bundle (Priority: P1)

An operator runs the export against test. It reads only, and writes a bundle folder holding the moved tables, every
media file they point to (from the private uploads store and the public content store), and a manifest with counts and
checksums.

**Why this priority**: nothing can be loaded without a bundle, and the export alone already lets the team inspect what
would move.

**Independent Test**: export from in-memory tables and stores into a temporary folder and check the manifest, files
and checksums.

**Acceptance Scenarios**:

1. **Given** a source with languages, library rows with recordings, engines, content items with packs and icons, apps
   and gameplay documents, **When** the operator exports, **Then** the bundle holds one file per moved table, every
   referenced media file, and a manifest whose counts and checksums match.
2. **Given** a source with users, sessions, MCP tokens, upload claims, previews, revisions and requirements, **When**
   the operator exports, **Then** none of them is in the bundle.
3. **Given** `--exclude-language qa`, **When** the operator exports, **Then** language `qa` and every row and file that
   belongs to it are left out, and the manifest names the excluded language.
4. **Given** a row that points to a file the store does not have, **When** the operator exports without
   `--allow-missing`, **Then** the export fails, names the file, and leaves no complete bundle.
5. **Given** an output folder that is not empty, **When** the operator exports, **Then** it refuses before writing.

---

### User Story 2 - Load a bundle with a dry run, then apply (Priority: P1)

An operator loads the bundle into the target. By default it is a dry run: it checks the bundle's checksums, the
target's schema head, that the target is empty, and what files are already there, and reports what it would write.
Only `--apply` writes: files first (create-only), then every table in one transaction.

**Why this priority**: this is the copy itself, and the part that can damage an environment, so its guards matter most.

**Independent Test**: load a bundle from a temporary folder into in-memory tables and stores, dry run then apply.

**Acceptance Scenarios**:

1. **Given** a valid bundle and an empty target, **When** the operator loads without `--apply`, **Then** nothing is
   written and the report lists the rows and files that would be written.
2. **Given** the same, **When** the operator loads with `--apply`, **Then** every row and file is in the target and
   the report says what was written.
3. **Given** a target where a moved table holds a row, **When** the operator loads (dry run or apply), **Then** it
   refuses, naming the table, and writes nothing.
4. **Given** a bundle whose file or table checksum does not match its manifest, **When** the operator loads, **Then**
   it refuses and writes nothing.
5. **Given** a target at a different schema head, **When** the operator loads, **Then** it refuses and writes nothing.
6. **Given** a marked target, **When** the operator applies without `--deployment <its name>`, **Then** it refuses and
   writes nothing; with the right name it proceeds.
7. **Given** a target marked with the same deployment the bundle came from, **When** the operator loads, **Then** it
   refuses (a bundle is never loaded back into its source).
8. **Given** a target store that already holds a bundle file with the same checksum, **When** the operator applies,
   **Then** that file is skipped; with a different checksum the load refuses before writing anything.
9. **Given** a table write that fails during apply, **Then** no row is left in the target (the transaction rolls back)
   and the files written are reported; running the load again skips them.

---

### User Story 3 - Verify the target against the bundle (Priority: P2)

After the load, the operator runs the verify report: every moved table's row count in the bundle against the target,
the same counts per language, and every bundle file's presence and checksum in the target stores. It reads only.

**Why this priority**: it is how the person signs off the copy before Publish, but the copy can happen without it.

**Independent Test**: verify in-memory targets that match, and ones with a missing row or a changed file.

**Acceptance Scenarios**:

1. **Given** a target loaded from the bundle, **When** the operator runs verify, **Then** every table, language and
   file is reported as matching and it exits 0.
2. **Given** a target missing a row or a file, or with a file whose checksum differs, **When** the operator runs
   verify, **Then** the report marks the difference and it exits 1.

---

### User Story 4 - Follow a written runbook and checklists (Priority: P2)

The person doing the cutover follows a runbook in this repository: freeze test, export, dry-run load, apply, verify,
cross-check each language's Publish preview against test, publish every live language, switch authoring to prod,
invite staff. An offline play checklist says what to try on a phone before signing off a language.

**Why this priority**: the real run is done by a person, once; the order of the steps matters.

**Independent Test**: read the documents; every command they name exists in the CLI.

**Acceptance Scenarios**:

1. **Given** the runbook, **When** a person follows it, **Then** each step names the command or page, what to check,
   and what to do if it fails.

### Edge Cases

- An empty source exports an empty bundle; loading it changes nothing and verify matches.
- A language excluded by name that does not exist: the export refuses (a typo must not silently move QA data).
- A bundle key that would escape the bundle folder (`..`) or is not a valid store key: refused when exporting and
  loading.
- A pack whose rows say it is extracted but whose files are missing: a missing file, as in Story 1 scenario 4.
- Identity and serial counters (`seq`) on the target continue after the copied rows, so the next upload on prod does
  not collide.
- Two loads at once on the same target: the second refuses (a lock held for the whole apply).
- Running against the local stack (`localhost:5710`/`5711`) or a real bucket is never done by tests; the commands
  themselves only connect where `DATABASE_URL` and the store settings point.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The CLI MUST offer `copy-export`, `copy-load` and `copy-verify` next to the other operator commands.
- **FR-002**: The export MUST include exactly these tables: `languages`, `graphemes`, `phonemes`, `grapheme_sounds`,
  `words`, `word_segments`, `syllables`, `sentences`, `ui_texts`, `library_assets`, `library_snapshots`,
  `library_snapshot_items`, `engine_slugs`, `core_slugs`, `engines`, `cores`, `content_items`,
  `content_item_versions`, `apps`, `app_schema_versions`, `app_schema_activations`, `app_contents`,
  `app_content_versions`, `app_content_references`, `language_app_overrides`. Every other table of the schema MUST be
  listed as staying behind, with a reason, and a test MUST fail when a table is in neither list.
- **FR-003**: The export MUST include every private-store file a moved row points to (letter pictures, recordings,
  uploaded ZIPs, language pack icons) and, for each moved content item, its public pack files and public icon.
  Published language files and the index (`static/v2/`) MUST NOT be included.
- **FR-004**: The bundle manifest MUST record the format version, when and from which deployment and schema head it was
  exported, the excluded languages, each table's row count and SHA-256, and each file's store, key, size, content type
  and SHA-256.
- **FR-005**: `--exclude-language <code>` (repeatable) MUST leave out the language and every row tied to it, directly
  or through its parent row, and the files those rows point to. An unknown code MUST be refused.
- **FR-006**: The export MUST only read the source and MUST refuse an output folder that exists and is not empty.
- **FR-007**: The load MUST default to a dry run and write only with `--apply`.
- **FR-008**: Before writing anything, the load MUST check, in this order, and refuse on failure: the flags; the
  bundle manifest and every checksum; the target's deployment marker against `--deployment` (as `db:rollback` does);
  that the target is not the bundle's source deployment; the target's schema head equals the bundle's; every moved
  table on the target is empty; every bundle file already in a target store has the same checksum.
- **FR-009**: The apply MUST write files first (create-only, public files with the immutable cache time), then every
  table in one transaction, then move identity and serial counters past the copied rows. It MUST hold a lock so two
  loads cannot run at once.
- **FR-010**: The verify MUST report, per moved table and per language, the bundle's and the target's row counts, and
  for every bundle file whether the target store has it with the same checksum, plus the bundle's missing files. It
  MUST only read, MUST print plain text with a final summary line, and MUST exit 1 when anything differs.
- **FR-011**: Refusals MUST use the db CLI's exit codes: 2 usage, 5 deployment, 7 schema head, a new 8 for "target not
  empty or bundle file conflict"; a checksum mismatch, a missing file, or a failed write exit 1.
- **FR-012**: Documents MUST be added: the copy recipe and verify report (with the cross-check before Publish and an
  offline play checklist), and the prod runbook (freeze test, run the copy, verify, publish every live language,
  switch authoring, invite staff).

### Key Entities

- **Bundle manifest**: format version, created at, source deployment and schema head, excluded languages, tables
  (name, rows, sha256), files (store `uploads` or `content`, key, bytes, content type, sha256), missing files.
- **Copy plan**: the ordered list of moved tables, how each row belongs to a language (a column, or its parent row),
  which columns point to private-store files, and the tables that stay behind with their reasons.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A trial copy into an empty target ends with verify reporting zero differences in tables, languages and
  files.
- **SC-002**: No automated test connects to a real database, bucket or deployed environment; every guard in FR-007 and
  FR-008 has a scenario that shows nothing is written when it refuses.
- **SC-003**: A person can run the whole cutover from the runbook alone, with every command named there present in
  the CLI.
- **SC-004**: Adding a table to the schema without deciding whether it moves fails the tests.

## Assumptions

- Test and prod run the same image, so the schema heads match after `db:migrate` on prod.
- The bundle is moved between machines by the person (for example `gcloud storage cp`); copying it is not part of the
  tool.
- The bundle can hold several gigabytes of packs; the person runs the export where there is room. Files are read and
  written one at a time.
- Requirements (R-26, R-27), manifests and delivery status (old model), publish revisions, previews, users, sessions,
  MCP tokens and OAuth data, upload claims and pending pack deletions stay behind (FR-002).
- The trial run from test into a throwaway database (the issue's fourth part) is done by a person; it is not part of
  this change, because this change is built and tested on mocks only.
- Each game's content on test comes from its source repository through upload scripts and is then edited in the CMS
  (decided 11 Dec 2026); the copy moves the result as it is on test.
