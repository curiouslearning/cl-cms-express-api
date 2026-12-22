# Feature Specification: AI pre-fill lands as a draft (API)

**Feature Branch**: `120-ai-prefill-draft` (from `origin/develop` at `f18990d`)

**Created**: 2026-12-21

**Status**: Decided; building. Written and clarified by the agent from the issue, its comment of 19 Dec 2026, the
living documents and the code. The clarify and analyze answers are the agent's, recorded below with their reasons
(CLAUDE.md: stop only on a real product decision the specs and the issue cannot settle; none was found).

**Input**: GitHub issue #120 in curiouslearning/cl-cms-express-api ("AI pre-fill as a draft"), the last part of #53
(F9 · Finish schema-driven authoring). Decided on 19 Dec 2026 (issue comment): a draft is a content version that is
not live, reusing the existing versions with no separate record; editors (`admin`, `user`) accept a draft; an MCP
token cannot accept one. Roadmap: CMS Product Features, Stage 2, **F9** (schema-driven authoring: "AI can
pre-populate it"). Context: #83 (nothing a token does reaches the apps without a person). **Decided on 21 Dec 2026 by
George**, replacing the storage part of the 19 Dec decision: drafts are stored in their own table, not in
`app_content_versions`, so that a previous image running on the new schema cannot see a draft at all and a rollback is
safe by construction. What editors and tokens see does not change (see "Rework after review" below).

**Issue**: #120 in curiouslearning/cl-cms-express-api; the folder number matches it. This folder is the API part; the
web part (showing a draft, Accept and Discard) is in cl-cms-react-app, `specs/120-…` there.

**Requirements touched**: new **R-56** (a token's gameplay data write is a draft; a signed-in editor accepts or
discards it); changed **R-05** (gameplay documents leave the "Partly built" list: a token's write no longer reaches
the apps; accepting and discarding a draft are session-only), **R-24** (drafts, accept, discard), **R-25** (a draft is
never served), **R-38** (the gameplay data tools write drafts and read them).

## How it works today, and what changes

Today every write of a gameplay document stores an immutable content version; the newest per (document, schema
version) is live, and the live one for the active schema version is served at once at `/api/public/contents/:id`.
An AI client with an `edit` token (MCP tools `app_contents_*`, or REST with a bearer token) therefore changes what the
games receive with no person in between (DEVSPEC 6.3.1, "At once").

After this change a document written with a **bearer credential** (any MCP tool, or REST with `Bearer crmcp_…`) is
a **draft**: it is stored in its own table (`app_content_drafts`), checked like any save, but it is never a version,
never live, never served, never the mirror, and holds no reference rows. A signed-in editor **accepts** it (a new live
version is stored from it, checked again) or **discards** it. Writes made with a session are unchanged. Nothing a
token calls changes what is served: it never adopts the previous release's writes and never deletes a document that
has a content row. A document a token creates is a **proposed document**: only drafts, no content row, until a person
accepts its first draft.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An AI's change waits for a person (Priority: P1)

An AI assistant changes a level of a gameplay document through MCP. The game keeps receiving the document as it was;
the CMS shows the change as a draft waiting for review.

**Why this priority**: it is the guardrail itself (#83, F9): AI pre-fill must not reach learners unreviewed.

**Independent Test**: with an `edit` token, update a served document through `app_contents_update`; the public URL
still answers the old document, the document's versions list a draft with status `pending`, and the content lists
that draft.

**Acceptance Scenarios**:

1. **Given** a served document, **When** a token changes its data (MCP or REST bearer), **Then** a draft with
   `draftStatus: "pending"` is stored, `live` and `served` are false, and the public document is unchanged.
2. **Given** a token creates a new document, **When** anyone reads its public URL, **Then** it answers 409
   `CONTENT_VERSION_MISSING` (the previous image: 404): it is a proposed document, one pending draft and no content
   row. It is not in the contents list (unless asked for with `proposed=true`), is not a content needing a version
   for activation, and Publish and the manifests never see it.
3. **Given** a token re-resolves a document's references, **Then** the result is a pending draft too.
4. **Given** a token already left a pending draft for a document and schema version, **When** it writes again for
   the same pair, **Then** the new draft is pending and the earlier one becomes `superseded`.

### User Story 2 - A person accepts or discards the draft (Priority: P1)

An editor signed in to the CMS opens the document, sees the pending draft, and accepts it (it goes live) or discards
it (nothing changes for the games).

**Independent Test**: accept a pending draft with a session; the public URL now serves its document, a new version
with `source: "accepted"` and `basedOnVersionId` = the draft is live, and the draft reads `accepted` with who and
when. Discard another; it reads `discarded`, the public document is unchanged.

**Acceptance Scenarios**:

1. **Given** a pending draft, **When** an editor with a session accepts it, **Then** a live version is stored from the
   draft's document for the draft's schema version, validated and resolved again, and the draft is marked accepted
   (`reviewedBy`, `reviewedAt`), both in one write.
2. **Given** a pending draft, **When** an editor with a session discards it, **Then** it is marked discarded with who
   and when, and nothing else changes.
3. **Given** a bearer token, **When** it calls accept or discard, **Then** 403 `FORBIDDEN` (session only); no MCP
   tool accepts or discards.
4. **Given** a version that is not a pending draft (live, accepted, discarded, superseded), **When** it is accepted or
   discarded, **Then** 409 `CONFLICT`.
5. **Given** a draft whose references are gone or whose document no longer validates, **When** it is accepted,
   **Then** 422 `CONTENT_INVALID` and nothing changes.

### User Story 3 - An AI builds on its own draft (Priority: P2)

An AI client changes three levels one by one with path updates. Each update starts from its pending draft, so the
third draft holds all three changes, and it can read its draft back.

**Independent Test**: two `app_contents_update` path calls; the second draft holds both changes; `app_contents_get`
with `draft: true` returns it.

### Edge Cases

- A token may not change a document's language (it moves the live document): 403. A rename alone is a CMS row only and
  stays allowed; it keeps a previous release's unadopted edit detectable.
- A token may delete only a proposed document (nothing of it is served); a document with a content row (a live
  version, or served from its stored document as `legacy`) needs a session: 403.
- A token's write to a document with no version (served as `legacy`) or with a previous release's unadopted edit
  adopts nothing: its data change is a draft of the document it sent, its re-resolve a draft of the stored document.
- A legacy app without schema versions has no versions to hold a draft: a token's data write there is 403.
- A draft never counts as a live version anywhere: the public route, schema activation (readiness, the mirror), the
  schema versions' content counts, references, usages and delete guards, staleness flags, and the adoption of the
  previous release's writes (a document with only drafts is not "unversioned").
- Accepting an older draft after a newer live version exists: last write wins, as for `basedOnVersionId` today.
- Previous image on the new schema: it never reads `app_content_drafts`, so it serves exactly what it served before;
  a proposed document has no content row, so it does not exist there. The schema down is guarded: it refuses once any
  draft was written, and with the flag only the drafts and their review history are lost.
- Content copy (spec 084) leaves `app_content_drafts` behind: drafts wait for review on the environment they were
  written on, and a proposed document has no content row to take a language from.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A content version stored by a write whose credential is not a session (MCP tool or REST bearer) MUST be
  a draft (`draftStatus: "pending"`): create, data change, and re-resolve.
- **FR-002**: A draft MUST be checked as any save is (schema, references in the document's language) before it is
  stored; a refused draft stores nothing.
- **FR-003**: A draft MUST NOT be live, served, the mirror's source, or have reference rows. Drafts live in their own
  table; every read of the versions reads `app_content_versions` only.
- **FR-004**: At most one pending draft per (document, schema version): a newer token write marks the earlier pending
  one `superseded`, atomically with the insert.
- **FR-005**: `POST /api/apps/:id/contents/:contentId/versions/:versionId/accept` (editor, session) MUST store a live
  version from a pending draft (`source: "accepted"`, `basedOnVersionId` = the draft, by the acceptor) and mark the
  draft `accepted`, atomically; 409 when the version is not a pending draft; 422 when it no longer validates.
- **FR-006**: `POST …/versions/:versionId/discard` (editor, session) MUST mark a pending draft `discarded`; 409
  otherwise.
- **FR-007**: Content summaries and details MUST list the pending drafts (`drafts`); version summaries carry
  `draftStatus`, `reviewedBy`, `reviewedAt`. `GET …/contents/:contentId?draft=true` shows the pending draft for the
  revision (404 when there is none); without `draft=true` a draft is never shown, and a proposed document answers 404
  (FR-011).
- **FR-008**: A bearer token MUST NOT change a document's language, delete a document that has a content row, or
  write data to a legacy app: 403 `FORBIDDEN`. It MUST NOT adopt the previous release's writes.
- **FR-009**: MCP: the write tools say their write is a draft that a person accepts in the CMS; `app_contents_get`
  takes `draft`; `app_contents_update` with `path` starts from the pending draft for the revision when there is one.
- **FR-010**: The OpenAPI document, `docs/mcp-tools.md` and the four living documents describe the above.
- **FR-011**: A token's create MUST store a proposed document: drafts only, no content row. Its public URL answers 409
  `CONTENT_VERSION_MISSING`; it is listed only with `GET …/contents?proposed=true` (summaries with `proposed: true`)
  and by `app_contents_list`; it is read with `draft=true` (404 without), changed and deleted by a token, and accepted
  or discarded by an editor. Accepting its first draft creates the content row and its first live version in one
  write. It never counts as a content (counts, activation, schema version usage).

### Key Entities

- **Draft** (new `app_content_drafts`, migration `0041_content-drafts`): the document, the content, app and schema
  version ids, `status` (`pending`, `superseded`, `discarded`, `accepted`), `source`, `based_on_version_id`, who wrote
  it and when, who reviewed it and when, `seq`; `name` and `lang_code` for a proposed document. A unique partial index
  allows one pending draft per (content, schema version). `app_content_versions` is unchanged (its `source` gains the
  value `accepted`).

## Success Criteria *(mandatory)*

- **SC-001**: No write made with a bearer credential changes what `/api/public/contents/:id` answers (scenarios for
  create, update, path update, re-resolve, language change and delete).
- **SC-002**: An editor turns a pending draft into the served document with one action, and discards one with one.
- **SC-003**: A token's accept or discard is refused in every case (REST 403; no MCP tool).

## Assumptions

- "Token" means any bearer credential: REST `crmcp_…` and MCP (OAuth or token). The rule keys on the credential, not on
  the role, so an admin's `edit` token writes drafts too.
- Schema activation by an admin's `edit` token (#113) stays as it is (an open decision of #83); it serves only live
  versions, so no draft reaches the apps through it.
- Library media written by tokens (#83, #116) is out of scope.
- The audit log (#118) is not widened here; accept and discard are where it would plug in.

## Clarifications

### Session 2026-12-21 (answered by the agent)

- Q: Does accepting flip the draft row or store a new version? → A: a new live version from the draft, re-checked,
  and the draft marked accepted. Reason: "live" is the newest per (document, schema version); flipping an older row
  would not make it newest, and re-checking catches references deleted since the draft was made.
- Q: Can a token discard its own draft? → A: no. The issue gives the decision to a person; a token supersedes its
  draft by writing a new one.
- Q: Several pending drafts per document? → A: one per (document, schema version); a newer one supersedes. Reason: an
  AI building a document step by step leaves one draft to review, not many partial ones.
- Q: Token language change, rename, delete? → A: language change 403 (it moves the live document); rename allowed
  (CMS row, not in the served document); delete allowed only for a document without a live version.
- Q: New error code? → A: no; a version that is not a pending draft is 409 `CONFLICT` with a message, keeping the
  code list unchanged.

### Analyze (answered by the agent)

- Q: Does a draft-only document's mirror (`app_contents.data`) matter? → A: replaced on 21 Dec 2026: a draft-only
  document has no content row at all (a proposed document, "Rework after review").
- Q: Migration ordering with branches building in parallel? → A: this branch takes the next free tag at the time of
  writing (`0041_content-drafts`); a clash at merge is resolved by regenerating on top of `develop` (the tag is named
  in `drizzle/`, `docs/migrations.md`, `rollback.db.feature`, `scripts.db.feature` and DEVSPEC 33).

### Rework after review (21 Dec 2026)

An independent review asked for changes (three high, four medium findings). George decided the storage (above); the
agent answered the rest:

- Q: Where are drafts stored? → A: their own table (George). Every reader of "the current version" reads only
  `app_content_versions`, so the draft filters on the versions are gone; the previous image cannot see a draft.
- Q: A token's create, with drafts in their own table? → A: a proposed document with no content row. A content row
  with the draft's document would be served by the previous image as a legacy document, and counted as a content
  needing a version by activation. With no row, nothing of it exists for the games in either image: the public URL
  answers 409 `CONTENT_VERSION_MISSING` here and 404 on the previous image; Publish and the manifests never read
  contents. Kept out of the default list so that a web app that does not know drafts cannot open it as a document.
- Q: Which documents may a token delete? → A: only proposed documents. Every document with a content row is served
  (a live version) or served from its stored document (`legacy`), or would be on the previous image.
- Q: A token's write to an unversioned document, or one with a previous release's edit? → A: no adoption; a draft of
  what it sent (data change) or of the stored document (re-resolve). Accepting the draft adopts first, as any write of
  a person.
- Q: Content copy? → A: leaves the drafts table behind (above).
