# Feature Specification: Users get a stable id; removed users stay readable

**Feature Branch**: `claude/clt-185-user-ids-4fb98a`

**Created**: 2026-12-02

**Status**: Ready. The ticket leaves one point to confirm (re-adding a removed email); this spec confirms the ticket's
default. The other interpretations are recorded under "Clarifications" and in [research.md](research.md).

**Jira**: [CLT-185](https://curiouslearning.atlassian.net/browse/CLT-185) (epic
[CLT-199](https://curiouslearning.atlassian.net/browse/CLT-199), "CMS users, audit log and navigation"). Roadmap:
**Stage 1**, a prerequisite of **F3** (audio as a managed asset): CLT-180 links audio versions to `users.id`. The audit
log (CLT-186/187, roadmap F14) builds on it too.

**Input**: CLT-185 "[CMS] Users get a stable id; removed users stay readable (prerequisite for linking records to
users)". Split out of [CLT-183](https://curiouslearning.atlassian.net/browse/CLT-183), which keeps display names, the
reference rule for authored records and the migration of the existing `*_by` columns.

## Overview

**User story**: As a feature that records who did something (audio versions, the audit log), I want every CMS user to
have a stable id that survives their removal, so that history keeps pointing at the right person and can still say who
they were.

Today `users` is keyed by email, and removing someone from the allowlist deletes the row. This spec gives every user an
app-generated id, turns removal into deactivation (the row and id stay), makes re-adding a removed email bring back the
same row and id, and makes the id available to the rest of the app: on the request's caller (`currentUser(req).id`) and
through a small `usersById` port.

## Words used in this spec

- **User row**: a row of `users`: id, email, role, note, added by, auto-add manifest, added at, and the deactivation
  fields.
- **User id**: `users.id`, a text UUID the app generates (v4). It never changes for a row.
- **Active user**: a user row with no `deactivated_at`. Only active users are **on the allowlist**.
- **Deactivated user**: a user row with `deactivated_at` set (and `deactivated_by`, the id of the admin who removed
  them). Shown nowhere a user is picked or managed, but still resolvable by id.
- **Caller**: the user behind a request, `currentUser(req)`: from a session, an MCP/bearer token (its owner), or the
  test header.
- **`usersById` port**: `(ids) → { id, email, active }[]`, for features that hold user ids and need the email to show.

## Clarifications

### Session 2026-12-02 (agent, from the ticket, CLT-180/183/186/187 and the code; no human questions were needed)

- Q: Re-adding a removed email: a new row or the same row? → A: **The same row and id** (the ticket's default,
  confirmed). `POST /api/users` with the email of a deactivated user reactivates that row: it gets the role, note and
  auto-add manifest of the request (with the same defaults as a new user), `addedBy` and `createdAt` become the
  re-adding admin and the time (they describe the current allowlist entry), and the deactivation fields are cleared.
  The answer is `201` with `Location`, exactly as for a new user, and the body carries the old id.
- Q: Does `GET /api/users` list deactivated users? → A: No. "Removed" users are not on the allowlist; the list, the
  lookup by email, `PATCH` and `DELETE` treat a deactivated email as unknown (`404`). They stay readable by id through
  the `usersById` port. A view of removed users is not asked for (CLT-183 may add one).
- Q: `users.id` as the primary key? → A: No: `email` stays the primary key in this release and `id` gets a unique
  index (the ticket allows "primary key or unique not-null"). Moving the key is a contract step with no benefit here.
- Q: What does `deactivated_by` hold, and `addedBy`? → A: `deactivated_by` is the removing admin's **user id** (the
  ticket). `added_by` keeps holding an email: the existing `*_by` columns are not migrated here (CLT-183).
