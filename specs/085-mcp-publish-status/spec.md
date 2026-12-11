# Feature Specification: MCP read-only publish status

**Feature Branch**: `085-mcp-publish-status` (from `origin/develop` at `2cc80f2`)

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "MCP: read-only publish status (GitHub issue #85). One read MCP tool: the live revision
per language, when and by whom it was published, and the changes waiting for the next Publish. Read-only; Publish and
rollback stay session-only. Reuses the revisions service (live, preview, revision files) through ports."

**Issue**: [#85](https://github.com/curiouslearning/cl-cms-express-api/issues/85) in
curiouslearning/cl-cms-express-api ("MCP: read-only publish status"); milestone Release (Manifest v2), Cutover Plan
MVP 3 (MCP tools, "to create"). Not a roadmap stage feature: it extends F22 (MCP tools) for the Manifest v2 cutover.

**Requirements touched**: R-38 (the MCP tool list gains a publish status read), R-33 (the preview, now also through
MCP), R-32 (the live revision, read only). No new id: the tool exposes existing behaviour (R-32, R-33) through the MCP
server R-38 already describes.

## Overview

Staff see on the CMS's Publish page which revision is live, who published it and when, and what the next Publish
would change (`GET /api/revisions/live`, `GET /api/revisions/preview`, spec 032 and 036). An AI client has no way to
see the same today. This feature adds one read tool, `revisions_get_status`, that answers it from the revisions
service the routes use. It publishes nothing: Publish and rollback stay session-only REST routes (spec 024 rule, #83),
and the contract test keeps refusing any write tool of the revisions feature.

## Clarifications

### Session 2026-12-11 (agent, from the issue, the living documents and the code; no human questions were needed)

- Q: "The live revision per language": a revision is global, so what is per language? → A: Every Publish (and
  rollback) writes the file of every language it publishes, so each language in the live revision is live at that
  revision. The tool lists each language of the live revision with that revision's number and the app ids its file
  lists, and each language the next Publish would add. It does not search older revisions for the last one that
  changed a language (not asked for, and the history is a separate REST read).
- Q: "By whom": revisions store the publisher's email. → A: The tool shows the publisher as their user id and role
  (`{ userId, role, active }`), never the email: no existing tool shows a revision's `startedBy`, and the rule for new
  tool output is roles or ids, not staff emails. An email the users table does not know answers `null`.
- Q: Which "changes waiting for the next Publish"? The old-model change report (`GET /api/publishing/changes`) or the
  v2 preview? → A: The v2 preview (R-33), which is what the Publish page shows and what `POST /api/revisions` would
  write. The old-model report counts uploads and promotions since the last old-model publish, which Manifest v2 no
  longer performs, and it carries emails; it is not used.
- Q: The preview can fail (422 `V2_INVALID_FILE`) while the live status is still readable. → A: The tool still answers:
  `pending` is null and `pendingError` carries the error's code and message. Other failures are tool errors as usual.
- Q: Result size? → A: Optional `language` input narrows the answer to one language (its live entry, its pending
  change and its problems); without it every language is listed. An unknown language is `NOT_FOUND`.
- Q: Who may call it? → A: Any token (`requires: read`), as every read tool.

### Session 2026-12-11 (speckit-clarify, answered by the agent)

- Q: Is a call logged or limited like a write? → A: No. It is a read: it counts against the per-owner request limit
  only, and no `mcp tool write` line is logged (the registry's rule for `requires: read`).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what is live and what the next Publish would change (Priority: P1)

A developer or editor asks their AI client "what's live for Spanish, and what would Publish change?". The client calls
`revisions_get_status` and answers: revision 12 is live, published by an editor (user id, role `user`) on 2026-12-10;
Spanish is in it with two apps; the next Publish would add the book `crwp:the-cat` to Spanish; nothing blocks it.

**Why this priority**: it is the whole issue.

**Independent Test**: publish a language through REST, call the tool, compare with `GET /api/revisions/live` and
`GET /api/revisions/preview`.

**Acceptance Scenarios**:

1. **Given** nothing was ever published, **When** a token calls the tool, **Then** `live` is null, `running` is null,
   and the pending changes equal the REST preview's (every publishable language `added`).
2. **Given** an admin published English with FTM, **When** a token calls the tool, **Then** `live.number`,
   `live.finishedAt` (when it was published) and `live.rollbackOf` match `GET /api/revisions/live`, `live.publishedBy` is the admin's user id
   and role `admin` (no email anywhere in the result), and English is listed with that revision and FTM's app id.
3. **Given** English is live and a new language pack version was uploaded since, **When** the tool is called, **Then**
   English's `pendingChange` is `changed` and `pending.changes` holds the preview's entry for English.
4. **Given** any token, **When** it lists the tools, **Then** `revisions_get_status` is listed and annotated read-only.

---

### User Story 2 - Ask about one language (Priority: P2)

The client passes `{ "language": "en" }` and gets only English's entry, its pending change and its problems.

**Independent Test**: call with and without `language` and compare the English entry.

**Acceptance Scenarios**:

1. **Given** English is live, **When** the tool is called with `{ "language": "EN" }`, **Then** only English is listed.
2. **Given** an unknown code, **When** the tool is called, **Then** the answer is `NOT_FOUND` naming `languages_list`.
3. **Given** a malformed code or any other input field, **When** the tool is called, **Then** the answer is
   `VALIDATION`.

---

### User Story 3 - Publishing stays with people (Priority: P1)

No tool publishes or rolls back. The contract scenario that refuses write tools of `revisions_`, `publishing_` and
`v2_publish_` and any tool name containing "publish" keeps passing with the new tool registered.

**Acceptance Scenarios**:

1. **Given** the app with its real tool modules, **When** the guard scenarios run, **Then** they pass.

### Edge Cases

- A publish is running: `running` gives its number, start time, release time and the starter as id and role.
- The live revision is a rollback: `live.rollbackOf` names the revision it put back.
- The preview fails with `V2_INVALID_FILE`: `pending` is null, `pendingError` is `{ code, message }`, the live part is
  still answered.
- The publisher has since been removed from the allowlist: `publishedBy.active` is false; the id and role stay.
- A language is live but no longer publishable: its entry has `pendingChange: "dropped"`, and `pending.changes` gives
  the reason. Asked for by code, it is answered even when the language was deleted from the CMS (it is still live).
- A Publish finishes between the tool's reads: the live part and the preview can describe different revisions for that
  one answer (`pending.comparedTo.number` differs from `live.number`); calling again gives a consistent answer.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The MCP server MUST offer a read tool `revisions_get_status` to every token (`requires: read`,
  read-only, idempotent, not destructive).
- **FR-002**: Its answer MUST give the live revision (`number`, `startedAt`, `finishedAt` (when it was published),
  `publishedBy`, `rollbackOf`, `summary`, `warnings`)
  or null, and the running publish (`number`, `startedAt`, `releasesAt`, `startedBy`) or null, with the same values as
  `GET /api/revisions/live` except that people are shown as `{ userId, role, active }` or null, never by email.
- **FR-003**: It MUST list per language: the live revision's number and the app ids of its live file (null when the
  language is not live), and its pending change kind from the preview as `pendingChange` (null when none).
- **FR-004**: It MUST give the preview's `comparedTo`, `summary`, `anythingToPublish`, `changes` and `problems` under `pending`,
  equal to `GET /api/revisions/preview` for the same data (narrowed to the language when one is given).
- **FR-005**: When the preview fails with an API error, the tool MUST still answer the live part, with `pending` null
  and `pendingError` `{ code, message }`.
- **FR-006**: An optional `language` input MUST narrow the languages, the changes and the problems to that language;
  a language that is neither in the CMS, nor live, nor in the pending changes is `NOT_FOUND`; a malformed one or any
  other field `VALIDATION`.
- **FR-007**: The tool MUST write nothing and record nothing; no write tool of the revisions feature is added.
- **FR-008**: App titles in the answer are text a person typed; their descriptions MUST say so.
- **FR-009**: The tool MUST have a catalogue entry in `docs/mcp-tools.md` and scenarios tagged `@tool:revisions_get_status`.

### Key Entities

- **Live revision**: the published revision with the highest number; its files list the live languages and apps.
- **Pending changes**: the preview's per-language diff between the live files and what a Publish now would write.
- **Person ref**: `{ userId, role, active }` for the email a revision stores.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: One tool call answers "what is live, since when, by whom, and what would Publish change" for every
  language or for one.
- **SC-002**: For the same data the tool's live and pending parts equal the REST reads in 100% of the scenarios.
- **SC-003**: No email appears in the tool's result in any scenario.
- **SC-004**: The tool list still has no tool that can publish or roll back.

## Assumptions

- The revisions service and its preview are reused unchanged; the tool builds its own service from the routes' deps,
  as `language_apps_*` do.
- The live file's app ids come from the stored revision files (public data on the CDN), read through the service's
  `get`.
- Users are looked up by email through a port wired in `src/app.ts` (the users repository, removed users included).
- Fast mode applies (the user asked for it): `test:db` is not run locally (no Postgres on this machine) and must run
  before merge.
