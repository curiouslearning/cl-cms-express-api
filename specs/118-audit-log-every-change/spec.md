# Feature Specification: Audit log of every change through the web app and MCP

**Feature Branch**: `118-audit-log-every-change` (from `origin/develop` at `cb51046`)

**Created**: 2026-12-22

**Status**: Clarified and analysed by the agent; building.

**Input**: GitHub issue #118 in curiouslearning/cl-cms-express-api ("Audit log: every change through the web app and
MCP"). #63 built the audit log for Publish and rollback, and #122 added promote and move back; this issue widens it to
every write, made through the web app (a signed-in session), a bearer token on REST, or an MCP tool.

**Issue**: #118 in curiouslearning/cl-cms-express-api; the folder number matches it.

**Roadmap**: beyond roadmap feature **F14** (Human-only publish: audit log, Stage 3) as staged. The staged plan names
the audit log of publish, promote and demote only (decided 16 Dec 2026, #63); the issue says this widening is later
work, beyond F14 as staged.

**Requirements touched**: changed **R-42** (every write is now an audit entry, not only per-table fields), **R-54**
(the log gains `change` entries and the `record` filter) and **R-56** (accept, discard and a token's draft writes are
now in the audit log). Read and unchanged: R-04, R-05, R-34, R-55.

**Scope of this branch**: the issue's first part, "API: log every write, coverage test, read routes". The other two
parts are not built here (see Clarifications): the web history panel per record, and moving the older `*_by` fields
from emails to user ids.

## Plain language

Every change anyone makes to the CMS, in the web app or through an AI client (MCP), now adds one line to the audit log:
who made it, when, how (signed in, with a token on the API, or through MCP), what they did (the operation, such as
"change a word" or the MCP tool's name) and which records it touched. Nothing of what they sent is kept. Changes that
did not happen (refused, invalid or failed requests) add nothing. An admin reads these lines in the existing audit log
and can ask for every line about one record, which is what a history panel per record will show.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every change through the web app leaves a line (Priority: P1)

A person signed in to the web app (or a client using a bearer token on the REST API) creates, changes or deletes
something. One `change` entry is added with the person, the time, how they were signed in, the operation, the path,
the records it touched and the HTTP status.

**Why this priority**: the issue's goal: every change is recorded, who, what and when.

**Independent Test**: a probe route behind the signed-in guard answers each kind of outcome; read the log as an admin.

**Acceptance Scenarios**:

1. **Given** an editor signed in, **When** they change a record and the API answers 2xx, **Then** the log holds one
   `change` entry, `succeeded`, with their user id and email, `via: session`, the operation (`PATCH
   /api/words/{id}`), the path, the record ids from the path and the status.
2. **Given** a create that answers 201 with a `Location`, **Then** the entry's records include the new record's id.
3. **Given** a request that is refused or fails (4xx or 5xx), or a read, **Then** no entry is added.
4. **Given** a write made with a bearer token on REST, **Then** the entry says `via: bearer` and names the token's
   owner, never the token.
5. **Given** an operation that only checks and changes nothing (a dry run, a validation, a prepare), or one that
   records its own entry (Publish, rollback, promote, move back), **Then** no `change` entry is added.

### User Story 2 - Every change through MCP leaves a line (Priority: P1)

An AI client calls an MCP write tool that changes something. One `change` entry names the token's owner, `via: mcp`,
the tool and the ids it touched.

**Independent Test**: call every registered write tool once with its sample input; each changing tool leaves exactly
one entry.

**Acceptance Scenarios**:

1. **Given** an edit token, **When** a write tool succeeds and reports what it touched, **Then** one entry with
   `operation` the tool's name and those ids.
2. **Given** a tool error, a read tool, a check-only tool or a call that touched nothing (a dry run), **Then** no entry.

### User Story 3 - A test fails when a new write is not logged (Priority: P1)

**Acceptance Scenarios**:

1. **Given** the API's contract document, **When** a documented write is added on a mount that does not record
   changes (a public one), or a check-only exception names an operation that does not exist, **Then** the coverage
   scenario fails, naming it.
2. **Given** the MCP registry, **When** a write tool is added, **Then** the "every write tool" scenario fails until it
   has a sample, and fails if its successful call leaves no entry (unless it is listed as check-only).

### User Story 4 - An admin reads a record's history (Priority: P2)

An admin asks the audit log for every entry about one record (`record=<id>`), newest first, optionally only `change`
entries (`kind=change`).

**Acceptance Scenarios**:

1. **Given** entries touching records `w1` and `w2`, **When** an admin reads `?record=w1`, **Then** only the entries
   whose records include `w1`.
2. **Given** an editor, contributor or a bearer token, **Then** the read is refused as today (R-54).

### Edge Cases

- The audit store is down: the change still answers as it would have; the entry is retried three times and then goes
  whole to the error log (#63's rule, unchanged).
- A request whose path names a record that does not exist answers 404: no entry.
- A bulk MCP import touching many assets: one entry listing every id it created or changed.
- A route mounted under several features at the same path (`/api/languages`): the operation is the route's own
  template, so the entry names the exact route.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every POST, PUT, PATCH or DELETE that a signed-in or session-only mount answers with a 2xx status MUST
  add one `change` entry before the answer is sent, except the listed check-only operations and the four actions that
  record their own entries.
- **FR-002**: Every successful MCP write tool call that reports touched ids MUST add one `change` entry before the
  tool answers, except the listed check-only tools.
- **FR-003**: A `change` entry MUST hold: the actor's user id and email, `via` (`session`, `bearer` or `mcp`), the
  operation (`<METHOD> <contract path>` or the tool name), the request path (REST only), the record ids (path
  parameters and a created record's id from `Location`; for MCP the ids the tool reported), the status (REST only), the
  time and outcome `succeeded`. It MUST NOT hold a request body, a token or a file.
- **FR-004**: Refused, invalid and failed requests, reads, signing in and out, the OAuth endpoints and the public routes
  MUST NOT add an entry.
- **FR-005**: `GET /api/audit-log` MUST accept `kind=change` and `record=<id>` (entries whose records include the id),
  and every entry MUST carry `change` (the fields above, or null for the older kinds). Who reads it is unchanged
  (admins, signed-in session only).
- **FR-006**: A scenario MUST fail when a documented write is on a mount that records no changes without being listed
  with its reason, or when the list names an operation the contract does not have; and when a write tool's successful
  sample call leaves no entry without being listed as check-only.
- **FR-007**: Writing a `change` entry MUST follow #63's best effort rule (three tries, then the error log) and never
  change the answer of the change it records.
- **FR-008**: The schema change MUST be expand/contract: the previous image keeps working on the new schema.

### Key Entities

- **Change entry**: an audit entry of kind `change`: actor, via, operation, path, records, status, time.

## Success Criteria *(mandatory)*

- **SC-001**: 100% of documented REST writes are either recorded or listed with a reason, checked on every test run.
- **SC-002**: 100% of MCP write tools leave one entry per changing call, or are listed as check-only, checked on every
  test run.
- **SC-003**: An admin finds every recorded change to one record with one read.

## Clarifications

### Session 2026-12-22 (clarify, answered by the agent from the issue, the code and the living documents)

- Q: Who may read the wider log, and export it? → A: **Unchanged: admins, with a signed-in session only (R-54,
  decided 2026-12-19); no export.** The issue lists "who can see and export the wider log" as to decide; this branch
  takes no new decision: it keeps the existing rule, which a later decision can widen with one role change. Export
  stays open. **Open for the project owner.**
- Q: How long are entries kept? → A: **Unchanged: forever (no route or job deletes one); retention stays open** (R-54
  and the issue). **Open for the project owner.**
- Q: Are reads logged? → A: **No.** The issue says every change, every write.
- Q: What does a refused or failed attempt record? → A: **Nothing**, for `change` entries: nothing changed. This
  follows R-54's rule that refusals before an action begins are not entries; Publish, rollback, promote and move back
  keep their own entries with every outcome, as before.
- Q: Where is the change logged: per write in each feature, or once per request? → A: **Once per request**, at two
  seams that every write already passes: the REST mounts (a handler `buildCms`'s mounts get in `createAppWithCms`) and
  the MCP registry's `callTool` (a port, `onWrite`). New routes and tools are logged without feature code, which is
  what lets a test prove coverage. DEVSPEC section 19's note from #120 (accept, discard and the draft-mode writes) is
  answered by this: they are REST and MCP writes like the others.
- Q: "Written with the change itself": same transaction? → A: **No: written before the answer, after the change,
  best effort** (#63's rule, DEVSPEC 40.2). One transaction across every repository would need a unit of work in every
  feature; the issue's own #63 used the same words and was built this way.
- Q: Which operations change nothing? → A: listed with their reason in `audit-log.coverage.ts`: `POST
  /api/manifests/validation`, `POST /api/apps/{id}/schema/check`, `POST /api/apps/{id}/contents/{contentId}/resolve`,
  `POST .../versions/prepare`, the requirements dry runs, `POST /api/ui-texts/import/preview`; the MCP tools
  `apps_check_schema`, `app_contents_resolve`, `app_contents_prepare_version`, `requirements_dry_run`. Their own
  entries: `POST /api/revisions`, `POST /api/revisions/{number}/rollback`, `POST /api/game-manifests/{id}/promotion`
  and `/demotion`. Public and token mounts: sign-in and out, the OAuth endpoints, `POST /api/mcp` (logged per tool).
- Q: How is a record identified across REST and MCP? → A: **By its ids, untyped**: the path's parameter values (and a
  created record's `Location` id) or the ids an MCP tool reports (`ctx.touched`). A language code or slug can be a
  parameter of several routes; a record's history then includes the changes under it (a language's apps). Known
  limit, recorded in DEVSPEC.
- Q: Should the web history panel be built here? → A: **No, not in this branch.** It sits "on top of the audit log page
  from #63", whose web part is not built yet (R-54: "no web page yet"), and who may see a record's history is the open
  decision above (admins only today, which would hide it from editors). The API's `record` filter is what it will
  read. The web repo only refreshes its contract snapshot for the changed `AuditEntry`.
- Q: Should the `*_by` fields move from emails to user ids here? → A: **No, a follow-up.** It changes about 28 columns
  in 12 features and every answer that shows them (the web app shows the emails), so it needs its own expand/contract
  plan and web change; it also overlaps the `apps` files another branch (#55) is changing now. Left open in the report.

### Session 2026-12-22 (analyze, answered by the agent)

- Q: Does every FR have a task? → A: FR-001, FR-003, FR-004 in T004; FR-002 in T005 and T006; FR-005 in T002 and T003;
  FR-006 in T004 (REST coverage) and T006 (MCP coverage); FR-007 in T003 (the recorder's `recordChange` reuses
  `record`'s tries); FR-008 in T001.
- Q: Do existing scenarios that count entries break? → A: those that read the log after REST writes narrow by kind
  where needed; checked in T004.
- Q: Constitution conflicts? → A: none: features stay apart (the MCP feature gets a port, `app.ts` wires it), types
  come from the schema, tests first, migration with its down.

## Assumptions

- The existing audit log table, its read route and its admin-only, session-only rule (R-54) are kept and extended.
- The test-header identity used in tests counts as a session.
