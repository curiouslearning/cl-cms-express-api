# Feature Specification: Sessions and tokens expire; a token does what its scope says

**Feature Branch**: `feature/070-session-token-expiry` (stacked on `feature/068-origin-and-sort-orders`)

**Created**: 2026-12-11

**Status**: Ready (clarified)

**Input**: Git Issue #70 "Sessions and tokens: expiry and what a token may do". Decided 11 Dec 2026 (George): sign-ins
last 14 days, renewed on use; MCP tokens last 90 days and can be revoked at any time. Also: `mcp_tokens.token_hash` has
no unique constraint; the `upload` scope behaves the same as `read` and no library media tool accepts an upload token;
`library_create_snapshot` shows `createdBy` by the owner's role, not the token type. The token-reachable writes moved
to #83 (done before this change).

**Issue**: #70 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: R-01 (sessions end), R-04 (tokens end; what the `upload` permission means), R-05 (unchanged,
read), R-38 (the snapshot reads show the author by token permission), R-14 (snapshot author), R-43 (sessions and tokens
hold an expiry), R-44 (one migration with its down).

## Overview

Today a session lives until sign-out and its cookie has no `Max-Age`; an MCP token lives until it is revoked. After
this change a session ends 14 days after it was last used (it is renewed as it is used) and its cookie carries the same
lifetime; a token ends 90 days after it was made and can still be revoked earlier. The token hash becomes unique. The
`upload` permission is written down exactly, and the snapshot reads decide whether to show the author by the token's
permission, as their descriptions say.

## Clarifications

### Decided by the product owner (11 Dec 2026, in the issue)

- Sign-ins last 14 days, renewed on use. MCP tokens last 90 days and can be revoked at any time.
- Sessions and tokens are not copied to prod, so expiry applies there from day one.

### Session 2026-12-11 (answered by the implementing agent from the issue and the living documents; no human was asked)

- Q: What does "renewed on use" mean exactly? → A: Each request that uses a valid session moves its end to 14 days
  from now, at most once an hour (so a busy page does not write on every request); the renewed cookie is sent back with
  `Max-Age` 14 days. An idle session ends 14 days after its last renewal.
- Q: Sessions and tokens that exist before the migration have no stored expiry. → A: Their end is computed from their
  creation time (`created_at` + 14 days, or + 90 days for tokens). The previous image keeps writing rows without an
  expiry, and the same rule covers them (expand/contract). In the test environment, sessions older than 14 days and
  tokens older than 90 days stop working at deploy; nothing is copied to prod.
- Q: Is a token renewed on use? → A: No. 90 days from creation, fixed; revoke it earlier with `DELETE /api/mcp-tokens/:id`.
  Its expiry is shown in the token list (`expiresAt`).
- Q: Does an expired token's Claude connector grant still work? → A: No: the connector checks that the MCP token is
  still active on every refresh and call, and an expired token is not.
- Q: What does the `upload` permission allow, and should library media tools accept it? → A: It allows the REST
  upload of packs, the slug reservation tools and every read tool. Library media tools stay `edit` only: an upload
  token acts as a contributor, and contributors cannot change library media through REST either (R-02, R-11). The
  matrix does not change; the permission's description (`mcp-tokens.types.ts`, `docs/openapi.yaml`), the PRD and the
  DEVSPEC say this exactly. Existing scenarios already prove the media tools are hidden from and refused to an upload
  token (`library.audio.mcp.feature`, `library.image.mcp.feature`), so no new scenario is needed for it.
- Q: Which "author" rule applies to the snapshot tools? → A: The token's permission: an `edit` token sees `createdBy`,
  an `upload` token sees null, whatever the owner's role (an `edit` token whose owner became a contributor still sees
  it). `library_create_snapshot` needs an `edit` token, so it always shows the author.
- Q: A second token with the same hash? → A: Refused by a unique index (the 24 random bytes make a clash practically
  impossible; the index makes it impossible). The plain hash index is replaced by the unique one.

- Q: Which requests renew a session: only guarded routes, or any request that presents a valid session cookie? →
  A: Any request whose session the session strategy accepts, public routes such as `/api/me` included, since the web
  app calls `/api/me` on every load. A request authenticated by a bearer token or the test header never renews or
  sends a session cookie.
