# Feature Specification: Tokens can't change app-facing content without Publish

**Feature Branch**: `feature/083-token-session-only` (from `origin/develop` at `2cc80f2`)

**Created**: 2026-12-11

**Status**: Ready (clarified)

**Input**: Git Issue #83 "Tokens can't change app-facing content without Publish": make session-only the four writes
that still accept a bearer token (rebuild requests, version delete, superseded removal, preview creation) and anything
else that changes what the apps receive without a human Publish; list every token-reachable write; scenarios proving
each refuses a token. Same guardrail as Jira CLT-226 (read as background only). Split out of #70.

**Issue**: #83 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: R-05 (changed: the four writes join the session-only list), R-19 and R-20 (who may delete
versions, remove superseded versions and create previews), R-37 (rebuild requests). R-01, R-04 and R-38 are read and
kept as they are: sign-in, token permissions and the MCP tool list do not change.

## Overview

A bearer token (an MCP token sent as `Authorization: Bearer crmcp_…`) can call every REST route under a `signed-in`
mount. Publish, rollback, promote, demote and old-model publish requests already refuse it with 403 "This action
requires a signed-in session" (spec 024, R-05). Four other writes still accept it. This change makes them session-only
and records, in one table, every write a token can reach and what it changes, so the guardrail "nothing a token does
reaches the apps until a signed-in person presses Publish" can be checked.

## Words used in this spec

- **Token**: a REST bearer token (`crmcp_…`, `upload` or `edit`). OAuth access tokens (`crmcpat_…`) never reach REST.
- **Session**: a signed-in CMS session cookie (or, in tests only, the test identity header, which counts as one).
- **Session-only**: refuses a token with 403 `FORBIDDEN` "This action requires a signed-in session", checked before the
  role, so a token always gets the session message (the spec 024 rule).
- **What the apps receive**: the published v2 files (`static/v2/…`, written only by Publish and rollback), the
  extracted pack files they point to, and the public URLs apps read directly (`/api/public/contents/…`,
  `/api/public/graphemes/…`, `/api/public/words/…`).

## Token-reachable writes (inventory, at `2cc80f2`)

Every REST write under a `signed-in` mount, the most a token can do there (an `edit` token acts as at most `user`, an
`upload` token as `contributor`; admin-only routes are therefore never reachable by a token), and what it changes.
"Publish" means the change reaches apps only at the next human Publish.

| Route | Token today | What it changes | After this change |
|---|---|---|---|
| `POST /api/publishing/rebuild-requests` | edit | Old-model delivery state (records a rebuild request; writes no files) | **session-only** |
| `DELETE /api/content-items/:id` (`force` too) | edit | Deletes a version, its private ZIP and, when no recent revision uses it, its public pack files; forced on a live version it leaves the live revision pointing at a version that no longer exists in the CMS | **session-only** |
| `DELETE /api/content-items/superseded` | edit | Deletes superseded versions and their public pack files | **session-only** |
| `POST /api/content-items/:id/previews` | upload, edit | Creates a 30-minute public capability URL serving the pack set | **session-only** |
| `POST /api/content-items` (upload) | upload, edit | New version (create-only pack paths); an engine upload may change engine settings | unchanged: Publish |
| `PATCH /api/content-items/:id` (notes) | edit | Version notes | unchanged: CMS only |
| `PATCH /api/engines/:slug`, `POST /api/engine-slugs`, `POST /api/core-slugs` | edit / upload | Engine settings; slug reservations | unchanged: Publish / CMS only |
| `/api/languages` writes (create, edit, status, seed, delete) | edit | Languages | unchanged: Publish |
| `/api/languages/:code/apps…` (order, state, title, reset) | edit | App-list overrides | unchanged: Publish |
| `/api/manifests` writes | edit | Old-model manifests (no files written) | unchanged: CMS only |
| `/api/library/snapshots`, `/api/syllables`, `/api/sentences` writes, `/api/ui-texts/import…` | edit | Library rows, snapshots, UI text drafts | unchanged: CMS only (UI text never reaches published files) |
| `/api/graphemes`, `/api/phonemes`, `/api/words` writes, images, audio | edit | Library rows and media; letter pictures and sound and word audio are served at public URLs | unchanged (see Open decision) |
| `/api/apps/:id/contents…` writes (create, edit, resolve, delete) | edit | Gameplay documents, served live at `/api/public/contents/:id` | unchanged (see Open decision) |
| Already session-only: publish, rollback, promote, demote, publish requests, UI text approval, `/api/users`, `/api/mcp-tokens` | none | | unchanged |

The MCP tools (R-38) call none of the four writes: no MCP tool deletes versions, removes superseded versions, creates
previews or requests a rebuild. The MCP tool list does not change.

## Clarifications

### Session 2026-12-11 (answered by the implementing agent from the issue and the living documents; no human was asked)

- Q: Is preview creation session-only for every role, or only for editors? → A: Every role keeps it (contributors
  included), but only with a session. The issue names it "preview creation (any role)"; R-20 keeps "staff" as the
  audience.
