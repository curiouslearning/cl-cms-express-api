# Feature Specification: Session-only publish, promotion and demotion

**Feature Branch**: `feature/CLT-182-session-only-publish`

**Created**: 2026-11-11

**Status**: Ready

**Jira**: [CLT-182](https://curiouslearning.atlassian.net/browse/CLT-182)

**Input**: CLT-182. Publishing to the public bucket, promoting a content item to production and demoting it back are
release decisions a person makes in the CMS. Today they also accept a bearer (MCP) token with `edit` permission, so a
tool or agent holding a token can push content to learners. Restrict the three actions to a signed-in human session.

## Overview

Bearer tokens (`crmcp_…`, spec 012/021) act as their owner, capped at `user` for `edit` tokens. They keep every power they
have today except three: requesting a publish, promoting a content item and demoting a content item (including the
`dryRun` preview). Those now require a session cookie, exactly like token and user management already do. The check is
the existing `requireSession()` guard, placed before `requireRole(EDITOR_ROLES)` on each route, so a bearer caller gets
the same answer token management gives it today: **403 `FORBIDDEN`**, message "This action requires a signed-in session".

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A token cannot release content (Priority: P1)

A tool holding an edit token tries to publish, promote or demote. Each attempt is refused and nothing changes.

**Acceptance Scenarios**:

1. **Given** a bearer `edit` token owned by an admin, **When** it POSTs `/api/publishing/publish-requests`, **Then** the
   answer is 403 with code `FORBIDDEN` and a message mentioning "requires a signed-in session", and no publish is requested.
2. **Given** the same token, **When** it POSTs `/api/content-items/{id}/promotion` for a development item, **Then** the answer
   is 403 `FORBIDDEN` (session message) and the item stays in development.
3. **Given** the same token, **When** it POSTs `/api/content-items/{id}/demotion` (with and without `?dryRun=true`) for a
   production item, **Then** the answer is 403 `FORBIDDEN` (session message) and the item stays in production.

### User Story 2 - What tokens and editors keep (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a bearer `edit` token, **When** it POSTs `/api/publishing/rebuild-requests`, **Then** the answer is 202 (unchanged).
2. **Given** a bearer `edit` token, **When** it GETs `/api/publishing` or `/api/publishing/changes`, **Then** the answer is 200 (unchanged).
3. **Given** an editor signed in with a real session cookie (`POST /api/session`), **When** they publish, promote and demote,
   **Then** each succeeds as before (202, 200, 200).

### Edge Cases

- A contributor session still gets 403 from the role guard (unchanged); a bearer `upload` token gets 403 too (now from the
  session guard, which runs first).
- Anonymous callers still get 401 from the mount's `requireAuth`.
- When both a bearer token and a session cookie are sent, the bearer token wins (existing rule), so the request is refused.

## Requirements *(mandatory)*

- **FR-001**: `POST /api/publishing/publish-requests` MUST require a session credential and an editor role.
- **FR-002**: `POST /api/content-items/{id}/promotion` MUST require a session credential and an editor role.
- **FR-003**: `POST /api/content-items/{id}/demotion` MUST require a session credential and an editor role, whatever `dryRun` is.
- **FR-004**: A bearer caller of FR-001..FR-003 MUST get the existing `requireSession()` answer: 403, code `FORBIDDEN`,
  message "This action requires a signed-in session". The session check runs before the role check.
- **FR-005**: `POST /api/publishing/rebuild-requests`, `GET /api/publishing` and `GET /api/publishing/changes` MUST keep
  accepting session and bearer credentials as today.
- **FR-006**: `docs/openapi.yaml` MUST declare `security: [cookieAuth]` only on the three operations, and the OpenAPI
  contract test MUST verify route-level session guards (not just mount access levels) against the document.

## Success Criteria *(mandatory)*

- **SC-001**: Every acceptance scenario above is an API Gherkin scenario that passes in `npm test` and `npm run test:db`.
- **SC-002**: The contract test fails if any of the three operations is documented with bearer security, or if a route
  with `requireSession()` on a signed-in mount is documented as signed-in.

## Assumptions

- No current client publishes, promotes or demotes with a bearer token: the CMS frontend (`cl-cms-react-app`) sends the
  session cookie (`credentials: 'include'`), and no script, CI pipeline or infrastructure in this workspace calls these
  routes (checked for CLT-182). The MCP tools (spec 021) do not call the promote, demote or publish services.
- No frontend change is needed; the frontend never sees the new 403 because it always uses a session.
