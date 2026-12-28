# Feature Specification: Reviewer roles and login (API)

**Feature Branch**: `61-reviewer-roles`

**Created**: 2026-12-28

**Status**: Implemented; the findings of the code and security reviews are tasks T009 to T022, those of the
second security review T023 to T032

**Input**: Git Issue #61, "F18 · Reviewer roles and login": outside reviewers get a limited login that shows only what
is assigned to them. Asset reviewer and game reviewer are separate roles; most reviewers cover one language; reviewers
cannot create MCP tokens and do not see which games use an asset; how they sign in is the developer's call.

**Issue**: #61 in curiouslearning/cl-cms-express-api (roadmap Stage 3, feature F18, on top of the existing login and
allowlist)

**Requirements touched**: R-01, R-02, R-03, R-04; new R-59 (or the next free id when the documents are written)

**Owner's decision (28 Dec 2026)**: build it now, switched off: nobody from outside gets access until the owner says so
after cutover.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A reviewer can never do what a reviewer should not (Priority: P1)

Someone with a reviewer role signs in and gets nothing by default: every part of the CMS refuses them unless it is
opened to reviewers on purpose.

**Why this priority**: these are people from outside; today a route without a role guard is open to every signed-in
caller, so a new role would read, and sometimes write, whatever a contributor does.

**Independent Test**: call every operation the server mounts, and every MCP tool, as each reviewer role.

**Acceptance Scenarios**:

1. **Given** an asset reviewer, **When** every mounted operation is called, **Then** each is 403 except the review
   reads of their role and the public operations anyone can call.
2. **Given** a game reviewer, **When** the same is done, **Then** the same holds with their own review reads.
3. **Given** a reviewer who still owns a token from an earlier role, **When** it is used on REST, MCP or the Claude
   connector, **Then** it is refused.
4. **Given** a new mount, route or MCP tool nobody thought about, **When** a reviewer calls it, **Then** it is refused.

### User Story 2 - An admin lets a reviewer in (Priority: P1)

An admin adds the reviewer's email on the allowlist with a reviewer role and the languages they cover. That entry is
the only way in.

**Independent Test**: add a reviewer through `POST /api/users`, sign in with that email, remove them, sign in again.

**Acceptance Scenarios**:

1. **Given** an environment where no admin added a reviewer, **When** anyone asks to sign in as one, **Then** it is 403.
2. **Given** an admin adds `r@example.org` as `asset-reviewer` for `fr`, **When** they sign in, **Then** they get a
   session whose permissions are all false.
3. **Given** a staff role, **When** review languages are given, **Then** it is 400; a language the CMS does not have is
   400 too.
4. **Given** a reviewer who becomes staff, **When** the role changes, **Then** their review languages are cleared.

### User Story 3 - A reviewer sees what they review (Priority: P2)

An asset reviewer reads the letters, words, syllables and sentences of their languages, with the text, picture and
recordings; a game reviewer reads the games of their languages. Neither is told which games use an asset.

**Independent Test**: sign in as each reviewer and call `/api/review/…`.

**Acceptance Scenarios**:

1. **Given** an asset reviewer for `fr`, **When** they list French words, **Then** each has its text and recording
   address and nothing about games or staff.
2. **Given** the same reviewer, **When** they ask for another language, **Then** it is 403, whether it exists or not.
3. **Given** a game reviewer for `fr`, **When** they list the games, **Then** they get the titles and pack versions of
   the published games in French; an asset reviewer is refused.
4. **Given** a reviewer with no languages, **When** they list their languages, **Then** the list is empty.

### Edge Cases

- A signed-in staff member made a reviewer loses staff access at their next request (roles are read live).
- A reviewer turned back into staff: their tokens from before are gone. They are deleted when the
  person becomes a reviewer, and once more before a reviewer becomes staff (security review, 28 Dec 2026; the first
  answer let them work again).
- Rolling back to the previous image: it does not know the roles and treats a stored reviewer as an editor: a role without
  a rank counts as `user`, so the reviewer can create an `edit` token and change content (security review, 28 Dec 2026).
  The rollback starts the older image before it rolls the schema back, so the migration's guard cannot protect. Hence
  `REVIEWERS_ENABLED`: no reviewer is stored until the previous release knows the roles.

## Clarifications

### Session 2026-12-28 (answered by the agent, as CLAUDE.md asks)

- Q: Allowlist or emailed link? → A: The existing Google sign-in and allowlist. The roadmap says "on top of the
  existing login and allowlist"; it needs no new service and an admin stays in control.
- Q: What does "switched off" mean? → A: No reviewer exists until an admin adds one with `POST /api/users`; no seed,
  fixture or start-up step adds one. And, since the security review of 28 Dec 2026, no admin can
  while `REVIEWERS_ENABLED` is off, which is the default: the API answers 400 to a reviewer role on create, change and
  re-add. (First answer: no flag, a rule for people. The rollback finding under Edge Cases overturned it.) Nothing
  changes for today's users. Reviewers already stored keep their reads when it is switched off again.
- Q: How does the web app know? → A: `GET /api/me` answers `permissions.canAddReviewers`, next to the other
  permissions: true for an admin where the setting is on.