- Q: Which check runs first on the four routes? → A: The session check, then the role, as for publish and rollback, so
  a token always gets the session message (spec 024; spec 032 AC16).
- Q: Does a forced version delete (`?force=true`) differ? → A: No: the whole route is session-only, `force` or not.
- Q: Gameplay documents and library media reach apps without Publish (they are served live at public URLs). Do they
  become session-only here? → A: **No, not in this change**; it is recorded as an open decision below. Making them
  session-only would remove MCP tools the living documents require (R-15, R-24, R-38) and REST writes R-11 gives to
  editors with a token, which contradicts the PRD. The issue's own Parts name only the four writes.
- Q: Is a refused token call logged or counted in any new way? → A: No. The existing request log line (status 403)
  is enough; no new metric or log field.

### Open decision (raised to the user, not settled here)

Gameplay document writes (`/api/apps/:id/contents…` and the `app_contents_*` tools) and library media writes
(letter pictures, sound and word audio, and grapheme/word/sound deletes, through REST and the `library_*` tools) change
what `/api/public/contents/…`, `/api/public/graphemes/…` and `/api/public/words/…` serve at once, without a Publish.
Closing that gap needs either session-only writes there (removing MCP features) or serving those public URLs from
published snapshots. That is a product decision for the owner of #83 and CLT-226.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A token cannot delete or clean up versions (Priority: P1)

An MCP client holding an edit token tries to delete a version (forced or not) or remove superseded versions. The CMS
refuses with 403 and the session message, and nothing is deleted. An editor signed in to the CMS still can.

**Why this priority**: deleting a version can strand the live revision and removes public files; it is the most
destructive of the four.

**Independent Test**: with an edit token, DELETE a version and DELETE superseded; both answer 403 and the versions are
still listed.

**Acceptance Scenarios**:

1. **Given** an edit token of an admin, **When** it deletes a development version, **Then** 403 `FORBIDDEN` "requires a
   signed-in session" and the version still exists.
2. **Given** an edit token, **When** it deletes the live version with `?force=true`, **Then** 403 and the version still
   exists.
3. **Given** an edit token, **When** it removes superseded versions, **Then** 403 and every superseded version is still
   listed.
4. **Given** an upload token, **When** it calls either route, **Then** 403 with the session message (not the role
   message).
5. **Given** an editor with a session, **When** they delete a version or remove superseded versions, **Then** it works
   as before (204).

### User Story 2 - A token cannot request a rebuild (Priority: P2)

**Acceptance Scenarios**:

1. **Given** an edit token, **When** it posts a rebuild request, **Then** 403 with the session message and the
   delivery status's request id is unchanged.
2. **Given** an editor with a session, **When** they post a rebuild request, **Then** 202 as before.

### User Story 3 - A token cannot create a preview (Priority: P2)

**Acceptance Scenarios**:

1. **Given** an edit or upload token, **When** it creates a preview of a language pack, **Then** 403 with the session
   message and no preview is created.
2. **Given** a contributor or editor with a session, **When** they create a preview, **Then** 201 as before.

### Edge Cases

- A request carrying both a valid session cookie and a bearer token: the bearer decides (existing rule), so it is
  refused.
- An unknown id with a token: 403 (the session check runs before the lookup), never 404, so a token cannot probe ids.
- The routes stay documented as `cookieAuth` only in `docs/openapi.yaml`; the contract test enforces it.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `POST /api/publishing/rebuild-requests` MUST refuse a bearer token with 403 `FORBIDDEN` "This action
  requires a signed-in session", before the role check.
- **FR-002**: `DELETE /api/content-items/:id` (with or without `force`) MUST refuse a bearer token the same way, before
  the role check and before any lookup.
- **FR-003**: `DELETE /api/content-items/superseded` MUST refuse a bearer token the same way, before the role check.
- **FR-004**: `POST /api/content-items/:id/previews` MUST refuse a bearer token the same way; any role with a session
  keeps it.
- **FR-005**: A refused request MUST change nothing (no deletion, no request id, no preview).
- **FR-006**: The four operations MUST be documented with `security: [cookieAuth]` only, keeping their `x-roles`.
- **FR-007**: The living documents MUST list the four in the session-only set (PRD R-05; DEVSPEC sections 6.3, 16.1,
  17, 26) and carry the token-reachable write inventory with the open decision.

### Key Entities

- None new. The credential kind (`session` or `bearer`) already exists on the resolved caller.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Each of the four writes has at least one scenario where a token is refused and nothing changes, and one
  where a session still succeeds.
- **SC-002**: The contract test passes with the four operations documented as session-only.
- **SC-003**: No MCP tool is added, removed or changed.

## Assumptions

- The web app calls these four routes only with the session cookie, so it notices no change. Scripts or MCP users that
  called them with a token get 403 from now on.
- The test identity header counts as a session (existing rule), so existing scenarios using it keep passing.
- `upload`-scope handling and expiry belong to #70; the `Origin` check belongs to #68.
