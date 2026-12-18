# Feature Specification: Audit log for Publish and rollback

**Feature Branch**: `63-publish-audit-log` (from `origin/develop` at `dcdd7c1`)

**Created**: 2026-12-19

**Status**: Clarified and analysed by the agent; building.

**Input**: GitHub issue #63 in curiouslearning/cl-cms-express-api ("F14 · Human-only publish: audit log"), the
publish part. Scope decided on 16 Dec 2026: the audit log records publish, promote and demote; logging every write is
#118 (later, not built here). Promote and move back come with #122 (manifest states), which will call the same port.
Roadmap: CMS Product Features, Stage 3, F14.

**Issue**: #63 in curiouslearning/cl-cms-express-api; the folder number matches it.

**Requirements touched**: new **R-54** (the audit log of Publish, rollback, promote and demote); changed **R-42** (its
"no separate audit log" note now points at R-54) and **R-34** (each Publish and rollback is logged). Read and
unchanged: R-02, R-05, R-32, R-41, R-43, R-44.

## Plain language

Every time someone presses **Publish**, or rolls the apps back to an earlier revision, the CMS writes one line in an
**audit log**: who did it, when, what went out (which languages, and which manifest and manifest version each came
from, and the number of the revision it recorded), and whether it worked; when it did not, the reason. Lines are only
ever added: nothing changes or deletes one. An admin can read the log a page at a time, newest first, and narrow it to
one kind of action and a time range.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every Publish and rollback leaves a line (Priority: P1)

An editor publishes, or rolls back. Whatever happens (it works, it is refused, it fails half way), one line is added to
the audit log with the person, the time, what was sent and the outcome.

**Why this priority**: F14's point is that publishing to learners is a human act that can be traced afterwards.

**Independent Test**: publish (and roll back) through the API, then read the log as an admin.

**Acceptance Scenarios**:

1. **Given** a publishable language, **When** an editor publishes, **Then** the log holds one `publish` line,
   `succeeded`, naming the editor's user id and email, the time, revision 1, its languages and the manifest and
   manifest version of each.
2. **Given** a publish that is refused because a pack file is missing, **When** an editor publishes, **Then** the log
   holds one `publish` line, `failed`, with the failed revision's number and the reason (code and message).
3. **Given** a publish already running, **When** another editor publishes, **Then** the refused attempt is logged as
   `failed` with the reason `PUBLISH_RUNNING` and no revision.
4. **Given** two published revisions, **When** an editor rolls back to revision 1, **Then** the log holds a `rollback`
   line, `succeeded`, with the new revision's number, `rollbackOf` 1 and the languages it put back.
5. **Given** the same, **When** the editor rolls back to the live revision (refused), **Then** a `rollback` line,
   `failed`, names `rollbackOf` and the reason.
6. **Given** the log cannot be written, **When** an editor publishes, **Then** the publish still completes and answers
   as before, and the full line is written to the server's error log under one fixed message so it is not lost.

### User Story 2 - An admin reads the log (Priority: P1)

An admin reads the audit log, newest first, a page at a time, optionally narrowed to one kind and a time range.

**Independent Test**: seed lines through the repository, read `GET /api/audit-log` with each filter.

**Acceptance Scenarios**:

1. **Given** several lines, **When** an admin reads the log, **Then** they come newest first with `total`, `limit` and
   `offset`.
2. **When** an admin filters by `kind=rollback`, **Then** only rollback lines come back, and `total` counts only them.
3. **When** an admin gives `from` and `to`, **Then** only lines at or after `from` and before `to` come back.
4. **When** an editor or a contributor reads the log, **Then** the answer is 403; anonymous is 401.
5. **When** a filter is malformed (unknown kind, bad date, `from` after `to`, limit out of range), **Then** 400.

### User Story 3 - Nothing edits or deletes a line (Priority: P2)

**Acceptance Scenarios**:

1. **When** anyone sends `POST`, `PUT`, `PATCH` or `DELETE` to the audit log, **Then** no route answers it (404) and
   the log is unchanged.
2. The repository offers no update or delete; appending a line whose id is already stored keeps the first.

### Edge Cases

