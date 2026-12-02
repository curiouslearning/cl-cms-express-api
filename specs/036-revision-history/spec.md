# Feature Specification: Publish preview, revision history and rollback

**Feature Branch**: `claude/clt-220-revisions-5de847`

**Created**: 2026-11-30

**Status**: Draft (TL decisions on the ticket stand; interpretations below are recorded, not open)

**Jira**: [CLT-220](https://curiouslearning.atlassian.net/browse/CLT-220) (T19 of the manifest v2 plan, epic
[CLT-198](https://curiouslearning.atlassian.net/browse/CLT-198)). Depends on
[CLT-209](https://curiouslearning.atlassian.net/browse/CLT-209) (spec 032, merged in express-api PR #22). Takes over the
session-only rollback tests of the cancelled [CLT-225](https://curiouslearning.atlassian.net/browse/CLT-225) (AC13).

**Input**: CLT-220 "[CMS] Manifest v2 · API · Publish preview, history and rollback".

## Overview

**User story**: As an editor, I want to see what will change before I publish, see past publishes and put an earlier
one back, so that I can avoid and undo mistakes quickly.

Spec 032 publishes the current CMS data as a new **revision** and stores every generated file in it. This feature adds:

- **Preview**: generates the files from the current data, writes nothing, and compares them with the live revision's
  stored files, language by language and app by app. It also lists the app problems that keep apps out.
- **History**: the revisions, newest first, a page at a time; one revision with its file list, and for admins the
  stored JSON.
- **Rollback**: an editor in a browser session puts an earlier published revision's files back as a **new** revision,
  through the same check / write / purge / record steps as publish.
- **Live status** says when the live revision is a rollback, and of which revision.

## Words used in this spec

- **Revision, live revision, running publish, editor, purger, referenced files**: as in spec 032.
- **Rollback of N**: a revision made by rolling back to revision N. It records N.
- **Target**: the revision a rollback puts back.
- **Change**: one difference between the files that would be published now and the live revision's files.
- **Problem**: why an app that is switched on cannot be published (the spec 029 app problems: missing pack, pack not
  ready, missing icon, invalid engine settings, missing book pack, …).

## Clarifications

### Decisions already taken by the TL (on the ticket)

- No "preview token" on publish: publish uses the current data; the confirm dialog shows the counts.
- Keep every revision; no retention or deletion in this ticket.
- Rollback restores retired languages as stored, with a warning.
- 2026-11-17 (Miguel): rollback is human-session only, like publish (bearer and MCP tokens are refused).

### Interpretations made in this spec (checked against the ticket and the code)

- **I1. "developer/admin role only" for `?include=json`** means the `admin` role: the CMS has three roles (`admin`,
  `user`, `contributor`) and no developer role. Anyone else asking for the JSON gets `403 FORBIDDEN`.
- **I2. Preview, history, one revision and live status are read-only** and open to anyone signed in (session or
  bearer token, every role), like `GET /api/revisions/live` in spec 032. Only rollback and the JSON are restricted.
- **I3. A rollback's files carry the new revision's number and time.** The target's files are written again with
  `revision` set to the new number in every file and `publishedAt` in `index.json` set to the rollback's start time;
  nothing else changes. Devices see a newer revision and fetch it. The new revision stores the files exactly as
  written, so a later preview compares against them (AC5).
- **I4. Problems listed by preview** are those of apps that are switched on (`on`) in `active` languages: the apps an
  editor expects to publish but which will be left out. Apps switched off, and apps of draft or retired languages,
  are not listed.
- **I5. Preview reports every difference that changes what app users get.** Besides the ticket's kinds (language
  added/dropped, app added/dropped, title, order, pack), a language lists which of its other index fields or its asset
  set changed, and an app lists which of its other fields changed (URL, orientation, user type, cacheable, icon,
  engine, book). Without this, "nothing to publish" could hide a real change. The revision number and the publish time
  are never a change.
- **I6. Why a language is dropped**: `not-active` (draft or retired now), `no-visible-apps` (active but no app can be
  published), or `deleted` (no longer in the CMS).
- **I7. A pack change shows the pack ids and, when the CMS still has them, their version numbers** (the stored files
  hold only the id).
- **I8. "Anything to publish"** is true when at least one language would be published and there is at least one
  change. With no publishable language, publish would be refused (`NOTHING_TO_PUBLISH`), so it is false even when
  languages would be dropped.
- **I9. Refusals that look only at the target create no revision**: not found (`404 NOT_FOUND`), the live
  revision (`409 ROLLBACK_TARGET_LIVE`), a target that is not published, i.e. failed or still running
  (`409 ROLLBACK_TARGET_NOT_PUBLISHED`, with its state). A running publish gives `409 PUBLISH_RUNNING` and creates no
  revision either, as in spec 032. Once the rollback holds the slot, a refusal (missing files, an invalid file) or a
  storage failure is recorded as a `failed` revision with `rollbackOf` set, exactly like publish.
- **I10. The warning for a restored language** covers any language in the target that is not `active` now (retired,
  draft, or deleted from the CMS): code `RESTORED_INACTIVE_LANGUAGE`, with the language code and a message naming its
  status. The ticket names retired languages; draft and deleted ones are just as invisible to the CMS editor.
- **I11. History paging** uses `limit` (1–200, default 50) and `offset` (≥ 0), like the library lists, and answers
  `{ items, total, limit, offset }`. Each item has the revision's number, state, who, start and end time, summary,
  warnings, `rollbackOf` and, when failed, the error's code and message (never its stored internal details).
- **I12. The `Location` of a created revision** (publish and rollback) is now `/api/revisions/{number}`, which exists
  from this feature on (spec 032 pointed to `/live` only because there was no per-number route).
- **I13. Rollback re-checks the target's files** with the v2 validator after restamping them, so a file that no longer
  matches the format is refused (`422 V2_INVALID_FILE`) instead of reaching devices.

### Session 2026-11-30 (`/speckit-clarify`)

The coverage scan (scope, roles, data model, errors, edge cases, completion signals) found no ambiguity that the
ticket, its TL decisions and I1–I13 leave open, so no question was asked. Three points were checked and settled from the
code: the CMS has no developer role (I1); a language can be deleted (I6 `deleted`); the web client (CLT-211) reads
neither `Location` nor rejects unknown fields, so I12 and the added `rollbackOf` field do not break it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An editor previews what a publish would change (Priority: P1)

**Why this priority**: it prevents mistakes before they reach app users.

**Independent Test**: arrange data and a live revision, call the preview, check the answer and that nothing was
written and no revision was created.

**Acceptance Scenarios**:

1. **Given** nothing was ever published and one publishable language, **When** anyone signed in asks for the preview,
   **Then** it compares against no revision, lists that language and its apps as added, says there is something to
   publish, and nothing is written or recorded (AC1, AC3, AC12 "preview first time").
2. **Given** the live revision was published from the current data, **When** the preview is asked for, **Then** it
   lists no change and says there is nothing to publish (AC3, AC12 "no change").
3. **Given** a live revision, **When** a language becomes publishable, **Then** the preview lists it as added with its
   apps (AC2).
4. **Given** a live revision, **When** a published language is retired, set to draft, loses its last visible app, or is
   deleted, **Then** the preview lists it as dropped with reason `not-active`, `no-visible-apps` or `deleted` (AC2).
5. **Given** a live revision, **When** an app is added to or dropped from a published language, **Then** the preview
   lists the app as added or dropped under that language (AC2).
6. **Given** a live revision, **When** an app's title changes, **Then** the preview shows the old and new title (AC2).
7. **Given** a live revision, **When** the order of a language's apps changes, **Then** the preview shows the old and
   new order (AC2).
8. **Given** a live revision, **When** a new version of one of an app's packs becomes the one published, **Then** the
   preview shows, for that pack kind, the old and new pack (id and version) (AC2).
9. **Given** an app that is switched on in an active language has a problem, **When** the preview is asked for,
   **Then** it lists the language, the app and the problem (AC4).
10. **Given** the live revision is a rollback, **When** the preview is asked for, **Then** it compares against the
    rollback's stored files and says the compared revision is a rollback of N (AC5).
11. **Given** no language would be published, **When** the preview is asked for, **Then** it says there is nothing to
    publish even if languages would be dropped (I8).

---

### User Story 2 - Anyone signed in sees the history; an admin can read a revision's JSON (Priority: P2)

**Why this priority**: an editor must find the revision to roll back to; admins debug what devices got.

**Acceptance Scenarios**:

1. **Given** several revisions (published, failed, a rollback), **When** the history is read, **Then** it lists them
   newest first with number, state, who, when, summary, warnings and "rollback of N", plus the total (AC6).
2. **Given** more revisions than the page size, **When** a page is asked for with `limit` and `offset`, **Then** it
   returns that page and the total; an out-of-range `limit` or `offset` is `400`.
3. **Given** a revision, **When** it is read by number, **Then** the answer has its summary and the list of file paths,
   without JSON (AC7).
4. **Given** an admin, **When** a revision is read with `?include=json`, **Then** each file comes with its stored JSON
   (AC7); an editor or contributor gets `403` (I1).
5. **Given** a number that is not a positive integer, **Then** `400`; a number with no revision, **Then**
   `404 NOT_FOUND`.

---

### User Story 3 - An editor rolls back to an earlier revision (Priority: P1)

**Why this priority**: it undoes a bad publish quickly.

**Acceptance Scenarios**:

1. **Given** revisions 1 and 2 are published (2 is live), **When** an editor in a session rolls back to 1, **Then** the
   answer is `201` with a new revision 3, state `published`, `rollbackOf: 1`, a new time; revision 1's files are
   written again carrying revision 3; the CDN is asked to clear them; and the live status says revision 3 is a
   rollback of 1 (AC8, AC11, AC12 "rollback normal").
2. **Given** the target references a pack manifest or icon that is no longer in the content bucket, **When** an editor
   rolls back to it, **Then** the answer is `422 MISSING_FILES` listing each missing file with its language and app,
   nothing is written, and the new revision is recorded `failed` with `rollbackOf` (AC9, AC12 "missing pack").
3. **Given** the target is the live revision, **Then** `409 ROLLBACK_TARGET_LIVE` and no revision is created (AC9,
   AC12 "live target").
4. **Given** the target is failed, **Then** `409 ROLLBACK_TARGET_NOT_PUBLISHED` and no revision is created (AC9).
5. **Given** a publish or rollback is running, **Then** `409 PUBLISH_RUNNING` and no revision is created (AC9, AC12
   "during a running publish").
6. **Given** the target has a language that is now retired, **When** an editor rolls back, **Then** the language is
   restored and the answer (and stored revision) carries a `RESTORED_INACTIVE_LANGUAGE` warning naming it (AC10).
7. **Given** a rollback whose write fails part-way, or whose CDN purge fails, **Then** it behaves exactly like publish
   (`503 PUBLISH_WRITE_FAILED` with what was written; `201` with `CDN_PURGE_FAILED`) (AC8, shared path).

---

### User Story 4 - Rollback is for a human in a browser session only (Priority: P1)

**Acceptance Scenarios** (AC13, moved from CLT-225; each asserts that no revision was created and nothing written):

1. **Given** an `upload` bearer token, **When** it asks for a rollback, **Then** `403 FORBIDDEN` with the session
   message ("requires a signed-in session").
2. **Given** no credential, **Then** `401 UNAUTHENTICATED`.
3. **Given** a session cookie together with a bearer token, **Then** the bearer token wins and the answer is `403` with
   the session message.
4. **Given** a bearer token owned by a contributor, **Then** the answer has the session message, not the role message
   (the session check runs before the role check).
5. **Given** a contributor in a session, **Then** `403` with the role message.
6. **Given** `docs/openapi.yaml` documents the rollback operation with bearer security, **Then** the contract check
   fails.

### Edge Cases

- Preview while a publish is running: allowed; it compares against the live revision.
- Preview when the generator refuses the data: `422 V2_INVALID_FILE` naming the file and field; nothing recorded.
- Rollback to a revision that was itself a rollback: allowed; the new revision records the number it was asked for.
- Rollback to a revision made on another bucket: allowed only from revisions of this environment; every revision in
  one database was written by this environment's server, so no extra check.
- A pack in the live revision that the CMS no longer has: its version is shown as unknown (null).
- Two rollbacks or a rollback and a publish at the same moment: one starts, the other gets `409 PUBLISH_RUNNING`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Preview MUST generate the files from the current CMS data exactly as publish would, write nothing,
  create no revision, and compare them with the live revision's stored files (or with nothing).
- **FR-002**: Preview MUST answer the compared revision (number, rollback of N) or none, the changes per language, the
  problems, whether there is anything to publish, and the counts (languages, apps) that would be published.
- **FR-003**: Changes MUST be grouped by language code and keyed by app id, with the kinds of I5 and the reasons of I6.
- **FR-004**: History MUST list revisions newest first, paged (I11).
- **FR-005**: One revision MUST be readable by number with its file paths; its stored JSON only for admins (I1).
- **FR-006**: Rollback MUST be refused, in this order, for: no session (403/401), not an editor (403), a malformed
  number (400), an unknown number (404), a target that is not published (409), the live target (409), a running
  publish (409).
- **FR-007**: Rollback MUST write the target's files (restamped, I3) through the same steps as publish: check every
  referenced pack manifest and icon exists, write the language files then `index.json` under the write fence, ask the
  CDN to clear them, record the revision with `rollbackOf`.
- **FR-008**: Publish and rollback MUST share one implementation of "check, write, purge, record".
- **FR-009**: Rollback MUST warn for each restored language that is not active now (I10).
- **FR-010**: Every revision answer (publish, rollback, live, history, one revision) MUST carry `rollbackOf` (null when
  not a rollback).
- **FR-011**: Every new operation MUST be documented in `docs/openapi.yaml` with its roles and security; rollback with
  session-only security.

### Key Entities

- **Revision** (spec 032) gains **rollback of**: the number of the revision it restored, or none.
- **Preview**: the compared revision, the language changes, the problems, the counts, and whether there is anything to
  publish. Not stored.

## Success Criteria *(mandatory)*

- **SC-001**: An editor sees every change of AC2 before publishing, and "nothing to publish" only when app users would
  get the same content.
- **SC-002**: An editor can put an earlier published revision back in one action, and the live status then names it.
- **SC-003**: A tool or agent token can never roll back; tests fail if the session guard is removed or moved after the
  role guard, or if the contract documents bearer security for rollback.
- **SC-004**: The history of an environment with hundreds of revisions is read a page at a time.

## Assumptions

- Revisions are few and small (a few KB of JSON each); the history page reads no files.
- The CDN purger and the content bucket are those of spec 032; nothing about the bucket changes.
- The screens are CLT-222 (T20); this feature is API only. Restoring CMS data and deleting revisions are out of scope.
