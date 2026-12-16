# Feature Specification: Users list with active and deactivated users (API half of issue #117)

**Feature Branch**: `117-users-status` (from `origin/develop` at `0f35fe6`)

**Created**: 2026-12-16

**Status**: Ready (clarified and analysed by the agent from the issue, the code and the living documents; see
Clarifications)

**Input**: GitHub issue #117 in curiouslearning/cl-cms-express-api ("Users page: show who is active and who is
deactivated"), its API part: "list deactivated users with a status; contract and scenarios". Decided on 16 Dec 2026:
one Users list shows every user, with whether each is active or deactivated. Split out of #47.

**Issue**: #117 in curiouslearning/cl-cms-express-api; the folder number matches it.

**Requirements touched**: R-03 (an admin manages the allowlist; removal deactivates and keeps the user). It is
extended, not replaced: an admin must also be able to see the deactivated users. R-02 and R-05 (admin only, session
only) are read and kept. No table, no migration.

**Scope**: this repository only. The status on each row of the Users page, and bringing a deactivated user back from
the row, are the web repository's part of #117. Bringing a user back already works: adding a deactivated user's email
again restores the same account (R-03, spec 037-user-ids); nothing changes there.

## Clarifications

### Session 2026-12-16 (clarify, answered by the agent from the issue, the code and the living documents)

- Q: The issue leaves open "a filter on `GET /api/users` or a field on every row". Which one? → A: **Both, each for
  its own job.** A query filter `status=active|deactivated|all` chooses who is listed, with `active` the default, so a
  client that sends no filter (the web app on `main`) gets today's answer (expand/contract). Every row carries
  `status` and `deactivatedAt`, so a list of everyone can say which is which. The shape follows the existing
  `GET /api/mcp-tokens?scope=mine|all` (an enum with a default, 400 on anything else).
- Q: Does a deactivated row say who removed the user? → A: **No, only when** (`deactivatedAt`). `deactivatedBy` is
  stored as a user id; the page needs the state and the date, and naming the admin would need a second lookup for no
  stated need. It can be added later without breaking anyone.
- Q: Which role, note and "added by" does a deactivated row show? → A: **The values of the user's last allowlist
  entry, as stored** (the role they had when removed). The web can offer to bring the user back with the same role;
  re-adding still takes the role, note and manifest of its own request (R-03, unchanged).
- Q: Does `GET /api/users/{email}` (and `PATCH`, `DELETE`) now answer a deactivated user? → A: **No, still 404.**
  Only the list shows deactivated users; one user's read and the writes act on the allowlist (active users), as
  today. The answers they give for active users carry the two new fields (`status` is always `active` there).
- Q: A new requirement id, or R-03? → A: **R-03, extended**: seeing the deactivated users is part of managing the
  allowlist and its removals. The PRD's R-03 text and its traceability row are updated; no new id.

### Session 2026-12-16 (analyze, answered by the agent)

- Q: The constitution asks for repository contract scenarios; does this change need new ones? → A: **No.** The
  repository is unchanged: `findAll` already answers every row, active or deactivated. `users.repository.feature`
  did not check that; the review of #128 (T007) added the check to its "Deactivating a user…" scenario, on the mock
  and on Postgres. The new behaviour is the service's
  filter and the answer's fields, checked by service and API scenarios (the API ones also run on Postgres).
- Q: Does anything else answer the `User` type? → A: Only the users routes. `GET /api/me`, the user directory and the
  MCP tools have their own shapes and are unchanged.
- Q: Coverage: every FR has a task? → A: FR-001, FR-002, FR-004 in T001 and T002; FR-003 in T001 (`toUser`, used by
  every users route); FR-005 in T002 (403 scenario; the router's admin guard is unchanged); FR-006 and FR-007 in T002
  (contract test; the API scenarios run in `npm run test:db`). No contradiction with the living documents; DEVSPEC
  section 10.1's "200 active users" row changes in T004.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See every user with their status (Priority: P1)

An admin opens the Users page. The page asks for every user, active and deactivated, and shows on each row whether
the person can sign in (active) or was removed (deactivated, and when).

**Why this priority**: it is the issue's whole purpose; today a removed user disappears from the page and the admin
cannot tell they ever existed or bring them back from the list.

**Independent Test**: remove a user, then ask for every user: the removed user is listed as deactivated with the time
of removal, the others as active.

**Acceptance Scenarios**:

1. **Given** a removed user, **When** an admin asks for every user, **Then** the list holds the active users and the
   removed one, by email, the removed one marked deactivated with when it happened and the others active.
2. **Given** a removed user, **When** an admin asks for the deactivated users only, **Then** only the removed users
   are listed.
3. **Given** a removed user who was added again, **When** an admin asks for every user, **Then** they are listed once,
   active.

---

### User Story 2 - Existing clients keep today's answer (Priority: P1)

A client that asks for the users without saying which (the web app on `main` today, scripts) still gets the active
users only, as before. Each row carries the status too, which such clients ignore.

**Why this priority**: expand/contract: the previous web image must keep working against the new API.

**Independent Test**: remove a user, ask for the users with no filter: the removed user is not listed, every row says
active.

**Acceptance Scenarios**:

1. **Given** a removed user, **When** an admin asks for the users without a filter, **Then** only active users are
   listed, each marked active.
2. **Given** an unknown filter value, **When** an admin asks for the users, **Then** the answer is a validation error.

---

### User Story 3 - Admin only (Priority: P1)

Only an admin with a signed-in session sees the list, deactivated users included, as for the Users page today.

**Independent Test**: a non-admin asks for every user and is refused.

**Acceptance Scenarios**:

1. **Given** a user (editor) or contributor, **When** they ask for every user, **Then** the answer is 403.

### Edge Cases

- A user removed, added again and removed again: listed once, deactivated, with the latest removal time.
- Nobody deactivated: asking for the deactivated users gives an empty list.
- A deactivated user's email is still unknown to `GET /api/users/{email}`, `PATCH` and `DELETE` (404), as today.
- A deactivated row keeps the role, note, auto-add manifest, `addedBy` and `createdAt` of the user's last entry.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The users list MUST accept a filter `status` with the values `active` (the default), `deactivated` and
  `all`; any other value MUST be refused as a validation error (400).
- **FR-002**: Without a filter the list MUST answer exactly the users it answers today (active only, by email).
- **FR-003**: Every user the users routes answer (the list, one user, an added or changed user) MUST carry `status`
  (`active` or `deactivated`) and `deactivatedAt` (when the user was removed; null while active).
- **FR-004**: `all` MUST list active and deactivated users together in one order (by email); `deactivated` MUST list
  only deactivated users, by email.
- **FR-005**: The list MUST stay admin only and session only, as every users route is today.
- **FR-006**: The contract document MUST describe the filter, its 400 and the two new fields, and the contract test
  MUST pass.
- **FR-007**: It MUST work on the mock data layer and on Postgres (the API scenarios run on both).

### Key Entities

- **User** (as answered): adds `status` and `deactivatedAt` to today's fields. Who removed the user is not answered
  (see Clarifications).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin sees every user who was ever on the allowlist, and which of them can sign in, from one request.
- **SC-002**: A client that does not use the filter gets the same users as before the change (the existing scenarios
  pass unchanged).
- **SC-003**: The contract test, the API scenarios (mock and Postgres) and the service scenarios pass.

## Assumptions

- The number of users is small (tens), so listing everyone in one answer needs no paging.
- Bringing a user back stays "add the email again"; this change adds no route for it.