- A publish whose files are live but whose revision could not be recorded (Git Issue #71): logged with the outcome the
  caller gets (`failed`, `PUBLISH_NOT_RECORDED`, with its revision), or `succeeded` when the revision turned out
  recorded.
- A publish taken over by the 10-minute rule: logged `failed` with `PUBLISH_TAKEN_OVER`.
- An unexpected error: logged `failed` with `INTERNAL_ERROR` and the generic message, never the raw error text.
- A bearer token refused on publish or rollback (session-only routes): logged as `refused`, reason
  `TOKEN_NOT_ALLOWED`, the token's owner as the actor, never the token (decided by the project owner on 2026-12-19).
- Other requests refused before the service (a wrong role, a body that is not `{}`): not actions, not logged (the
  request log has them).
- A rollback to a revision recorded before #121 has no manifest list: its line lists the languages and no manifests.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every Publish and every rollback that reaches the revisions service MUST add exactly one line to the
  audit log, whatever its outcome.
- **FR-002**: A line MUST hold: an id, its kind (`publish`, `rollback`, `promote`, `demote`), its outcome (`succeeded`,
  `failed` or `refused`), when (the publish clock's time at the outcome), who (the signed-in person's user id and email), the
  revision number (or none when no revision was started), the revision rolled back to (rollback only), the language
  codes of the language files sent (in file order), each language's manifest id and manifest version when known, and,
  when failed, the reason's code and message.
- **FR-003**: A line MUST NOT hold tokens, request bodies, generated files, error details or storage error text.
- **FR-004**: The log MUST be append-only: no route or repository method changes or deletes a line.
- **FR-005**: Lines MUST be recorded through one port that other features call (`record`); #122 calls it for promote
  and demote. The port never throws.
- **FR-006**: The line MUST be written after the action's own outcome is recorded; a failure to write it MUST NOT
  change the action's answer or leave it half done. The port MUST try the write three times (an append is idempotent
  by id) and, if all fail, write the whole line to the server's error log under the message `audit entry not
  recorded`, with the line's fields.
- **FR-007**: `GET /api/audit-log` (signed in, admins only) MUST answer `{ items, total, limit, offset }`, newest first
  (ties: the later-recorded first), `limit` 1–200 (default 50), `offset` ≥ 0, optional `kind`, `from` and `to`
  (date-times; `from` inclusive, `to` exclusive; `from` after `to` is 400).
- **FR-008**: The route MUST be in `docs/openapi.yaml` with `x-roles: [admin]`.
- **FR-009**: Lines MUST persist in Postgres (a new table, its migration and its down) and in the in-memory mock, with
  the same results and order.

### Key Entities

- **Audit entry**: one action by one person at one time, with what it sent and its outcome. Never changed.

## Success Criteria *(mandatory)*

- **SC-001**: 100% of Publish and rollback attempts that reach the service in the scenarios leave exactly one line.
- **SC-002**: A failing audit store never changes a publish's answer (scenario), and the line appears in the error log.
- **SC-003**: Only admins can read the log (scenarios for each role).

## Assumptions

- The specs say nothing about who may read audit data, so it is admins only (task brief's default), recorded here.
- Lines are kept forever in this branch: retention and export are open in #63 ("To decide") and are not built.
- No MCP read tool: the specs do not call for one (DEVSPEC section 35 keeps publishing out of MCP).
- No web screen in this branch (#63's web part).

## Clarifications

### Session 2026-12-19 (answered by the agent)

- Q: Which roles read the log? → A: Admins only, with a signed-in session only (decided by the project owner on
  2026-12-19: `GET /api/audit-log` is session-only, so an admin's MCP bearer token is refused). Neither the PRD nor
  the DEVSPEC names audit data; admins already see everything sensitive (users, all tokens).
- Q: Is a bearer token's attempt to publish or roll back logged? → A: Yes (decided by the project owner on
  2026-12-19), as outcome `refused` with reason `TOKEN_NOT_ALLOWED`, the actor being the token's owner; nothing of the
  token is stored. The migration `0038` was regenerated for the new check constraint (unpushed, applied nowhere), not
  followed by a `0039`. Other guard refusals (role, body) stay unlogged: the hook sits only before the session guard.
- Q: Is a refused attempt (publish running, rollback target live or not published, unknown target) logged? → A: Yes,
  as `failed`: "every Publish" means every press that reached the service. Requests refused by the route's guards
  (session, role, body) are not.
- Q: Which time does a line carry? → A: The publish clock's time when the outcome was known, passed by the caller (the
  revisions service), so a promote (#122) passes its own.
- Q: How is a failed log write kept from being lost, and from leaving the publish half done? → A: The publish's files
  are already live when the line is written, so the line cannot be written in the same transaction as the files, and
  refusing the publish then would answer an error for a publish that happened. So the line is written after the
  revision's outcome is recorded; the port retries three times (idempotent by id, so a write that succeeded but
  answered an error is not doubled) and, when all fail, writes the full line to the error log under one fixed message
  (searchable, and enough to re-enter it). The revision row keeps who, when and the outcome as a second record.
  Writing an "intent" line before the publish was rejected: it would need an update (not append-only) or a second
  line per action, and it would make Publish depend on the log being up.
- Q: Can a publish succeed with no stored entry? → A: Yes (decided by the project owner on 2026-12-19, after the
  independent review): writing the entry is best effort with the error-log fallback. A slow store delays the answer by
  the tries and their waits (200 ms, then 1 s); an entry is lost if the process dies between the revision being
  recorded and the append, and when all tries fail it exists only as the log line `audit entry not recorded`. An alert
  on that line belongs to the infra repo (not built here).
- Q: Kinds for #122 now? → A: Yes: `promote` and `demote` are allowed kinds already, so #122 needs no migration; it
  sets `revision` and `rollbackOf` to none and lists the manifest's language and manifest version.
- Q: Who is "who"? → A: The user id and the email of the signed-in person (#118 moves older fields to ids; both kept).

### Analysis 2026-12-19 (answered by the agent)

- The "test that fails when one of these actions is not logged" (issue #63) is the API scenarios of user story 1 plus
  the revisions service's required `audit` dependency: the service cannot be built without the port.
- Folder number 063 is free; the migration is `0038`. #122 adds its own migration in parallel; whichever branch merges
  second regenerates its number (noted in the pull request).
