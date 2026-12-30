# Feature Specification: A change to a user says which role the admin saw

**Feature Branch**: `183-expected-role` (from `origin/develop` at `2c41ff5a`)

**Created**: 2026-12-29

**Status**: Clarified and analysed by the agent; building.

**Input**: GitHub issue #183 in curiouslearning/cl-cms-express-api ("Require `expectedRole` when changing a user"): no
change to a user is made from an out-of-date view of their role.

**Issue**: #183; the folder number matches it. It follows #61 (which added the optional field) and #178.

**Roadmap**: Stage 1, feature **F26** (users). No feature changes state.

**Requirements touched**: none changes. Read: R-03 (an admin changes a user), R-05 (tokens do not manage users), R-59.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - No change from an out-of-date view of a role (Priority: P1)

Two admins have the users open. One changes a person's role; the other, whose page still shows the old one, then changes
the same person. The second change is refused, whatever program sent it, because every change must say which role its
sender saw.

**Why this priority**: it is the issue. A caller that leaves the role out overwrites the other admin's change unknowingly.

**Independent Test**: send a change without the role seen, with a wrong one and with the right one; read the user after each.

**Acceptance Scenarios**:

1. **Given** a contributor, **When** an admin's change of role names no role seen, **Then** it is refused as invalid
   (400), the answer names the missing field, and the person is still a contributor.
2. **Given** the same person, **When** a change of their note alone names no role seen, **Then** it is refused the same
   way and the note is as it was.
3. **Given** the same person, **When** the role seen is another than they have, **Then** it is refused as a conflict (409).
4. **Given** the same person, **When** the role seen is theirs, **Then** the change is made.

### Edge Cases

- A change that names no role seen for a user who does not exist, or that would also be refused for another reason: 400
  for the missing field. The request is checked before anything is read.
- The role changes between the check and the write: 409, for a note or manifest change too.
- Languages seen (`expectedReviewLanguages`) stay optional. A change of languages without them can still replace another
  admin's change of languages.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every `PATCH /api/users/{email}` MUST carry `expectedRole`. One without it MUST answer 400
  `VALIDATION_ERROR`, with `expectedRole` named in `details`, and change nothing.
- **FR-002**: A change whose `expectedRole` is not the user's role MUST answer 409 `CONFLICT` and change nothing, as before.
- **FR-003**: `expectedReviewLanguages` MUST stay optional, with its 409 as before.
- **FR-004**: The contract MUST list `expectedRole` as required.
- **FR-005**: The released web app's role and language changes MUST keep working against the new API.
- **FR-006**: Adding and removing a user do not change, and tokens still cannot change users.

## Success Criteria *(mandatory)*

- **SC-001**: No request can change a user without saying which role its sender saw.
- **SC-002**: No change made on the released web app is refused because of this rule.

## Clarifications

### Session 2026-12-29 (answered by the agent)

- Q: Which changes must carry `expectedRole`: every one, or only those of a role or of languages? → A: every one, a note
  or manifest change included. The issue says "a request without `expectedRole` is refused with 400" and that the contract
  lists the field as required, without an exception. The brief that started this work read it more narrowly (a note-only
  change should not need it); the issue's text was followed, which the session that
  started the work confirmed. No client is affected by the
  choice: the web sends neither note nor manifest changes.
- Q: What does a missing one answer? → A: 400 `VALIDATION_ERROR`, what every missing required field answers, with
  `details` naming the field. No new error code: a caller tells it from a conflict by status and code.
- Q: May the API require it at once? → A: yes. The released web (`origin/main` at `2443c9e`, 29 December) sends it with
  both changes it makes (`UsersPage.tsx`: role, languages), and its client passes it on. A web built from this change also
  works against the released API (`fbc6cfce`), which already accepts the field. So neither repository has to go first.
- Q: And after a web rollback? → A: to `2443c9e` or later: works. The web release before it (`9d0b3b1`, 23 December) does
  not send the field, so there every change of a role would answer 400 and change nothing. That matters only while
  `2443c9e` is the newest web release. Releasing the web once more before this API puts `9d0b3b1` two rollbacks away.
- Q: And a Users page that was open before `2443c9e` was deployed? → A: it still runs the older code, so it sends only the
  new role: 400, and nothing changes, until the page is loaded again.
- Q: Can MCP change users? → A: no tool does, and `/api/users` takes a session only, so a token gets 403
  (`mcp-tokens.api.feature`, "Tokens cannot manage tokens or users"). Nothing to change.

### Analysis 2026-12-29 (answered by the agent)

- Q: Which requirement has no new scenario? → A: FR-002, FR-003 and FR-006 have scenarios already. FR-004 is the document
  itself. FR-005 is proved in the web repository, where the patch's type requires the field.

## Assumptions

- The two repositories release on their own; the web half of #183 makes the field required in the client's types.
