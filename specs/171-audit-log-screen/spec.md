# Feature Specification: Audit log screen for admins (API part)

**Feature Branch**: `171-audit-log-screen` (from `origin/develop` at `2f02af71`)

**Created**: 2026-12-28

**Status**: Clarified and analysed by the agent; building.

**Input**: GitHub issue #171 in curiouslearning/cl-cms-express-api ("F14 · Audit log screen for admins"): an admin
reads the audit log on a screen, filtered by person, kind of record and date, and one entry opens to show what
changed; when an entry fails to be recorded, the server writes one clear error line that operators can alert on.

**Issue**: #171 in curiouslearning/cl-cms-express-api; the folder number matches it. It follows #63 and #118.

**Roadmap**: Stage 3, feature **F14**.

**Requirements touched**: changed **R-54** (two more filters, the kind of record on each entry). Read and unchanged:
R-02, R-03, R-41, R-42. No new requirement id: the screen is the part R-54 already calls not built.

**Scope of this branch**: what the screen needs that `GET /api/audit-log` lacks, and the error line. The screen is the
web repository's branch `171-audit-log-screen-web` (its own `specs/171-audit-log-screen`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Narrow the log to one person (Priority: P1)

An admin wants to know what one person did. They ask for that person's entries, whether the person acted signed in or
through a token of theirs.

**Why this priority**: "who changed what" is the issue's goal, and the read endpoint has no filter by person.

**Independent Test**: entries by two people; ask for one of them.

**Acceptance Scenarios**:

1. **Given** entries by two people, **When** an admin reads the log with `actor=<user id>`, **Then** only that
   person's entries come back, newest first, and `total` counts only them.
2. **Given** an empty `actor`, **Then** 400 `VALIDATION_ERROR`.
3. **Given** a person's id that no entry has, **Then** an empty page with `total` 0.

### User Story 2 - Narrow the log to one kind of record (Priority: P1)

An admin wants every change to one part of the CMS (the manifests, the users, a language), whatever made the change:
the web app, a token on REST, or an MCP tool.

**Why this priority**: the issue names it, and the log's `kind` is the kind of action, not of record.

**Independent Test**: entries on words (REST), a library tool (MCP), a promote and a publish; ask for each kind.

**Acceptance Scenarios**:

1. **Given** a word changed through REST and a library tool's write through MCP, **When** an admin reads with
   `recordType=library`, **Then** both come back.
2. **Given** a promote and a manifest edited, **When** they read with `recordType=manifest`, **Then** both come back;
   `recordType=publish` gives the Publishes and rollbacks.
3. **Given** any entry, **Then** the answer names its kind of record in `recordType`.
4. **Given** an unknown `recordType`, **Then** 400 `VALIDATION_ERROR`.
5. **Given** a new write route or MCP write tool with no kind of record, **Then** a test fails and names it.

### User Story 3 - An operator is told when an entry is lost (Priority: P2)

When the store refuses an entry on every try, one error line in the server's log says so and holds the entry, and the
operators' document says which line to alert on.

**Why this priority**: the log is only trustworthy if a gap in it is noticed.

**Independent Test**: make the store refuse every write; read the server's log lines.

**Acceptance Scenarios**:

1. **Given** a store that refuses every try, **When** a change is made, **Then** exactly one line at level `error` with
   the message `audit entry not recorded` is written, holding the entry and the store's error, and the change's own
   answer is unaffected.
2. **Given** the deployment document, **Then** it names the line and how to filter for it.

### Edge Cases

- `from`, `to`, `kind` and `record` combine with the new filters: an entry must match all of them.
- An entry whose operation no longer exists in the code (a route removed later) keeps the kind its path or tool name
  gives; when none fits, `recordType` is null, and it is found only without the filter.
- A person removed from the users list: their entries stay and are found by their user id (users keep their id).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `GET /api/audit-log` MUST take `actor` (a user id, 1 to 200 characters): the entries of that person,
  whatever the credential.
- **FR-002**: `GET /api/audit-log` MUST take `recordType`, one of `language`, `library`, `app`, `engine`,
  `content-item`, `manifest`, `requirements`, `publish`, `user`, `token`.
- **FR-003**: Each entry in the answer MUST carry `recordType` (one of the above, or null when none fits).
- **FR-004**: Every write that is recorded, REST or MCP, MUST have exactly one kind of record; a test MUST fail when a
  new one has none.
- **FR-005**: The new filters MUST combine with each other and with the existing ones, and paging and `total` MUST
  count what they match, the same on the mock and on Postgres.
- **FR-006**: An entry refused on every try MUST leave exactly one `error` line, `audit entry not recorded`, with the
  entry and the error; the deployment document MUST say how to alert on it.
- **FR-007**: The access MUST NOT change: admins, signed-in session only. Nothing edits, deletes or exports entries.

### Key Entities

- **Audit entry**: unchanged as stored. Its kind of record is worked out from what is stored (the kind, the operation).

## Success Criteria *(mandatory)*

- **SC-001**: An admin can list one person's changes to one part of the CMS in a date range with one request.
- **SC-002**: Entries recorded before this change (since 23 Dec) are found by the new filters with no migration.
- **SC-003**: Every documented write route and MCP write tool that is recorded has a kind of record.

## Clarifications

### Session 2026-12-28 (answered by the agent)

- Q: Paging, the date range and a filter by kind exist already. What is missing? → A: the person and the kind of
  record. `limit`/`offset`/`total` and `from`/`to` are enough for the screen, so they stay as they are.
- Q: By user id or by email? → A: by user id. It is stable (an email can be removed and added again on the same
  account) and `GET /api/users?status=all`, which admins read, gives each id with its email, deactivated people too.
- Q: "Kind of record": the stored `records` are ids without a type. Is a column needed? → A: no. The stored operation
  says which part of the CMS was written (`PATCH /api/words/{id}`, `library_update_asset`), so the kind is worked out
  when reading. A stored column would need a migration and a backfill to find what is already in the log.
- Q: How fine are the kinds? → A: one per part of the CMS as its menu names them. Letters, sounds, words, syllables,
  sentences and UI text are one kind, `library`, because one MCP tool writes all of them and its entry does not say
  which; splitting them would hide MCP changes from the filter.
- Q: Does the error line need a change? → A: no. It was built with #63 and #118: three tries, each limited to 2 s, then
  one line `audit entry not recorded` with the whole entry, for every kind of entry, and `audit-log.service` and
  `audit-log.publish.api` already prove it (the second on the real JSON line, exactly one). What was missing is a place
  that tells operators to alert on it: `docs/deploy.md`. Creating the alert itself belongs to the infra repository.
- Q: What does "what changed" hold? → A: the operation, the path and the ids it touched (and for a Publish, the
  revision, the languages and the manifests). The log never keeps what was sent, nor the values before and after
  (decided in #118, R-54); this issue does not change that.

### Analysis 2026-12-28 (answered by the agent)

- Q: Does a filter with no index hold up? → A: yes for now. The log is weeks old; the filters read `audit_entries`
  newest first, as an unfiltered `total` already does. An index on the person would be a schema change; it is left
  until the log's size asks for it.
- Q: Can the mock and Postgres disagree on the kind? → A: both read one table of kinds, and the repository contract
  runs the same scenarios on both.

## Assumptions

- Out of scope: how long entries are kept (nothing is removed), export, an MCP tool, a filter by outcome, and a history
  panel per record.
- The API releases before the web screen that uses it.
