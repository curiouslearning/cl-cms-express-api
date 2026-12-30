# Feature Specification: Recording and upload worklist, slice 2 (API)

**Feature Branch**: `41-worklist-slice2` (from `origin/develop` at `8cf81ccc`)

**Created**: 2026-12-30

**Status**: Draft. Written and clarified by the agent from the issue, the roadmap, the living documents and the code. The
scope is the product owner's (30 Dec 2026). **Placeholders are not built: they wait for the decisions below.**

**Input**: GitHub issue #41 in curiouslearning/cl-cms-express-api, "F5 · Recording and upload worklist" (CMS Product
Features, Staged plan, Stage 1), what slice 1 left: recording in the browser, and "to be created" placeholders.

**Issue**: #41. The folder is `175` in both repositories: `041` and `173` are used, and 175 is a pull request's number, so
no issue will need it. The web part is `specs/175-worklist-recording` in cl-cms-react-app.

**Requirements touched**: **R-63**. Read, not changed: **R-11** and **R-60** (uploads and versions), **R-27** and **R-28**
(requirement checks, language assets).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A recording made in the browser is accepted like a file (Priority: P1)

An editor records in the CMS; the API takes the recording through the audio route it takes files through.

**Independent Test**: upload `audio/webm;codecs=opus`, what browsers record, onto an item.

**Acceptance Scenarios**:

1. **Given** a recording as a browser makes it (WebM or Ogg, with a `codecs` parameter), **When** it is uploaded, **Then** it
   is stored as `audio/webm` or `audio/ogg` and served like any recording. *Already true and already tested*
   (`phonics.api.feature`, the outline with `audio/webm;codecs=opus`; `media-types.service.feature`).

### Edge Cases

- MP4, all that Safari before 18.4 records, stays refused (415); the web page does not offer recording there.

## Requirements *(mandatory)*

- **FR-001**: The API MUST accept what the web page records, under the rules of every other upload. No code change.
- **FR-002**: No placeholder MUST exist, be listed or be published until the decisions below are made. Today the worklist only
  gives, per game, how many items its rules ask for that the library does not have (`notInLibrary`).

## Success Criteria *(mandatory)*

- **SC-001**: No route, schema, contract or stored data changes.

## Decisions for George

The issue says: "'To be created' placeholder items for assets a new game needs". The roadmap (F5) says: "New game needs
are tagged as 'to be created' there" (in the language's repository). Neither says what a placeholder holds, who makes it,
or what may be published, so none is built.

What makes it a real choice: **a library item can be published without anyone choosing it.** A language's asset set, which
goes into its published file, takes every item that matches a visible game's requirement rule (DEVSPEC section 22). And a
letter, word or sentence needs its text to exist, while a requirement rule knows only "7 more words", not which.

1. **What is a placeholder?**
   - **A. A line on the worklist, worked out and not stored** (recommended). For each game: "Words: up to 7 to be created",
     with the rule's words (type, filter, longest text) and an "Add" that opens the library's add dialog. It goes away when
     the item exists. Nothing is stored, so nothing can be published by mistake, and it follows the game's rules by
     itself. It cannot say which words, or who will write them.
   - **B. A stored request, beside the library.** A table of its own: language, type, an optional text and note, the game.
     Staff can write "we need the word for *sun*"; "Create" turns it into a real item. It is not a library item, so no
     public route or publish reads it. It costs a table, routes, roles, audit entries, MCP tools and a screen, and
     requests go stale when a game's rules change.
   - **C. A real library item marked "to be created".** Closest to the issue's words. Every place that reads the library
     (requirement checks, asset sets, public files, snapshots, bulk import, the content copy, MCP) must learn to leave it out;
     one that is missed publishes it. An item without a text also breaks today's rule that a text is required and unique.
   - **Recommendation**: A now; B later if recorders ask for named requests. Not C.
2. **Who may create one?** With A nobody has to. With B: recommended editors only (admin and user), signed in; an AI
   client's request as a draft a person accepts, as for its recordings (R-58).
3. **What reaches a published file or an app?** Recommended for every option: nothing, ever, and a placeholder never counts
   as an item in a requirement check, so a game stays short until the real item exists. To confirm: a game with items to
   be created can still be published (today the checks only inform, R-28).
4. **Recordings and iPhones** (the web spec's D-A): what a browser records (WebM or Ogg) may not play on older iPhones and
   iPads. Built as the browser records it; the alternatives are there.

## Clarifications

### Session 2026-12-30 (the agent's answers)

- Q: Does the API accept a format browsers can record? → A: Yes, WebM and Ogg, so there is no API change for recording.
- Q: Is a new scenario needed for it? → A: No. The type rule is shared by every audio route and is tested where it lives.
- Q: Could option A be built now as an obvious reading? → A: No. It drops the issue's word "items", so it is a choice.

### Analyze, 2026-12-30 (the agent's answers)

- FR-001 and FR-002 ask for no code; the documents' tasks (T001, T002) say what is built and what waits. No critical finding.
