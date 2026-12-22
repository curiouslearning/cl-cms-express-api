# Feature Specification: The contract, the README and the db failure lines say what the API does (issue #152)

**Feature Branch**: `152-contract-readme-errors` (from `origin/develop` at `a983467`)

**Created**: 2026-12-22

**Status**: Ready (clarified and analysed from the issue, the code and the living documents; see Clarifications)

**Input**: GitHub issue #152 in curiouslearning/cl-cms-express-api ("API contract, README and one error message out of
date"). Goal: the API contract and the README say what the API does on `develop`. Parts: `displayNameNative` in the
contract; the Activity library's "newest" text in the contract; the backfill step in the README's "Getting started";
the `db:copy-export` error wording.

**Issue**: #152 in curiouslearning/cl-cms-express-api; the folder number matches it. Hardening, found while testing
`develop`; not a roadmap feature.

**Requirements touched**: R-06 (languages: the contract describes create and edit), R-21 (the Activity library's
tiers), R-41 (the API matches its OpenAPI contract), R-44 (operators run the one-off catch-ups, `backfill-packs`
among them, and read a command's failure), R-50 (the content copy's `copy-export`). No requirement changes; the
contract, the README and one failure line catch up with what the code does.

**Scope**: this repository only: `docs/openapi.yaml` (four descriptions), the two code comments that describe the same
`TierSummary`, `README.md` ("Getting started"), the db command's failure line (`describeFailure` in
`src/shared/db/cli.ts`, with the rule next to `describeDatabaseError` in `src/shared/db/startup.ts`), and the DEVSPEC and
TESTSPEC. No route, answer, stored data, table, migration or exit code changes.

## Clarifications

### Clarify (from the issue, the code and the living documents)