- Q: Are sessions deleted on deactivation? → A: Yes (revised by the review, T008). Every request re-checks the
  session's email against the allowlist, so a deactivated user's sessions stop at once; but sessions do not expire, so
  without deleting them a re-add would revive every session from before the removal. Removal deactivates first (every
  credential is refused from then on), then deletes the user's MCP tokens and sessions. A re-add that wins the
  reactivation deletes them once more (a 409 deletes nothing), and any session or token created before the user's
  current entry is refused (T011, T012), so nothing made before or during the removal comes back.
  OAuth access tokens of the Claude connector stand for MCP tokens and stop with them.
- Q: The id of a test-header (mock) caller? → A: The allowlisted row's id, like a session.
- Q: The test deployment's M23 admins (spec 012) when one of them was removed? → A: The start-up seed leaves an
  existing row exactly as it is, deactivated or not (a removal is deliberate, like a role change).
- Q: Foreign keys? → A: None (spec 008). References to users are by id and kept consistent by the services; whether
  to add real foreign keys is decided in CLT-183.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every user has a stable id (Priority: P1)

Every user row has an id: existing users get one from the migration, new users get one when they are added. The id is
in the user read models (`/api/users`, `/api/me`'s user) and never changes.

**Independent Test**: list the users, add one, read `/api/me`: each user has a UUID `id`; the same user keeps the same
id across reads.

**Acceptance Scenarios**:

1. **Given** the seeded allowlist, **When** an admin lists the users, **Then** every user has a distinct UUID `id`.
2. **Given** an admin, **When** they add `new@example.org`, **Then** the answer carries a new UUID `id`, and reading
   the user back gives the same id.
3. **Given** a signed-in user, **When** they read `/api/me`, **Then** `user.id` is their user id.
4. **Given** a database at the previous migration with users, **When** it is migrated, **Then** every existing user
   has a distinct id, and a user added by the previous image afterwards gets one too (expand/contract).

---

### User Story 2 - Removing a user keeps the row (Priority: P1)

Removing a user deactivates them: the row and the id stay, with when and by whom. A deactivated user cannot sign in,
their sessions stop working, their tokens are deleted (as today), and they are no longer on the allowlist.

**Independent Test**: remove the editor; their session gets 401, sign-in is refused, their tokens are gone, they are
not listed; `usersById` still answers their email, inactive.

**Acceptance Scenarios**:

1. **Given** a signed-in editor, **When** an admin removes them, **Then** the answer is `204` and the editor's next
   request is `401`, and `/api/me` says not authenticated.
2. **Given** a removed editor, **When** they try to sign in (mock or Firebase), **Then** it is refused (`403`).
3. **Given** an editor with MCP tokens, **When** an admin removes them, **Then** their tokens are deleted, and a raw
   token or a connector access token of theirs is refused on REST and on `/api/mcp`.
4. **Given** a removed editor, **When** an admin lists users or reads, changes or removes them by email, **Then** they
   are not listed and the others answer `404`.
5. **Given** a removed editor, **When** a feature asks `usersById` for their id, **Then** it answers their email with
   `active: false`.
6. **Given** an admin, **When** they remove themselves, **Then** it is refused (`400`), as today.
7. **Given** two admins removing the same user at once, **Then** exactly one removal succeeds and the other gets `404`.

---

### User Story 3 - Re-adding a removed email brings back the same user (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a removed editor, **When** an admin adds the same email (any case), **Then** the answer is `201` with
   the editor's old id, the role/note/auto-add manifest of the request, `addedBy` the admin and `createdAt` now.
2. **Given** that re-added editor, **When** they sign in, **Then** it works and `/api/me`'s `user.id` is the old id.
3. **Given** an active user, **When** an admin adds their email again, **Then** it is `409`, as today, and nothing
   changes.
4. **Given** two admins re-adding the same removed email at once, **Then** exactly one gets `201` and the other `409`.

---

### User Story 4 - The id is available to the rest of the app (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a request with a session, **Then** `currentUser(req).id` is the user's id.
2. **Given** a request with an MCP token (REST bearer or `/api/mcp`, raw or through the Claude connector), **Then**
   the caller's id is the token owner's id.
3. **Given** the test header, **Then** the caller's id is that allowlisted user's id.
4. **Given** a list of ids (some unknown, some repeated, some deactivated), **When** `usersById` is asked, **Then** it
   answers one `{ id, email, active }` per known id, and nothing for unknown ids.

### Edge Cases

- An email in another case (`Editor@…`) finds the same row for removal and re-adding (emails are stored lower-cased).
- A user removed while a request of theirs is in flight: the request already resolved its caller and finishes; the
  next one is refused (same as today).
- The previous image on the new schema (expand/contract): it inserts users without an id (the column's database
  default gives one), and it does not know `deactivated_at`. A user deactivated by the new image would be treated as
  allowlisted again by the previous image; see research R4 for the image-rollback note.
- Rolling the schema back drops the ids and the deactivation fields; the down is guarded (research R3).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `users` MUST have an `id` column: text, not null, unique, a UUID. The app generates it on insert; the
  column also has a database default (`gen_random_uuid()::text`) so the migration fills existing rows and the previous
  image's inserts get one.
- **FR-002**: `email` MUST stay unique and lower-cased (it stays the primary key).
- **FR-003**: `users` MUST have `deactivated_at` (instant, nullable) and `deactivated_by` (text user id, nullable).
- **FR-004**: The migration MUST be expand-only, with a down in `drizzle/down/` that guards every column it drops.
- **FR-005**: Removing a user (`DELETE /api/users/{email}`) MUST deactivate the row (time and the caller's id) instead
  of deleting it; their MCP tokens MUST be deleted first, as today. Removing an unknown or already removed email is
  `404`; removing yourself is `400`.
- **FR-006**: A deactivated user MUST NOT be able to sign in (any provider), use an existing session, use an MCP token
  (REST or MCP, raw or delegated), or act through the test header.
- **FR-007**: Deactivated users MUST NOT be listed by `GET /api/users`, found by `GET`/`PATCH`/`DELETE
  /api/users/{email}`, or picked by the mock sign-in by role.
- **FR-008**: Adding the email of a deactivated user MUST reactivate the same row and id (Clarifications), atomically:
  of two concurrent re-adds exactly one succeeds.
- **FR-009**: `CurrentUser` MUST carry `id` for every credential (session, bearer, test header).
- **FR-010**: A `usersById` port MUST answer `{ id, email, active }` for known ids, for features that must not import
  the users feature; it is built in `buildCms` and exposed on `Cms`.
- **FR-011**: The user read models MUST include `id`: `User` (`/api/users`) and `SessionUser` (`/api/me`,
  `/api/session`).
- **FR-012**: `docs/openapi.yaml` MUST document the new fields and the remove/re-add behaviour; the contract test
  passes.
- **FR-013**: Existing `*_by` columns (including `users.added_by`) MUST NOT change (CLT-183).
- **FR-014**: Both repositories (mock, Postgres) MUST pass the same contract scenarios for the new methods.

### Key Entities

- **User row** (`users`): see [data-model.md](data-model.md).
- **UserRef** (port answer): `{ id, email, active }`.

## Success Criteria *(mandatory)*

- **SC-001**: After the migration every user has a distinct id; up → down → up works (test:db's journal walk).
- **SC-002**: A removed user loses all access on their next request, keeps their id, and is readable by id.
- **SC-003**: Re-adding a removed email answers the same id.
- **SC-004**: `currentUser(req).id` is set for session, bearer and test-header callers.
- **SC-005**: Gates pass (fast mode locally; full suite and test:db in CI).

## Assumptions

- Nothing references `users.id` yet in this release; CLT-180 and CLT-187 are the first consumers.
- `addedBy` stays an email until CLT-183.
- The frontend needs no change: it reads users by email and ignores the new `id` field.

## Out of scope

Display names and profiles, migrating `*_by` columns, foreign keys, a view of removed users (CLT-183); the audit log
(CLT-186/187).
