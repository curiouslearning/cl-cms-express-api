# Feature Specification: Play a game with the language's library as it is now

**Feature Branch**: `57-library-preview`
**Created**: 2026-12-31
**Status**: Draft
**Git Issue**: #57 (roadmap F11, stage 2). This branch builds one half of it; the issue stays open.
**Requirements touched**: R-20 (extended). R-25, R-58 and R-62 are read, not changed.
**Input**: "A game can be played with changed library assets before they are published." The other half (a game played
with draft gameplay data, and Play from the editor) waits for the structure editor (#54) and the one-step build (#56).

## What the specs already say

- A game takes library assets from one place: the gameplay document it is started with (`content`, R-25, R-62). A
  document holds references; saving or re-resolving it stores a **snapshot** of each referenced item (text, recording
  address, a letter's picture), and the public address serves that snapshot. A change in the library reaches it only when
  an editor saves or re-resolves the document (DEVSPEC 19.3, 6.3.1). Publish writes the packs each language manifest
  pins and a list of asset keys; it copies nothing from the library into a pack (DEVSPEC 22 to 24).
- So "the library as it is now, before it is published" is: the game's live document with its references resolved
  again, now, and not stored.
- An uploaded pack is previewed by layering its ZIPs in memory behind a 30-minute capability URL, in a sandbox without
  the session (R-20, DEVSPEC 17). Creating one needs a session, any staff role (Git Issue #83).

## User Scenarios & Testing

### User Story 1 - Hear and see a library change in the game (Priority: P1) 🎯 MVP

A person changes a letter or uploads a recording, opens the language's Apps tab and plays the game with it. The apps
get nothing.

**Independent Test**: over HTTP, change a letter a gameplay document points at, create the preview, read the document
the game reads, and compare it with the public address, which must not have changed.

**Acceptance Scenarios**:

1. **Given** a live document that points at a letter whose text changed since, **When** a signed-in person creates a
   preview of the game in that language, **Then** the game's document in the preview has the new text and the public
   address still answers the old one.
2. **Given** an open preview, **When** the library changes again and the game is started again, **Then** it gets the
   newer change: the document is worked out at each read.
3. **Given** a preview was created and played, **Then** there is no new content version, revision or file in the
   content store, and the purger was not called.

### User Story 2 - The preview says what it is (Priority: P1)

**Acceptance Scenarios**:

1. **Given** the preview dialog of the Apps tab, **When** it is open, **Then** it says it is a draft with the library as
   it is now, that the apps get nothing from it, and that a real phone is a manual check.
2. **Given** several gameplay documents, **When** the dialog opens, **Then** it names the one that plays and offers the
   others.
3. **Given** a game that cannot be played this way, **Then** the dialog says why.

### Edge Cases

- The game's engine has no app in the CMS, or the app has no live document in the language: nothing of the library would
  show, so the preview is refused with that reason (409) instead of playing something that looks like a draft.
- A pinned pack is gone, or a part has no pack: 409 naming the part.
- A reference of the document cannot be resolved: 422 `CONTENT_INVALID`, when the preview is created.
- The game stores progress in `localStorage`, which the sandbox refuses: see D7.

## Requirements

- **FR-001**: `POST /api/languages/:code/apps/:appKey/previews` `{contentId?}` MUST create a preview of the app in the
  language. Session only, any staff role, as `POST /api/content-items/:id/previews`; a bearer token is 403.
- **FR-002**: The packs MUST be the ones of the language's app list (the versions the language manifest pins, what
  Publish ships); an app outside the manifest plays its newest versions, as the list shows them.
- **FR-003**: The game MUST be started with `content` naming a document inside the preview, answered at each read from
  the document's live version for the active schema version, with its references resolved against the library then.
- **FR-004**: Without `contentId` the first of the game's documents in the language by name MUST play; the answer lists
  them all.
- **FR-005**: The preview MUST live as long as any preview (30 minutes) and be served by the same routes and sandbox.
- **FR-006**: Creating and playing a preview MUST write nothing but its row in `previews` (and the audit entry of the
  request).
- **FR-007**: The Apps tab MUST offer it to every staff role, and the dialog MUST say it is a draft.

## Clarifications

### Session 2026-12-31 (answered by the author, from the specs and the owner's scope)

- D1. **Whose packs?** The language's app list, not the old channel model `createPreview` uses: it is what Publish ships.
- D2. **How long, and who?** The existing 30 minutes is the only lifetime previews have, so also the shortest; kept.
  Anyone holding the link can open it until then, as today. Creating stays session-only, any staff role.
- D3. **Do pending AI drafts play?** No. A media draft (R-58) or a gameplay draft (R-56) is not in the library or the
  document until a person accepts it. "The library as it is now" is what the library pages show as the asset itself.
- D4. **Which document?** Production has no rule that names a document for a game (the engine's URL template has no such
  part), so the person picks; the first by name is a start.
- D5. **Starting at one level**: out of this part.
- D6. **A migration?** None. `previews.channel` is text and holds `draft` for these, with the document's id as
  `item_id`. The previous image serves such a link as a plain pack preview without the document.
- D7. **`localStorage` in the sandbox.** Reading it throws there, and Feed The Monster, the game that reads CMS
  documents, stops at its first line (seen in a real browser). A draft preview's page gets an in-memory stand-in, only
  where the browser refuses the real one. The sandbox is not loosened. Previews of uploaded packs are unchanged.
- D8. **Addresses inside the preview** are origin-relative, so the sandbox's `'self'` always covers them.

## Success Criteria

- **SC-001**: A changed letter shows in the preview's document and not at the public address (automated).
- **SC-002**: A build of Feed The Monster starts in the preview with the library as it is now (checked once by hand in a
  headless browser; not automated).

## Out of scope

Draft gameplay data, Play from the editor, a start level (#54, #56), an MCP tool, playing on a phone.

## Seen in a real browser (T005, 31 December 2026)

Checked once, by hand, in a headless browser on 31 December 2026, against this branch's API on 127.0.0.1 with in-memory
data, with Feed The Monster's standalone build (1.8.0) uploaded as the engine pack and pinned. The project's rule for any
later check is Playwright's own Chromium only, never an installed browser.

- After its gameplay data was saved, a letter was renamed and given a recording. The draft preview showed the new text on
  the prompt and the stones of level 1 and loaded the new recording; the public address still answered the old document,
  byte for byte.
- Without the storage stand-in the same build stops in the sandbox ("Failed to read the 'localStorage' property"). With
  it, the game starts, lists its level and plays it.
- "Failed to load the Rive file" shows in this browser with and without the preview: the served files are the pack's own.

Not checked: a real phone, Safari, the web app's own frame, and any other game.