- Q: What is "assigned" before review assignments exist (#62)? → A: the languages the admin gives the reviewer
  (`reviewLanguages`, usually one). None means they see nothing. #62 narrows this to named assets and games.
- Q: Which reads? → A: new `/api/review` reads with their own small answers, not the staff routes: the staff library
  answers carry `usedByApps` and staff emails.
- Q: Which asset types? → A: grapheme (letters), word, syllable and sentence: the kinds that have a public projection.
  UI text is not a review type yet, and phonemes carry nothing to listen to.
- Q: Which games does a game reviewer see? → A: published games only (product owner, 28 Dec 2026): what the live
  revision's stored file of the language holds, with the titles and versions that were published, as long as the language
  is active. An edit to the manifest shows after the next Publish, a QA-only manifest never, and a rollback shows the
  restored games. A game with a part the CMS no longer has is left out. (First answer: today's manifest by the publish
  rule, which showed edits before a Publish.)
- Q: What happens to a reviewer's list when a language is deleted? → A: the code is taken out of every list in the
  delete's own transaction, so a later language with the same code is nobody's until an admin gives it. Giving a
  reviewer languages locks them, so a language deleted at that moment is refused (400), not kept.
- Q: Two admins demote or remove each other at the same moment? → A: one of the two is refused (409): writes of the
  allowlist run one at a time under one lock, and whoever makes one, an add included, must still be an admin.
- Q: The role changed since the admin's page loaded? → A: the page sends the role it showed (`expectedRole`); 409 when it
  is another. Optional, so an older web keeps working.
- Q: A role change sent without `expectedRole`? → A: still taken, as the web in use today sends none. Requiring it is a
  follow-up for after the new web's release (third review, L-4).
- Q: The languages changed since the admin's page loaded? → A: the page sends the languages it showed
  (`expectedReviewLanguages`); 409 when they are others, so a language another admin just took away is not given back.
- Q: Does the audit log record a user's old and new role? → A: No. An entry holds no request body (Git Issue #118's
  design); it says who changed which user, when and with what outcome. Recording roles needs that design changed first.
- Q: Can a game reviewer start a game? → A: Not yet. Creating a preview is a write and stays staff-only; a staff
  member can send a preview's address, which needs no sign-in. #62 assigns a game version and decides this.
- Q: Can staff use `/api/review`? → A: No; they have the full pages. "Any user can be assigned" is #62's.
- Q: May a reviewer keep a token? → A: No token of a reviewer works anywhere, and they cannot create one.

### Analyze session 2026-12-28

- The three artifacts agree; no CRITICAL finding. FR-001 is tested once by enumeration (T001), so per-feature 403
  scenarios for reviewers are not added.

## Merging with Git Issue #39

This branch merges first (decided 28 Dec 2026). Its migration was generated again as `0044_user-review-languages`
(T024): number, journal `idx` and snapshot follow 0043. #39 has a `0044_audio-versions` of its own on its branch, so it
makes that one again as 0045 when it merges `develop`; `checkMigrations` (T009, T024, in `npm test`) refuses both as they
are. No database outside a test run has either, so nothing applied is edited. A throwaway or local database that ran this
branch's earlier `0045_user-review-languages` must be made again (`npm run db:reset`), not migrated.

On #39's branch:

1. Delete `drizzle/0044_audio-versions.sql` and `drizzle/meta/0044_snapshot.json`; keep a copy of
   `drizzle/down/0044_audio-versions.sql`.
2. Merge `develop`. In `drizzle/meta/_journal.json` keep `develop`'s side whole, without #39's entry, and keep
   `develop`'s `drizzle/meta/0044_snapshot.json`.
3. `npm run db:generate -- --name audio-versions`: it writes 0045 with `idx` 45, a new `when` and a snapshot that follows
   0044's. The SQL must be the one its `0044_audio-versions.sql` had.
4. Put the down back as `drizzle/down/0045_audio-versions.sql`, with the number in its header. DEVSPEC 33 then counts 46
   migrations, `0000` to `0045`, and so does every count or "last migration" in `rollback.db.feature`,
   `scripts.db.feature` and `docs/migrations.md`.
5. `npm test -- src/shared/db` (the order check), then `npm run test:db` (up, down, up).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Reviewer roles MUST be refused (403) on every `signed-in` and `session` mount that is not opened to
  reviewers explicitly.
- **FR-002**: A bearer credential whose owner is a reviewer MUST resolve to nobody on REST, MCP and the connector, and
  the MCP registry MUST refuse every tool to a reviewer.
- **FR-003**: A reviewer MUST NOT create an MCP token.
- **FR-004**: Only an admin can create a reviewer, through the allowlist; no seed or start-up step does.
- **FR-005**: A reviewer has a list of review languages, each one the CMS has; a staff user has none.
- **FR-006**: `GET /api/review/languages` lists the caller's languages (both reviewer roles).
- **FR-007**: `GET /api/review/assets` lists one type of one of the caller's languages (asset reviewers), without
  which games use an asset, staff emails or drafts.
- **FR-008**: `GET /api/review/games` lists the live revision's games in one of the caller's languages (game reviewers).
- **FR-009**: `/api/me` MUST report every permission false for a reviewer.
- **FR-010**: The existing roles' access MUST NOT change.

### Key Entities

- **User**: gains `reviewLanguages` (language codes), stored in `users.review_languages`: null for staff, a list
  (possibly empty) for a reviewer.

## Success Criteria *(mandatory)*

- **SC-001**: The enumeration finds zero operations a reviewer reaches outside the written list, and zero content
  writes on it.
- **SC-002**: No existing scenario for admins, editors or contributors changes its expected answer.
- **SC-003**: On an environment where no admin added a reviewer, no reviewer can sign in.

## Assumptions

- Review state, checklists, comments and assignments are #40 and #62.
- The security review the issue lists as a part is a separate reviewer's pass over this branch.
