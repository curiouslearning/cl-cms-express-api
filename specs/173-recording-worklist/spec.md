# Feature Specification: Recording and upload worklist, slice 1 (API)

**Feature Branch**: `41-recording-worklist` (from `origin/develop` at `63d09789`)

**Created**: 2026-12-29

**Status**: Draft. Written and clarified by the agent from the issue, the living documents and the code. The product
decisions are the product owner's (29 Dec 2026); the clarify and analyze answers are the agent's. Both are listed below.

**Input**: GitHub issue #41 in curiouslearning/cl-cms-express-api, "F5 · Recording and upload worklist" (CMS Product
Features, Staged plan, Stage 1).

**Issue**: #41. The folder has the next free number, 173. The web part is in cl-cms-react-app, on the branch with the same name (`specs/041-recording-worklist`
there).

**Requirements touched**: new **R-63** (the worklist). Read, not changed: **R-11** and **R-60** (uploads and audio
versions), **R-13** (missing audio), **R-27** and **R-28** (the requirement checks), **R-58** (a token's recording is a
draft), **R-59** (reviewers), **R-38** (MCP tools).

## Decisions (the product owner, 29 Dec 2026)

- **D1**: The first slice is the list and the upload. A worklist per language of what still needs a recording, built
  from library items with missing audio and from the game asset requirement checks that already exist, and an upload
  straight onto the item from the worklist through the existing upload path (audio versions and upload notes of #39, and
  the rule that a token's recording is a draft).
- **D2**: Slice 2, not built here: "to be created" placeholder items for assets a new game needs, and recording in the
  browser.
- **D3**: MCP gets a read tool for the worklist.
- **D4**: Nothing new is stored when the worklist can be computed.
- **D5**: Signed-in staff see it (admin, user, contributor read; an upload follows the existing upload roles). The
  reviewer roles get nothing.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what still needs a recording in a language (Priority: P1)

A recorder opens a language's worklist and sees every letter, syllable, word and sentence without a complete recording,
with the ones a game of the language needs first.

**Why this priority**: it is the issue's goal; without the list there is nothing to upload onto.

**Independent Test**: in a language with recorded and unrecorded items, read the worklist: it lists the unrecorded ones
only, and names the exact sounds of a letter that are not recorded.

**Acceptance Scenarios**:

1. **Given** a language with recorded and unrecorded items, **When** a contributor reads its worklist, **Then** it lists
   the letters, syllables, words and sentences that are not fully recorded and no other item, with a count per type.
2. **Given** a letter with one recorded and one unrecorded sound, **When** the worklist is read, **Then** the letter
   names only the unrecorded sound.
3. **Given** a game switched on in the language whose requirements ask for recorded letters, **When** the worklist is
   read, **Then** each unrecorded letter its check names says that game needs it, and those items come before the rest.
4. **Given** a requirement for recorded sounds (phonemes), **When** the worklist is read, **Then** the letters whose
   unrecorded sounds use a named phoneme say that game needs them.
5. **Given** an unrecorded item with a recording waiting for a person's review, **When** the worklist is read, **Then**
   the item is still listed and says that one waits (a letter: for which sound).
6. **Given** a long list, **When** it is narrowed by type or to what a game needs, or read a page at a time, **Then** the
   total and the page follow the filter, and the counts per type stay those of the whole list.
7. **Given** an unknown language, a signed-out caller or a reviewer, **When** the worklist is read, **Then** it is
   refused (404, 401, 403).

---

### User Story 2 - Upload a recording onto the item and see it leave the list (Priority: P1)

An editor uploads a file for an item of the list; the item gets the recording and leaves the worklist.

**Why this priority**: it is the other half of the goal: new files land in the language's library.

**Independent Test**: upload a file onto a listed word through its audio route; read the worklist again.

**Acceptance Scenarios**:

1. **Given** a listed word, **When** an editor signed in uploads its recording, **Then** the word is no longer listed
   and its recording is version 1 (R-60).
2. **Given** a listed word, **When** a token uploads its recording, **Then** the word stays listed with its draft
   waiting (R-58).

---

### User Story 3 - See what recording alone will not fix for a game (Priority: P2)

The list says, per game switched on in the language, how many listed items it needs recorded, and how many more items
its requirements ask for than the library has.

**Why this priority**: without it an empty worklist would look like a finished game when items are missing.

**Independent Test**: a game that asks for more words than the library has shows the difference.

**Acceptance Scenarios**:

1. **Given** a game that asks for 10 words in a language with 3, **When** the worklist is read, **Then** that game says
   7 items are not in the library, and no placeholder item is listed.
2. **Given** a game whose check cannot run, **When** the worklist is read, **Then** that game says so with the reason,
   and the rest of the worklist is answered.

---

### User Story 4 - Read the worklist through MCP (Priority: P2)

An AI client asks what still needs a recording in a language and gets what the CMS shows.

**Why this priority**: named by the issue; the same read through another door.

**Independent Test**: call the tool and compare it with the REST answer.

**Acceptance Scenarios**:

1. **Given** any staff member's token, **When** the tool is called, **Then** it answers what the REST read answers for
   the same language and filters, and changes nothing.

### Edge Cases

- A letter without any sound: listed with no sound to upload onto; a sound has to be added first.
- A phoneme no letter uses: there is nothing to record it onto, so no item is listed for it; the requirements check still
  names it.
- UI text: its recording is optional (R-13), so it is never listed.
- A language without a game switched on: only the library's gaps are listed, and no game.
- An empty library, or everything recorded: an empty list, not an error.
- A game switched on that cannot be published yet (no icon, a pack not ready) still counts: its recordings are needed.
- A rule that only warns about a missing recording passes the item without one, so it does not need it.
- An item that fails a check for another reason than its recording (too long, too many stones) is not listed for it. One
  that fails for both: too long is not needed (a recording cannot fix it); too many stones, or none, still is (M2).
- A filter naming a game that is not switched on in the language: 400.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Staff MUST be able to read, per language, every live letter, syllable, word and sentence of its library that
  is not fully recorded (the library's own "missing audio" state), and no other item.
- **FR-002**: Each item MUST carry its id, key, type, text, gloss, pronunciation, the games that need it recorded, and
  whether a recording waits for review (for a letter per sound; a picture does not count, M3); a letter MUST also name each of its unrecorded sounds.
- **FR-003**: A game needs an item recorded when the requirement check of a game switched on in the language names it as
  failing its recording rule and that rule is short of items (the review's M1: a rule already met needs no more
  recordings); a failing phoneme counts for the letters whose unrecorded sounds use it.
- **FR-004**: Items a game needs MUST come first; then letters, syllables, words, sentences; then by text.
- **FR-005**: The list MUST be readable a page at a time and be narrowed by type and to what any game, or one game, needs.
- **FR-006**: The answer MUST give, for the whole list whatever the filter, the number of items per type.
- **FR-007**: For each game switched on in the language it MUST give the check's status (or why it could not run), how many more
  items its rules ask for that pass, how
  many listed items it needs, and how many more items its rules ask for than the library has.
- **FR-008**: The read MUST be open to admin, user and contributor, by session or token, and closed to reviewers.
- **FR-009**: Uploading MUST use the existing upload operations unchanged, with their roles, notes, versions and draft
  rule.
- **FR-010**: An MCP read tool MUST answer the same as the REST read.
- **FR-011**: Nothing MUST be stored for the worklist: every read computes it from the library and the checks.

### Out of scope: slice 2 of issue #41

- "To be created" placeholder items for the assets a new game needs. This slice gives only their number per game (FR-007).
- Recording in the browser.

### Key Entities

- **Worklist item**: a library item that still needs a recording, with who needs it. Computed.
- **Worklist game**: a game switched on in the language, with what it still needs. Computed.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every language, the worklist's items are exactly the library's items missing audio, UI text and
  phonemes left out.
- **SC-002**: A recording uploaded by an editor takes its item off the list at the next read, with no other step.
- **SC-003**: The parent app and the games see no change.

## Assumptions

- The requirement checks of R-27 and R-28 stay the only definition of what a game needs.
- A language's worklist is read in one go like its library lists; the largest library today fits that.

## Clarifications

### Session 2026-12-29 (the agent's answers)

- **Which games count?** Those switched on in the language's manifest, publishable or not. Recording comes before a game
  can be published, so waiting for "visible" would hide the work. Home lists the same games' problems.
- **Are phonemes items of the list?** No. A phoneme has no recording of its own (its letters' sounds carry it), so there is
  nothing to upload onto. A rule about phonemes marks the letters instead.
- **Is a letter one item or one per sound?** One item with its unrecorded sounds: the library counts letters, and an upload
  names the sound.
- **Does a waiting draft take an item off the list?** No. The apps are not served it until a person accepts it (R-58).
- **Does the count of missing items break "placeholders are slice 2"?** No. It is a number the check already answers;
  no item is created or listed.
- **Folder number**: `173`, the next free number, as the constitution gives issues #38 to #42: `041` is the merged
  `specs/041-activity-library`. The commits up to T009 cite the folder by its first name, `041-recording-worklist`.

### Analyze, 2026-12-29 (the agent's answers)

- Every requirement has a task: FR-001, 002 (T001, T002), FR-003 to 007 (T002), FR-005, 008, 009 (T003), FR-010 (T004),
  FR-011 (no schema task).
- The folder number departed from the constitution's rule for issue #41; corrected in T010 (see "Folder number").
