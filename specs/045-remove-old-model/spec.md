# Feature Specification: Remove the old publishing model, part 1: routes, services and leftovers

**Feature Branch**: `45-remove-old-model`
**Created**: 2026-12-31
**Status**: Ready
**Git Issue**: #45. This branch is its part 1; the issue stays open for part 2 (stop reading) and part 3 (export, drop).
**Roadmap**: no feature of the roadmap; it belongs to the Manifest v2 release (cutover plan).
**Requirements touched**: R-05 (built), R-35 (its promote part removed), R-36 and R-37 (removed), R-03, R-09, R-18
(leftover fields).
**Input**: the issue's section "Part 1: routes, services and leftovers (now, one release)".

## User Scenarios & Testing

### User Story 1 - One publishing model answers (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a signed-in admin, **When** any old route is called (`/api/manifests`, `/api/publishing`, a content item's
   `promotion` or `demotion`), **Then** the answer is 404 and nothing changes.
2. **Given** a database with rows in `manifests` and `publishing_state`, **When** a language, an engine and a content
   item change and the server starts again, **Then** both tables hold exactly what they held.
3. **Given** a write made with a token, **Then** it schedules nothing: no rebuild exists any more (R-05).

### User Story 2 - One number of games (Priority: P1)

1. **Given** a language with games in either old channel, **When** it is read through REST or a `languages_*` tool,
   **Then** `games` is the number of its games (each game, or game and book, with a language pack), and equals
   `gamesInProduction` plus `gamesInDevelopment`, which are still answered in this release.

### User Story 3 - No leftover fields (Priority: P2)

1. **Given** the users list, a new or a changed user, **Then** no answer has `autoAddManifest`; a new row stores null.
2. **Given** a `PATCH /api/users/{email}` that sends `autoAddManifest`, **Then** it is refused with 400, as any unknown
   field is; `POST /api/users` ignores it, as it ignores any unknown field.
3. **Given** an upload or its replay, **Then** the answer has no `autoAddedTo`.

### Edge Cases

- The table definitions stay in the schema code, so the next generated migration does not drop the tables; a test
  compares the schema code with the last migration's snapshot.
- Audit entries of the old routes (`/api/manifests`, `/api/publishing`) are still found by their kind of record.
- A version marked `production` stays so: nothing changes `content_items.status` any more. The superseded clean-up,
  the pack preview, the counts and the language delete message still read it (part 2).

## Requirements

- **FR-001**: The six `/api/manifests`, four `/api/publishing` and two content item operations are gone from the server
  and from `docs/openapi.yaml`, with the schemas only they used.
- **FR-002**: The services, repositories, fixtures and seeds of both features are gone, with the start-up step.
- **FR-003**: `languages`, `engines` and `content-items` have no `onChange` port.
- **FR-004**: `games` on every language answer, REST and MCP.
- **FR-005**: `autoAddManifest` is neither accepted nor answered; the column stays.
- **FR-006**: `autoAddedTo` is gone from the upload answer.
- **FR-007**: No migration, no table or column change; a test proves the schema code generates none.
- **FR-008**: `manifests` and `publishing_state` stay in the content copy's "left behind" list and in the audit log's
  record types.

## Success Criteria

- The issue's part 1 "Done when" list, except what CI and the release check prove.

## Clarifications

### Session 2026-12-31 (answered from the issue, the living documents and the code)

- Q: Pack previews use the newest engine and book versions (decided 31 Dec). In this part? → A: No. The issue lists it
  under part 2, because it stops reading `content_items.status`.
- Q: What does a removed route answer to a caller who is not signed in? → A: 404 for a removed mount, as any path no
  resource owns; 401 below `/api/content-items`, which is still a protected mount. Both are what unknown paths answer.
- Q: Where do the two table definitions live? → A: Where they were: `features/manifests` and `features/publishing` keep
  their schema file and an `index.ts` that exports the table (constitution I and V), and nothing else.
- Q: A removed user is added again. What becomes of a stored `auto_add_manifest`? → A: It stays as it was. Nothing reads
  it, and part 3 exports the column.
- Q: Are `promotedBy`, `promotedAt` and `status` still answered on content items? → A: Yes, until part 2.

### Analysis

Every part 1 item of the issue has a task. The issue's "#90's phase 5 line" is a GitHub issue, not a file: it is left
to the person who merges. No conflict with the constitution.

## Choices made while building

None yet.
