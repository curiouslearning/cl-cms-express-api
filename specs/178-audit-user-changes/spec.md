# Feature Specification: Audit log records role and language changes on a user

**Feature Branch**: `178-audit-user-changes` (from `origin/develop` at `63d09789`)

**Created**: 2026-12-29

**Status**: Clarified and analysed by the agent; building.

**Input**: GitHub issue #178 in curiouslearning/cl-cms-express-api ("Audit log: record role and language changes on a
user"): when an admin changes a user's role or review languages, the audit entry records the old and new role and the
old and new language list.

**Issue**: #178; the folder number matches it. It follows #61 (reviewer roles), #118 and #171 (audit log).

**Roadmap**: Stage 3, features **F14** (audit log) and **F18** (reviewer roles).

**Requirements touched**: changed **R-54** (what an entry about a user holds). Read and unchanged: R-02, R-42, R-59.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what access a change gave or took (Priority: P1)

An admin doing an access review opens the entry of a change to a user and sees the role and the review languages the
person had before and has after, next to who changed it and when.

**Why this priority**: it is the issue. Today the entry names the person changed, not what was granted.

**Independent Test**: change a user's role, then a reviewer's languages; read both entries.

**Acceptance Scenarios**:

1. **Given** a staff member, **When** an admin makes them a reviewer of French, **Then** the entry holds the old role
   with no languages and the new role with French, the admin and the time.
2. **Given** a reviewer of French, **When** an admin adds Spanish, **Then** the entry holds the same role on both sides
   and the two language lists, so it reads as a language change and not a role change.
3. **Given** a reviewer, **When** an admin makes them staff, **Then** the entry shows their languages gone.
4. **Given** a change of a user's note only, or a change to the values they already have, **Then** the entry says that
   no access changed.

### User Story 2 - See what access a new person was given (Priority: P1)

The same admin sees which role and languages a person was given when they were added, or added back after a removal.

**Why this priority**: an outside reviewer usually gets their languages when they are added, not later.

**Independent Test**: add a reviewer with a language; remove them and add them back; read the entries.

**Acceptance Scenarios**:

1. **Given** a new email, **When** an admin adds it as a reviewer of French, **Then** the entry holds the role and French
   as what they have after, and nothing before.
2. **Given** a removed user, **When** an admin adds them back, **Then** the entry holds nothing before: they had no access.
3. **Given** a reviewer of French, **When** an admin removes them, **Then** the entry holds the role and French as what
   they had, and nothing after.

### Edge Cases

- Two admins change one user at the same moment: each entry's "before" is what that write replaced, so the entries chain.
- A refused change (not an admin, an unknown language, a conflict) stores nothing and leaves no entry, like every other
  change (R-54); only Publish, rollback, promote and move back record refusals.
- Entries from before this feature say nothing about access.
- An entry never holds the user's note or email.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The entry of a write that changes a user's role or review languages MUST hold both the role and the review
  languages, before and after.
- **FR-002**: The entry of adding a user, or adding back a removed one, MUST hold the role and languages given, and
  nothing before; the entry of removing a user MUST hold what they had, and nothing after.
- **FR-003**: The values MUST come from what was stored just before and after that write, never from the request.
- **FR-004**: An entry of a write that changed neither MUST say so (no access change), as MUST every entry that is not
  about a user's access. The order of the languages is not a change.
- **FR-005**: The entry MUST NOT hold the user's note or email.
- **FR-006**: An entry the store refuses on every try MUST hold the access change in the error log line too.
- **FR-007**: The way back to the previous release MUST ask before it destroys recorded access changes, and the previous
  release MUST keep working on the new storage.
- **FR-008**: Who reads the log MUST NOT change: admins with a signed-in session.
- **FR-009**: The entry of deleting a language MUST name, by user id, every active reviewer it took the language from.

### Key Entities

- **Access change**: on an audit entry; the role and review languages before (nothing for a person who had no access) and
  after (nothing for a person removed).

## Success Criteria *(mandatory)*

- **SC-001**: For every role or language change made by an admin from now on, one entry answers who, when, what before
  and what after, without another source. A language's delete is one change for all its reviewers: its entry names them and
  the language they lost, without their lists.
- **SC-002**: A role change and a language change can be told apart from the entry alone.
- **SC-003**: No entry holds another person's email or note.

## Clarifications

### Session 2026-12-29 (answered by the agent)

- Q: Only changes, or also adding a person? → A: both, and adding back. The issue's reason is an access review that sees
  "that an outside reviewer was given a language", which mostly happens when the reviewer is added.
- Q: What was "before" for a removed person who is added back? → A: nothing. A removed person has no access; their stored
  old role gave them none.
- Q: Does a removal hold the access taken away? → A: yes, with nothing after (changed at the review of the branch). The
  first answer was no, because "the earlier entries say what it was"; that is false for everyone who was a user before
  this change, whose access no entry holds.
- Q: Does a refused change leave an entry? → A: no. Refusals are recorded where the action is Publish, rollback, promote
  or move back; a change is recorded only when it was stored (R-54, #118). This issue does not ask to change that.
- Q: What does an entry hold when a write changes the note but not the access? → A: no access change, so that an admin
  looking for changes of access is not misled by one that changed none.

### Analysis 2026-12-29 (answered by the agent)

- Q: Deleting a language takes it from its reviewers. Is that an entry per reviewer? → A: no. It is one change, the
  language's delete, whose entry names the language and, since the review of the branch, the reviewers it was taken
  from, so it is in the history of each. Their lists are not in it: the next entry of such a reviewer has a "before"
  without that language.
- Q: Two changes at once: can "before" be older than what the write replaced? → A: not if it is the row the write itself
  read while holding it, so the storage gives both rows back; the earlier read by the service is not used.
- Q: Which tasks have no requirement here? → A: T004 to T006 (and T013, which takes back T004's part on comments), three small faults in checks that earlier reviews left
  open (contract and coverage tests). They change no behaviour of the product. FR-008 needs no task: the route's guards
  and their scenarios stay as they are. No requirement is without a task or an existing scenario.

## Assumptions

- The audit log screen showing the change is the web repository's part.