- Q: What if the database already holds two tokens with the same hash when the unique index is created? → A: The
  migration fails and nothing changes (Postgres builds the index in the migration's transaction). The chance is
  negligible (random 24-byte secrets); the remedy is to revoke one of the pair and re-run. This is written in the
  migration's down/notes and `quickstart.md`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A sign-in ends after 14 days without use (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a session created now, **When** it is used 13 days later, **Then** it works and its end moves to 14 days
   after that use, with a fresh cookie whose `Max-Age` is 1209600.
2. **Given** a session not used for 14 days, **When** it is used, **Then** the request is anonymous (401 on guarded
   routes, `authenticated: false` on `/api/me`) and the stored session is deleted.
3. **Given** a sign-in, **Then** the cookie carries `Max-Age=1209600`.
4. **Given** a session renewed less than an hour ago, **When** it is used again, **Then** nothing is written and no
   cookie is sent.
5. **Given** a session row without a stored end (written by the previous image), **Then** it ends 14 days after it was
   created.

### User Story 2 - A token ends after 90 days and can be revoked (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a token created now, **Then** the list and the creation answer show `expiresAt` 90 days later.
2. **Given** a token 90 days old, **When** it is used on REST or MCP, **Then** it is refused like an unknown token.
3. **Given** a token without a stored end, **Then** it ends 90 days after it was created.
4. Revoking a token still works at any time (existing behaviour).

### User Story 3 - A token hash is unique (Priority: P2)

1. **Given** a stored token, **When** another token with the same hash is stored, **Then** the store refuses it.

### User Story 4 - A token does what its scope says (Priority: P2)

1. **Given** an upload token, **When** it calls a library media tool, **Then** it is refused (existing scenarios), and
   it can still upload a pack through REST and reserve slugs (existing scenarios).
2. **Given** an edit token whose owner is now a contributor, **When** it lists or reads snapshots, **Then** `createdBy`
   is shown; an upload token of an editor sees null.

### Edge Cases

- Renewal runs before the request's authentication: it never renews an ended session (it deletes it), so the
  session check that follows finds no session and the request is anonymous.
- Clock: every expiry uses the injected clock, so tests are deterministic.
- A bearer-token or test-header request never renews a session or sets a session cookie.
- Duplicate hashes already stored: the migration fails without changes; revoke one token and re-run.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A session MUST end 14 days after its last renewal (or its creation when it has no stored end); an ended
  session MUST be refused and deleted when presented.
- **FR-002**: A valid session MUST be renewed to 14 days from now when it is used and its last renewal is more than an
  hour old, and the response MUST then carry the session cookie again with `Max-Age=1209600`.
- **FR-003**: Sign-in MUST set the cookie with `Max-Age=1209600` and store the session's end.
- **FR-004**: A token MUST end 90 days after creation (stored at creation; computed for rows without one); an ended
  token MUST be refused by the REST strategy, the MCP resolver and the token verifier of the Claude connector.
- **FR-005**: `McpToken` MUST include `expiresAt`.
- **FR-006**: `mcp_tokens.token_hash` MUST be unique.
- **FR-007**: The snapshot read tools MUST show `createdBy` to `edit` tokens and null to `upload` tokens.
- **FR-008**: The `upload` permission's meaning MUST be documented (REST uploads, slug reservations, reads).
- **FR-009**: One migration MUST add the nullable `sessions.expires_at` and `mcp_tokens.expires_at` and the unique
  hash index, with a down; the previous image MUST keep working on the new schema.

### Key Entities

- **Session**: gains `expiresAt` (nullable timestamp).
- **MCP token**: gains `expiresAt` (nullable timestamp); `tokenHash` unique.

## Success Criteria *(mandatory)*

- **SC-001**: No session is accepted 14 days after its last use; no token 90 days after its creation.
- **SC-002**: Staff who use the CMS at least once every 14 days are never signed out by expiry.
- **SC-003**: The migration rolls back and forward again (`test:db` round trip) without losing data it did not add.

## Assumptions

- The web app needs no change: it already handles 401 by showing the sign-in.
- MCP users must create a new token every 90 days; the token list shows when each one ends.