- **Which failures get the database hint.** Only a failure of the database itself: the error, or one of its causes
  (up to five deep, as `describeDatabaseError` reads them), carries a Postgres SQLSTATE `code`, or one of the network
  codes `describeDatabaseError` explains (`ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, `EHOSTUNREACH`, `ECONNRESET`), or
  is pg-pool's connect timeout (it has no code and is known by its message, as `describeDatabaseError` already finds
  it), or is drizzle's query error (`DrizzleQueryError`): drizzle wraps every failed query, so a connection closed
  while connecting, which carries no code, is still the database's, as DEVSPEC 6.8 counts a database error.
  Everything else keeps its own message after `db:<command>: failed:`. Until now any error with a `code` or a
  `cause` was treated as a database error, so a file `copy-export` could not write (`EACCES`, `ENOENT`) read
  `database error: EACCES: …`.
- **How a SQLSTATE is told from a system error code.** A SQLSTATE is five digits or capital letters whose class starts
  with a digit or with `F`, `H`, `P` or `X` (PostgreSQL's list of error codes). Node's system error codes start with
  `E`, and some are five capital letters too (`EPERM`, `EROFS`, `EBUSY`), so the length alone is not enough. Node's
  own codes (`ERR_…`) do not match either.
- **The pool timeout stays a database error.** Drizzle wraps pg-pool's "timeout exceeded when trying to connect" (and
  pg's "Connection terminated due to connection timeout") in its query error; neither carries a code. Today they reach
  the hint through the `cause`; the new rule keeps them by their message, so the hint naming
  `PG_POOL_CONNECT_TIMEOUT_MS` stays.
- **The Cloud SQL connector's own failures.** `openDatabase` wraps them as "Cloud SQL connector could not open instance
  <name>: <reason>"; their codes (`ENOSQLADMIN`, `EBADCONNECTIONNAME`, …) are the connector's, not the database's. They
  keep that message, which names the connector, without the "database error:" label; a cause with a network code
  (`ETIMEDOUT`) still gets the "cannot reach" hint, as before.
- **An object store's failures.** A refusal (a GCS answer with an HTTP status, during `copy-export`, `copy-load` or
  `backfill-packs`) carries no SQLSTATE: it keeps its own message, no longer labelled a database error. A network
  failure on the way to a bucket (the HTTP client's `FetchError` or `GaxiosError` with `ECONNREFUSED`) carries the
  same codes as a lost database connection, so it still reads "cannot reach Postgres", as before: the network codes
  count whichever client raised them.
- **The line stays one line with no password.** The failure line keeps `oneLine` and the prefix
  `db:<command>: failed:`; a file-system message names a path, never a credential. A refusal (`DbCommandError`) is
  unchanged, and so are the exit codes.
- **`displayNameNative` on create.** The body is trimmed, and an empty or missing native name takes the display name
  (`languages.service.ts`, `input.displayNameNative || input.displayName`). The contract's `default: ''` said the
  opposite: it is removed, and the description says what the API does. JSON Schema's `default` is a fixed value, so it
  cannot say "the display name".
- **`displayNameNative` on PATCH.** An empty value is ignored (the service sets it only when non-empty), so the native
  name cannot be cleared; the contract says so, as it already does for `displayName`.
- **The Activity library's `newest`.** It is the highest version, whatever its status (`pickLiveVersion`, used for the
  tier summary only). Since #121 a Publish ships the version each language manifest pins, not the newest; the
  language apps' `packs` description already says so. The activity library's description and
  `TierSummary.newest` say it too; `newest` itself does not change. The two code comments that describe
  `TierSummary` (`activity-library.types.ts`, `activity-library.tree.ts`) carried the same sentence and change with it.
- **Where the backfill goes in "Getting started".** After the API's first start, from a second terminal: the first
  start writes the seeded uploads' ZIPs and icons into `OBJECT_STORE_DIR` (`server.ts`, the object store's seed); the
  db commands open the store without them, so a backfill run before that reports every seeded item `missing`. A dry
  run first, then the real run, pointing to "Backfilling packs", which already gives the details.
- **Which documents change.** The DEVSPEC's section 33 gains the rule for a failure line (it lists the commands and the
  exit codes but not how a failure reads). The TESTSPEC's section 34 says which scenarios show it. PRD and UISPEC are
  unchanged: no requirement or screen changes. DEVSPEC 12.2 (create and update of a language) and 18 (the Activity
  library) already say what the code does. `docs/mcp-tools.md` is unchanged: `languages_create` takes "the REST create
  body", and `languages_update` already says an empty display name is ignored. The tool's input schema is generated
  from that body, so it gave `displayNameNative` a default of `""` too: the field is optional and described instead
  (an empty and a missing value both take the display name, as before).
- **Out of scope.** The issue's line about `specs/121-manifests-api/spec.md` ("Web app on `main`: No change needed"):
  it is not one of the issue's parts, and a merged feature folder is not edited to follow later changes (constitution,
  "Living Specs (SDAD) and Spec Kit"). The web app's texts are its own repository's.

### Analyze

- Every FR has a task: FR-001 and FR-002 in T001; FR-003 and FR-004 in T002; FR-005 in T003; FR-006 across them (no
  route, answer, table or exit code is touched); the documents in T004 and T005, and the full test's entry in the last
  task.
- The new rule is tested once, at the lowest layer that proves it: the predicate in `startup.service.feature` (one
  outline, a row per kind of failure); the wiring in `cli.service.feature` (one row: `copy-export` failing to write its
  bundle). The existing rows (a refused connection gets the hint, a plain error keeps its message, a failure without
  database settings keeps its message) stay and must still pass.
- The contract test (`contract.feature`) compares routes, security, roles and error codes, not descriptions or
  defaults; the web app's contract snapshot copies only `components.schemas`, where only descriptions change.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An operator reads the real cause of a failed db command (Priority: P1)

An operator runs `db:copy-export --out <dir>` into a folder the command may not write. The command stops, and its one
line on stderr says what failed (`EACCES: permission denied, …` with the path), not "database error".

**Why this priority**: it is the issue's only behaviour change, and a wrong label sends the operator to check a
healthy database.

**Independent Test**: `describeFailure` given a file-system error with the code `EACCES` returns
`db:copy-export: failed: EACCES: permission denied, …`; given a refused connection it still returns the "cannot reach
Postgres" hint.

**Acceptance Scenarios**:

1. **Given** a db command fails with a file-system error (`EACCES`, `ENOENT`, `EPERM`), **When** its failure line is
   written, **Then** it reads `db:<command>: failed: <the error's own message>`, with exit code 1.
2. **Given** a db command fails with a Postgres error, a refused or unreachable connection, a connect timeout, or a
   query that met a connection closed without a code, **When** its failure line is written, **Then** it carries the
   same hint or label as before.
3. **Given** an error that only wraps another error with no database code, **When** its failure line is written,
   **Then** it keeps the outer error's own message.

### User Story 2 - A client developer reads the contract and gets what the API does (Priority: P2)

A developer writing a client reads `docs/openapi.yaml`: creating a language with no native name gives one equal to the
display name; an empty native name on PATCH changes nothing; the Activity library's `newest` is the highest version,
and a Publish ships what each language manifest pins.

**Why this priority**: the contract is what clients are built from; today it says the opposite of the API on two
points.

**Independent Test**: read the four descriptions against `languages.service.ts` and `pickLiveVersion`; the contract
test still passes.

**Acceptance Scenarios**:

1. **Given** the create body's `displayNameNative`, **When** a developer reads it, **Then** it says an empty or missing
   value takes the display name, and has no `default: ''`.
2. **Given** the PATCH body's `displayNameNative`, **When** a developer reads it, **Then** it says an empty value is
   ignored, so the native name cannot be cleared.
3. **Given** the activity library and `TierSummary.newest`, **When** a developer reads them, **Then** they say `newest`
   is the highest version, and that a Publish ships the version each language manifest pins.

### User Story 3 - A developer's first local start ends with ready packs (Priority: P3)

A developer follows the README's "Getting started": migrate, seed, start the API, then the backfill (dry run first).
The seeded packs are ready, so they can be added to a manifest and published.

**Why this priority**: without the step every seeded pack is not ready (`422 PACK_NOT_READY`), and the only place
that says so is further down the README.

**Independent Test**: read "Getting started": the backfill is there, after the first start, dry run first, pointing to
"Backfilling packs".

**Acceptance Scenarios**:

1. **Given** a migrated, seeded database and an API started once, **When** the developer runs the two backfill lines,
   **Then** the seeded packs are ready.

### Edge Cases

- A SQLSTATE-looking code on a non-database error: Node's system codes start with `E`, which no SQLSTATE class does,
  so `EPERM` and `EROFS` (five letters) keep their messages.
- An error with a code that is not a string (an object store's numeric HTTP status): not a SQLSTATE; its causes are
  still read.
- The first code along the error and its causes decides, as in `describeDatabaseError`, so the hint and the decision
  read the same code.
- A failure without valid database settings keeps its own message, as before (there is no target to name).
- A value that is not an error (`throw 'boom'`) keeps its text, as before.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A db command's failure line MUST give the database hint only when the error, or one of its causes,
  carries a Postgres SQLSTATE code or one of the network codes the hint explains, is pg-pool's connect timeout, or
  is drizzle's query error around a failed query.
- **FR-002**: Any other failure MUST read `db:<command>: failed: <its own message>`, on one line, with no password and
  the exit code it has today; a file-system error such as `EACCES` from `copy-export` is never labelled a database
  error.
- **FR-003**: The contract MUST say that on create an empty or missing `displayNameNative` takes the display name (no
  `default: ''`, in the REST contract or in the MCP tool `languages_create`'s input schema), and that on PATCH an empty
  `displayNameNative` is ignored, so it cannot be cleared.
- **FR-004**: The contract MUST say that the Activity library's `newest` is the highest version, and that a Publish
  ships the version each language manifest pins, not `newest`.
- **FR-005**: The README's "Getting started" MUST run `npm run db:backfill-packs` (a dry run first) after the API's
  first start, and point to "Backfilling packs".
- **FR-006**: No route, answer, stored data, table, migration or exit code MAY change.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The new scenarios fail before the change (the file-system errors read "database error") and pass after
  it; every existing scenario of `cli.service.feature` and `startup.service.feature` passes unchanged.
- **SC-002**: The contract test passes; the four descriptions and the README say what the code does.

## Assumptions

- The network codes are the ones `describeDatabaseError` already explains; a network code outside that list (say
  `EAI_AGAIN`) keeps its own message, which names it.
