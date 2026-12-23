# Feature Specification: Tokens can't change app-facing content without a person, the rest of #83 (API)

**Feature Branch**: `083-tokens-and-publish-rest` (from `origin/develop` at `cb51046`)

**Created**: 2026-12-22

**Status**: Decided; building. Written and clarified by the agent from the issue, the product owner's decisions of
22 Dec 2026, the living documents and the code. The clarify and analyze answers are the agent's, recorded below with
their reasons (CLAUDE.md: stop only on a real product decision the specs and the decisions cannot settle).

**Input**: GitHub issue #83 in curiouslearning/cl-cms-express-api ("Tokens can't change app-facing content without
Publish"), its open parts after #92, #102 and #120. Milestone: Release (Manifest v2), the Cutover Plan; not a roadmap
stage. Requirements context: R-01, R-04, R-05, R-38, R-56.

**Issue**: #83 in curiouslearning/cl-cms-express-api. The folder takes the next free number, 161: 083 is the merged
`specs/083-token-session-only`, which this change does not edit, and 088 is a live issue's number. The web part
(pending media drafts on the library screen, the upload screen for editors only) is in cl-cms-react-app,
`specs/161-…` there.

**Requirements touched**: **R-05** (built, except the rebuild-request path, which closes with #45), **R-04** (an
`upload` token no longer uploads), **R-18** (uploads need an editor role), **R-15** and **R-38** (the library media
tools write drafts and never remove served media; no MCP tool activates a schema version), **R-22**/**R-23** (only a
person signed in activates a schema version), **R-56** (schema activation by a token is no longer open). New
**R-58** (a token's change to library media is a draft a signed-in editor accepts or discards).

## Decisions by the product owner (George, 22 Dec 2026), verbatim

1. Uploads: add a role guard so only editors and admins (session or their tokens) can upload (`POST /api/content-items` and any sibling upload route without one). Files are still extracted at upload time; this is ACCEPTED, because apps load only what a manifest pins after a person presses Publish. Say so in PRD R-05 and DEVSPEC 6.3.1.
2. Library pictures and recordings: a token's change to library media (the `library_*` MCP tools and their REST routes: grapheme and word pictures/recordings, anything served at `/api/public/graphemes/…` or `/api/public/words/…`) becomes a DRAFT that a signed-in editor accepts or discards, the same rule as #120; nothing a token writes is served until then. A signed-in person's edit stays live as today. Reuse #120's model and wording where it fits (own table so the previous image cannot see drafts, one pending draft per item and field, a newer draft supersedes, accept re-validates and is atomic, session-only + editor roles, OpenAPI `cookieAuth` only with `x-roles`); deleting served media by a token is refused. The web library screens show a pending draft plainly (not by colour alone), with Accept and Discard for editors, and the mock seed lets a person SEE one.
3. Schema versions: a token may still SAVE a schema version; ACTIVATING one (and any route that changes which schema version is active or reloads it into service) needs a signed-in admin: session-only. MCP tools that activate are removed or answer a clear refusal; `docs/mcp-tools.md` follows.
4. Rebuild requests from token edits: NOT built here; the issue's part stays open and closes with #45.

**Decision 1 restated by the product owner (George, 22 Dec 2026, after review), verbatim; it replaces decision 1's
reading:** "Keep upload tokens working: editors and admins can upload, and so can a token with the upload scope, as
today. Contributors signed in to the web app can no longer upload. Game developers' existing upload tokens keep
working."

After this, PRD R-05 says "built" except the rebuild-request path, which it names with #45; DEVSPEC 6.3.1's list is brought up to date so every token-reachable write says draft, refused, or accepted-by-decision.

## How it works today, and what changes

Today (DEVSPEC 6.3.1) three token paths still change what the apps receive with no person in between:

- **Library media.** A letter picture, or a sound, word, syllable or sentence recording written with an `edit` token
  (REST `PUT …/image|audio` with `Bearer crmcp_…`, or `library_set_image`/`library_set_audio`) replaces the file that
  `/api/public/graphemes/…`, `/api/public/words/…`, `/api/public/syllables/…` and `/api/public/sentences/…` serve at
  once; a token's remove or delete takes it away at once.
- **Schema activation.** An admin's `edit` token activates a schema version through `apps_activate_schema_version`
  (and `apps_create` with a definition, or `apps_save_schema_version` for an app's first version, activates one too):
  `/api/public/contents/:id` then serves each document's live version for that schema at once.
- **Uploads.** `POST /api/content-items` has no role guard: any signed-in caller, a contributor's `upload` token
  included, uploads, and its files are extracted to the public content store at upload time.

After this change:

- A token's picture or recording is a **media draft**: stored in its own table (`library_media_drafts`) with a file no
  public route serves, until an editor signed in with a session **accepts** it (the asset's file becomes the draft's,
  checked again, in one write with the draft's review and the registry) or **discards** it. A person's edit with a
  session is live as today. A token never removes a served picture or recording, directly or by deleting its asset.
- No token activates a schema version: the activation route and the deprecated reload route are session-only, the
  MCP activation tool is removed, `apps_create` takes no definition, and a token's save of an app's first schema
  version (which is active at once) is refused. A token still saves later versions, inactive.
- Uploads need an editor role (`admin`, `user`), with a session or a token. Extraction at upload time stays, accepted
  by decision 1: the apps read only what a manifest pins after a person presses Publish.
- Rebuild requests a token's edit schedules (old model) are left for #45 (decision 4).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An AI's new recording waits for a person (Priority: P1)

An AI assistant sets a word's recording through MCP. The apps keep hearing the old recording; the CMS shows the new
one as a draft waiting for review.

**Why this priority**: it is the guardrail (#83): nothing a token writes reaches learners unreviewed.

**Independent Test**: with an `edit` token, set a word's audio (`library_set_audio`, or REST `PUT /api/words/:id/audio`
with the bearer); `/api/public/words/:id/audio` still answers the old bytes; the asset's detail lists a pending media
draft; a signed-in person can play the draft's file.

**Acceptance Scenarios**:

1. **Given** a word with a served recording, **When** a token sets its audio, **Then** a media draft with status
   `pending` is stored, the public URL answers the old bytes, and REST answers 202 with the draft.
2. **Given** a grapheme, **When** a token sets its picture or a sound's recording, **Then** the same: a pending draft,
   nothing served changes. Likewise a syllable's or sentence's recording.
3. **Given** a pending draft of an asset's field, **When** a token writes the same field again, **Then** the new draft
   is pending and the earlier one is `superseded` (its file removed).
4. **Given** a person signed in with a session, **When** they set the same audio, **Then** it is live at once, as
   today.

### User Story 2 - A person accepts or discards the draft (Priority: P1)

An editor opens the asset in the library, sees the pending picture or recording, looks at or plays it, and accepts it
(it is served) or discards it (nothing changes for the apps).

**Independent Test**: accept a pending draft with a session; the public URL now answers the draft's bytes, the draft
reads `accepted` with who and when. Discard another: it reads `discarded`, the public URL is unchanged.

**Acceptance Scenarios**:

1. **Given** a pending draft, **When** an editor with a session accepts it, **Then** the asset's file is the draft's
   (checked again: the asset and, for a sound, the sound still exist; the bytes still match the type), the registry's
   fingerprint follows, and the draft is `accepted` with `reviewedBy` and `reviewedAt`, all in one write.
2. **Given** a pending draft, **When** an editor with a session discards it, **Then** it is `discarded` with who and
   when; its file is removed; nothing served changes.
3. **Given** a bearer token, **When** it calls accept or discard, **Then** 403 `FORBIDDEN` (session only); no MCP tool
   accepts or discards. A contributor with a session is 403 too.
4. **Given** a draft that is not pending, **When** it is accepted or discarded, **Then** 409 `CONFLICT`.

### User Story 3 - A token cannot take a served picture or recording away (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an asset with a served picture or recording, **When** a token removes it (REST `DELETE …/image|audio`,
   `library_remove_image`, `library_remove_audio`), **Then** 403 `FORBIDDEN` and the file is still served. With no file,
   the remove changes nothing, as today.
2. **Given** a grapheme (with a picture, or a sound with a recording), word, sound, syllable or sentence that has a
   served file, **When** a token deletes it (REST, `library_delete_asset` or `library_remove_grapheme_sound`), **Then**
   403 `FORBIDDEN`. An asset with no file may still be deleted by a token; its pending drafts go with it.

### User Story 4 - Only a person makes a schema version active (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an admin's `edit` token, **When** it lists its MCP tools, **Then** `apps_activate_schema_version` is not
   among them, and `apps_create` takes no `definition`.
2. **Given** an admin's `edit` token, **When** it saves an app's first schema version (`baseRevision` null), **Then**
   403 `FORBIDDEN` (an app's first version is active at once, so a person signed in saves it) and nothing is stored. A
   later version is saved, inactive, as today.
3. **Given** a bearer token, **When** it calls `POST /api/apps/:id/schema/versions/:revision/activate` or
   `POST /api/apps/:id/schema/reload`, **Then** 403 `FORBIDDEN` "This action requires a signed-in session", before the
   role check.

### User Story 5 - Only editors upload (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a contributor (session) or an `upload` token, **When** it uploads a ZIP, **Then** 403 `FORBIDDEN` before
   the body is read; nothing is stored or extracted.
2. **Given** an editor or admin, with a session or an `edit` token, **When** it uploads, **Then** as today.

### Edge Cases

- A draft whose asset (or sound) a person deleted meanwhile: the delete removed its drafts; an accept racing it is 409
  and changes nothing.
- Accepting an older draft after a person set a newer file: last write wins, as in #120.
- UI text recordings are not covered: UI text never reaches the apps (R-49), so a token's UI text audio stays as today.
- The bulk import (`library_upsert_assets`) never writes media, so it is unchanged.
- A draft's file lives under its asset's own key prefix (`…/drafts/<id>.<ext>`), so `db:reset` clears it.
- Previous image on the new schema: it never reads `library_media_drafts`, and its public routes serve the file each
  asset row names, so it serves exactly what it served before. The down is guarded: it refuses once any media draft
  was written; forced, only the drafts and their review history are lost (an accepted draft's file is the asset's).
  Content copy leaves the table behind (drafts wait on the environment they were written on).
- An `upload` token keeps the reads and the slug reservation tools; it uploads nothing any more.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A picture or recording written with a credential that is not a session (MCP, or REST bearer) MUST be
  stored as a pending media draft, never as the asset's file: grapheme picture, sound, word, syllable and sentence
  recording. REST answers 202 with the draft; MCP answers the asset with its pending drafts.
- **FR-002**: A draft is checked as any media write is (type, size, first bytes, the asset and sound exist) before it
  is stored; a refused draft stores nothing.
- **FR-003**: One pending draft per (asset, field, sound): a newer token write marks the earlier one `superseded`,
  atomically with the insert, and removes its file.
- **FR-004**: `POST /api/library/media-drafts/:draftId/accept` (editor, session) MUST make the draft's file the asset's
  and mark the draft `accepted`, with the registry entry, in one write; 404 for an unknown draft or when its asset (or
  sound) is gone; 409 when it is not pending or its file is gone. It does not check the type again: propose applies a
  person's upload rules (type, size, first bytes, FR-002) to the very file accept points at, which nothing rewrites
  (corrected after review to the code).
- **FR-005**: `POST /api/library/media-drafts/:draftId/discard` (editor, session) MUST mark a pending draft
  `discarded` and remove its file; 409 otherwise.
- **FR-006**: The library asset detail (REST and `library_get_asset`) lists the asset's pending media drafts
  (`mediaDrafts`); `GET /api/library/media-drafts/:draftId/file` answers a pending draft's bytes to any signed-in
  caller (`private, no-cache`), 404 otherwise.
- **FR-006a** (after the browser check): every library list item carries `pendingMediaDrafts`, and the list filters
  on `mediaDrafts=pending|none`, so an editor finds the items with a draft waiting without opening each one.
- **FR-007**: A bearer token MUST NOT remove a served picture or recording, nor delete an asset or sound that has one:
  403 `FORBIDDEN`. Deleting an asset or sound deletes its drafts.
- **FR-008**: No token activates a schema version: activate and reload are session-only routes; no MCP tool
  activates; a token's save with `baseRevision: null` is 403.
- **FR-009**: `POST /api/content-items` MUST refuse a contributor's session (403, before the body is read); editors
  and admins (session or token) and any token, an `upload` token whoever owns it, upload as before (decision 1 restated).
- **FR-010**: OpenAPI, the contract test, `docs/mcp-tools.md` and the living documents describe the above.

### Key Entities

- **Media draft** (new `library_media_drafts`, migration `0043_library-media-drafts`): id, asset id and type, field
  (`image`|`audio`), sound id (a grapheme's recording), language, the draft file's key, type, fingerprint and size,
  `status` (`pending`, `superseded`, `discarded`, `accepted`), who wrote it and when, who reviewed it and when, `seq`.
  A unique partial index allows one pending draft per `slot` (asset, field, sound).

## Success Criteria *(mandatory)*

- **SC-001**: No write made with a bearer credential changes what the four public media routes answer (scenarios for
  set, remove and delete, REST and MCP).
- **SC-002**: An editor turns a pending draft into the served file with one action, and discards one with one.
- **SC-003**: No token activates a schema version (REST 403, no MCP tool, a first-version save 403).
- **SC-004**: No contributor or `upload` token uploads (403).

## Assumptions

- "Token" means any bearer credential, as in #120; the rule keys on the credential, not the role.
- The audit log (#118) is not widened here; accept and discard are where it would plug in.
- Rebuild requests stay (decision 4, #45).

## Clarifications

### Session 2026-12-22 (answered by the agent)

- Q: Syllable and sentence recordings are served at `/api/public/syllables|sentences/…`, which decision 2 does not
  name. Covered? → A: yes. They are library recordings set through the same `library_set_audio` tool and REST routes,
  and the decision's rule is "nothing a token writes is served until then"; R-05 can only say "built" with them in.
  UI text recordings are not covered: UI text never reaches the apps.
- Q: Does an accept copy the file to the asset's usual key? → A: no. The draft's file is stored under the asset's own
  prefix (`graphemes/<id>/drafts/<draftId>.<ext>`) and accept points the asset at it, in one write with the draft's
  review and the registry: no served file is overwritten before the write commits, and a failed accept changes nothing.
- Q: A remove when there is no file? → A: unchanged (nothing happens). Only removing a served file is refused.
- Q: A token deleting an asset without any file? → A: allowed: nothing served goes. Its pending drafts go with it.
- Q: What do REST token writes answer? → A: 202 Accepted with the media draft, so a script sees nothing went live.
- Q: `apps_activate_schema_version`: remove or refuse? → A: remove. Every MCP caller is a token, so the tool could
  only refuse; one tool fewer (69 → 68). `apps_create`'s `definition` goes for the same reason (a first version is
  active at once).
- Q: Which REST routes change the active schema version? → A: activate, and the deprecated reload (it activates a
  first version). The deprecated `POST /api/apps` and `PATCH /api/apps/:id` with `schema` stay admin-only routes that
  no token reaches (a token acts as at most `user` on REST, DEVSPEC 6.4), on their deprecation path to removal.
- Q: Decision 1 takes uploading from contributors and `upload` tokens, which R-04, R-18 and the PRD's role table give
  them. → A: built as decided ("only editors and admins"); the requirements are rewritten to match and the conflict is
  reported to the product owner with the change. One task commit, revertable alone.
  Superseded after review: the product owner restated decision 1 (above); only a contributor's session is refused,
  every token uploads as before, and a contributor's upload rules (engine settings, a book's title) apply again to an
  `upload` token (T012).
- Q: New error code? → A: no; 403 `FORBIDDEN`, 409 `CONFLICT` and 415 as today.

### Analyze (answered by the agent)

- Q: Migration number? → A: `0042_library-media-drafts`, the next free after develop's 0041. #118 and #55 may take
  0042 too; whichever merges later is renumbered (named in `drizzle/`, `docs/migrations.md`, `rollback.db.feature`,
  `scripts.db.feature`, DEVSPEC 33, TESTSPEC 34). At the merge of `develop` (#118 took `0042_audit-log-changes`) it became `0043_library-media-drafts`, SQL unchanged; #55 added no migration.
- Q: Where do drafts live, with phonics owning graphemes and words? → A: in the library feature, which owns the
  library media tools and the registry; phonics and the text assets reach it through a port wired in `src/app.ts`, and
  accept applies each kind's file through a target port in one unit of work, as the bulk import does.
