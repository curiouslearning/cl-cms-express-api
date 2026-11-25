# Feature Specification: Editor routes for app overrides, deleting one pack version, and safe clean-up

**Feature Branch**: `claude/clt-213-editor-routes-5a4022`

**Created**: 2026-11-25

**Status**: Ready. The ticket lists no open question ("Needs Miguel: none"); the interpretations this spec makes are
recorded under "Clarifications" and in [research.md](research.md), and flagged for Miguel in the hand-over.

**Jira**: [CLT-213](https://curiouslearning.atlassian.net/browse/CLT-213) (T12 of the manifest v2 plan, epic
[CLT-198](https://curiouslearning.atlassian.net/browse/CLT-198)). Roadmap: the manifest v2 stage (feature F-numbers of
the roadmap doc are not given on the ticket).

**Input**: CLT-213 "[CMS] Manifest v2 · API · Editor routes: app overrides, delete one pack version, safe clean-up".
Builds on [CLT-206](https://curiouslearning.atlassian.net/browse/CLT-206) (spec 029: the language app-list builder,
`pickLiveVersion` and the `language_app_overrides` table) and
[CLT-209](https://curiouslearning.atlassian.net/browse/CLT-209) (spec 032: publish and revisions). Both are merged.
Unblocks CLT-214, CLT-215, CLT-236, CLT-143 and CLT-223.

## Overview

**User story**: As an editor, I want to hide, remove, rename or reorder an app in one language, and to delete a bad
pack version, so that the published list is what we want and I can undo a bad upload (decisions D2, D4).

Three groups of routes:

1. **App overrides** under `/api/languages/:code/apps`: read a language's app list (spec 029), and change one app's
   state, title or place in the order, or reset it to automatic. Overrides are sparse: a row exists only while it
   differs from the default.
2. **Delete one version**: `DELETE /api/content-items/:id` deletes one pack version with its private ZIP and icon and
   its public pack files and icon, without breaking what app users have: a version the live revision uses is kept
   unless the editor forces it, and its public files stay while any of the last 10 revisions uses them.
3. **Safe clean-up**: `DELETE /api/content-items/superseded` keeps the newest 2 versions of every slot and every version
   the last 10 revisions use. It no longer reads manifest pins.

## Words used in this spec

- **App list**: what the spec 029 builder answers for one language (`LanguageAppList`): one entry per app that has a
  language pack in that language, each with its state, title, saved order, packs and problems.
- **App key**: `<engine>` or `<engine>:<book>` (spec 026), e.g. `ftm` or `crwp:the-cat`.
- **Override**: a row of `language_app_overrides` for (language, app key): state `on` | `off` | `removed`, an optional
  title, an optional saved order, and who changed it and when.
- **Default**: state `on`, no title (the book or engine title applies), no saved order. No row means the default.
- **Known app key** (for one language): a key that is in the language's app list, or that has an override row.
- **Slot**: the versions of one logical pack (same kind, engine, book and language); spec 029 picks the live one with
  `pickLiveVersion` (highest version).
- **Revision files**: the language files a revision recorded (spec 032). A pack version is **used by** a revision when
  one of its language files lists the version's id among an app's packs. Its icon (`static/icons/<id>.png`) belongs to
  the language pack's id.
- **Live revision**: the published revision with the highest number (spec 032).
- **Last 10 revisions**: the 10 revisions with the highest numbers, whatever their state, together with the live
  revision when it is older than those (research R2).
- **Public files of a version**: everything under `static/packs/<id>/` in the content bucket, and `static/icons/<id>.png`.
- **Private files of a version**: its ZIP (`storageKey`) and uploaded icon (`iconStorageKey`) in the uploads store.
- **Kept public files**: public files of a deleted version that are not deleted yet because a recent revision uses
  them; the version is recorded as a **pending pack deletion** until they are.

## Clarifications

### Session 2026-11-25 (agent, from the ticket and the code; no human questions were needed)

- Q: Which roles may read and write overrides, and may bearer (MCP) tokens write them? → A: Reading: anyone signed in
  (session or token; AC1). Writing: editor roles (`admin`, `user`); contributors get 403 (AC2). Tokens are allowed:
  CLT-236 adds MCP tools for the same changes, and the ticket asks for no session-only rule.
- Q: What does a write answer? → A: `PUT` routes answer `200` with the language's app list after the change (the same
  body as `GET`), so the Apps tab redraws from one answer. The reset `DELETE` answers `204` (constitution IV).
- Q: What does "unknown app key" mean (AC6)? → A: A key that is neither in the language's app list nor has an override
  row. A `removed` app keeps its row, so it can always be set back to `on`, even after its language packs are gone.
- Q: May `removed` apps be named in an order (AC4)? → A: No. The order lists exactly the language's non-removed apps
  (state `on` or `off`) of the app list, each once. A missing, unknown, removed or repeated key is a 400 and nothing
  changes. Removed apps keep whatever saved order they had.
- Q: Which saved order values does an order write store? → A: 1, 2, 3 … in the given order. Only rows whose order
  changes are written (they get `updatedBy` and `updatedAt`); the others are untouched (AC8, AC9).
- Q: Which rows count as "the last 10 revisions" (AC11, AC13)? → A: The 10 highest-numbered revisions whatever their
  state (a failed publish may have written some language files before it stopped), plus the live revision whenever
  it is not among them (so a run of failed publishes never frees the live revision's packs). A revision without
  recorded files uses nothing.
- Q: How does a forced delete answer, and how do other deletes answer? → A: A delete of a version the live revision
  uses, with `?force=true`, answers `200` with the deleted version, `publicFilesKept: true` and a message that says to
  publish again. Every other successful delete answers `204`.
- Q: Who deletes kept public files later (AC11 "stay until no revision in the last 10 uses them")? → A: The superseded
  clean-up (`DELETE /api/content-items/superseded`): it also deletes the kept public files of every pending pack
  deletion that no revision in the last 10 uses any more. A delete whose public files could not all be deleted is
  pending too, so the next clean-up tries again.
- Q: Does the clean-up still keep production versions? → A: Yes. Until CLT-223 removes the old publishing flow, a
  `production` version may still be served by it, so the clean-up keeps it as it does today. The ticket's two new
  rules are added; only the manifest-pin rule is dropped.
- Q: Does deleting one version check status or manifest pins? → A: No. The ticket's only rule is the live revision
  (AC11). The old flow's manifests may pin a deleted version; that is flagged for Miguel (CLT-223 removes them).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See and change a language's apps (Priority: P1)

An editor opens a language's app list and hides an app (`off`), removes it (`removed`), puts it back (`on`), renames it,
or resets it to automatic.

**Why this priority**: it is what the Apps tab (CLT-214) and the MCP tools (CLT-236) need first.

**Independent Test**: through HTTP on the mock data: `GET`, then each `PUT` and the reset, checking the answer and the
stored override row.

**Acceptance Scenarios**:

1. **Given** any signed-in user, **When** they `GET /api/languages/en/apps`, **Then** 200 and the spec 029 app list of
   `en` (AC1).
2. **Given** an editor, **When** they `PUT /api/languages/en/apps/ftm/state` with `{ "state": "off" }`, **Then** 200, the
   app list shows `ftm` as `off`, and the row records the editor's email and the time (AC2, AC9).
3. **Given** a contributor, **When** they send any write, **Then** 403 and nothing changes (AC2).
4. **Given** an editor, **When** they `PUT …/title` with `{ "title": "  Feed the Monster  " }`, **Then** the title is
   stored trimmed; **When** they send `{ "title": "" }`, `{ "title": "   " }` or `{ "title": null }`, **Then** the
   title is cleared and the default title applies (AC3).
5. **Given** an app with an override, **When** an editor sends `DELETE …/override`, **Then** 204 and the app is
   automatic again (no row) (AC5).
6. **Given** an unknown language, **Then** every route answers 404 (AC6).
7. **Given** a key with no app and no override row, **Then** the state, title and reset routes answer 404; **Given** a
   `removed` app whose language packs are gone, **When** an editor sets it `on`, **Then** 200 (AC6).
8. **Given** an app with the default override, **When** an editor sets `on` with no title and no order, **Then** the
   row is deleted; **When** they set the title back to default on an `on` app with no order, **Then** the row is
   deleted (AC8).
9. **Given** a malformed code, app key or body, **Then** 400 and nothing changes (AC14).

### User Story 2 - Reorder a language's apps (Priority: P1)

**Independent Test**: `PUT /api/languages/en/apps/order` with every non-removed app, then `GET` shows that order.

**Acceptance Scenarios**:

1. **Given** the language's non-removed apps, **When** an editor saves them in a new order, **Then** 200 and the list
   follows it (AC4).
2. **Given** a list that misses an app, names an unknown or removed one, or names one twice, **Then** 400 and no row
   changes (AC4).

### User Story 3 - Overrides survive new uploads (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an app is `removed`, **When** a new language pack version is uploaded, **Then** it stays `removed` (AC7).
2. **Given** an app is `off` with a title and a saved order, **When** a new version is uploaded, **Then** it stays `off`
   with that title and order (AC7).

### User Story 4 - Delete one bad pack version (Priority: P1)

**Independent Test**: on the mock data with a published revision: delete a version that no revision uses, one the live
revision uses (refused, then forced), and one an older revision uses; check rows, both stores and the pending list.

**Acceptance Scenarios**:

1. **Given** a version no revision in the last 10 uses, **When** an editor sends `DELETE /api/content-items/:id`,
   **Then** 204; its row, private ZIP and icon, public pack files and public icon are gone (AC10).
2. **Given** a version the live revision uses, **When** an editor deletes it without `force`, **Then** 409
   `VERSION_IS_LIVE` naming the live revision, and nothing changes (AC11).
3. **Given** the same, **When** they send `?force=true`, **Then** 200 with `publicFilesKept: true` and a message that
   says to publish again; the row and private files are gone, the public files stay, and the version is a pending pack
   deletion (AC11).
4. **Given** a version an older revision (one of the last 10) uses but the live one does not, **When** an editor deletes
   it, **Then** 204; row and private files gone, public files kept and pending (AC11).
5. **Given** the newest version of a language pack is deleted, **When** the app list is built (and so the next
   Publish), **Then** it uses the next newest version (AC12).
6. **Given** a contributor, **Then** 403; **Given** an unknown id, **Then** 404; **Given** a malformed id or `force`,
   **Then** 400 (AC10, AC14).
7. **Given** a public file that cannot be deleted, **When** a version is deleted, **Then** the delete still succeeds,
   the failure is logged, and the version stays pending so the next clean-up tries again.

### User Story 5 - Safe clean-up of superseded versions (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a slot with versions 1 to 4 (development), **When** an editor runs the clean-up, **Then** versions 1 and 2
   go (with their private and public files) and 3 and 4 stay (AC13).
2. **Given** version 1 of that slot is used by one of the last 10 revisions, **Then** it stays (AC13).
3. **Given** a version a manifest pins, **Then** the pin plays no part (AC13).
4. **Given** a production version that is not among the newest 2, **Then** it stays (Clarifications).
5. **Given** a pending pack deletion no revision in the last 10 uses any more, **When** the clean-up runs, **Then** its
   public files are deleted and it is no longer pending; one still used stays pending.
6. **Given** `GET /api/content-items/superseded`, **Then** it lists exactly what `DELETE` would remove.

### Edge Cases

- An app key in a URL with a `:` (`crwp:the-cat`) works plain or percent-encoded (`crwp%3Athe-cat`).
- A language code in capitals is read as on the other language routes (trimmed, lower-cased).
- An order with an empty list is valid only when the language has no non-removed app.
- Deleting a version whose files are already gone succeeds (deletes are idempotent).
- Deleting a version while a publish runs: the publish may have checked the version's files before the delete; this
  race is accepted and noted (research R9).
- A revision whose recorded file is not a language file (`index.json`) contributes nothing.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `GET /api/languages/:code/apps` MUST answer the spec 029 app list of the language for any signed-in user;
  unknown language → 404.
- **FR-002**: `PUT /api/languages/:code/apps/:appKey/state` with `{ state: "on" | "off" | "removed" }` MUST set the
  state (editor roles).
- **FR-003**: `PUT /api/languages/:code/apps/:appKey/title` with `{ title: string | null }` MUST store the trimmed title,
  or clear it when null, empty or whitespace only (at most 200 characters after trimming).
- **FR-004**: `PUT /api/languages/:code/apps/order` with `{ appKeys: string[] }` MUST store orders 1…n for exactly the
  language's non-removed apps; any other list → 400 `VALIDATION_ERROR` with one issue per missing, unknown (or removed) and
  repeated key, and no write. The writes of one order MUST be atomic.
- **FR-005**: `DELETE /api/languages/:code/apps/:appKey/override` MUST delete the row (204); a known key with no row is
  already automatic (204).
- **FR-006**: Unknown language → 404 on every route; unknown app key (not in the list and no row) → 404 on the state,
  title and reset routes.
- **FR-007**: After every write the row MUST be deleted when it equals the default (state `on`, no title, no order);
  otherwise it is stored with `updatedBy` (the user's email) and `updatedAt` (the server clock).
- **FR-008**: Overrides MUST be keyed by (language, app key) only, so new pack versions keep them (AC7).
- **FR-009**: `DELETE /api/content-items/:id[?force=true]` (editor roles) MUST delete the version's row and private
  files, and its public files unless a revision in the last 10 uses it.
- **FR-010**: When the live revision uses the version and `force` is not `true`, the delete MUST answer 409
  `VERSION_IS_LIVE` with `details.liveRevision` and change nothing. With `force=true` it MUST answer 200
  `{ item, publicFilesKept: true, message }`, the message saying to publish again.
- **FR-011**: A deleted version whose public files are kept, or could not all be deleted, MUST be recorded as a pending
  pack deletion (item id, who, when) before its row is deleted.
- **FR-012**: Public files MUST be deleted pack manifest first, then the rest of `static/packs/<id>/` (found by listing
  the prefix) with bounded concurrency, then the icon. A failed delete is logged and leaves the deletion pending.
- **FR-013**: `DELETE /api/content-items/superseded` MUST remove a version only when it is `development`, not among the
  newest 2 versions of its slot, and not used by any revision in the last 10; it MUST delete the removed versions'
  private and public files; it MUST NOT read manifest pins. `GET` MUST preview the same set.
- **FR-014**: The clean-up MUST also delete the public files of every pending pack deletion that has no row and that
  no revision in the last 10 uses, and then forget it.
- **FR-015**: The object store MUST offer `list(prefix)`: the keys under a prefix, sorted (memory, local and GCS
  drivers).
- **FR-016**: Every input MUST be parsed with Zod (constitution IV); `docs/openapi.yaml` MUST list the new routes with
  their security and roles, and the contract test MUST pass.
- **FR-017**: Deleting a version and removing superseded versions MUST call the content-items `onChange` (old flow
  rebuild), as other editorial changes do.

### Key Entities

- **Language app override** (existing table `language_app_overrides`): language code, app key, state, title, sort
  order, updated by, updated at.
- **Pending pack deletion** (new table `pending_pack_deletions`): item id (primary key), deleted by, deleted at.
- **Revision** (existing): its recorded language files are read to find the pack ids it uses.

## Success Criteria *(mandatory)*

- **SC-001**: Every acceptance criterion AC1–AC14 of CLT-213 has at least one passing scenario (traceability table in
  tasks.md).
- **SC-002**: `npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80%) and `npm run test:db` pass on every
  task commit.
- **SC-003**: A forced delete of a live version never removes a public file the live revision lists.

## Assumptions

- The CMS screens (T13, T14) and overrides for all languages at once are out of scope.
- The live revision's language files in the bucket are the ones recorded in the revision (spec 032).
