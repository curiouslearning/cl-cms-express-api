# Feature Specification: Review assignments and checklists

**Feature Branch**: `62-review-assignments` (from `origin/develop` at `8cf81ccc`)

**Created**: 2026-12-30

**Status**: Slice 1 decided and being built. On 30 Dec 2026 George accepted the recommended option of every question
slice 1 relies on (see "Decided on 30 Dec 2026"). Q4, Q6, Q7 and Q8 stay open and belong to later slices.

**Input**: GitHub issue #62 in curiouslearning/cl-cms-express-api, "F17 · Review assignments and checklists" (CMS Product
Features, Staged plan, Stage 3; it also covers Stage 3's "F20 Review status extended to games and activities").

**Issue**: #62. The folder has the issue's number. The web tasks are in this folder's `tasks.md` until the web work
starts; then they move to `specs/062-review-assignments` in cl-cms-react-app.

**Requirements touched**: new **R-65** (review assignments; in the PRD since T010. R-64 is #65's).
Read, not changed by slice 1: **R-61** (review states), **R-60** (recording versions), **R-59** (reviewers, switched
off), **R-63** (recording worklist), **R-05** and **R-58** (what a token may do), **R-54** (audit log), **R-38** (MCP).

## Decisions already in force

- The AI check (#42) is left for later, and no external AI service may be added.
- #40: four states (Not reviewed, AI checked, Native reviewed, Problem found), on an asset and on each recording version.
  Only content a learner sees or hears marks a review out of date. Problem found needs a comment. A token sets AI
  checked only. States are information: they change neither the requirement checks nor Publish.
- #61: the reviewer roles stay switched off (`REVIEWERS_ENABLED`) until George says so after cutover.
- #41: the worklist stores nothing and is worked out at each read; reviewers do not see it.

## Decisions for George

### Decided on 30 Dec 2026

George accepted the recommended option of each question slice 1 relies on:

| Question | Decided |
|---|---|
| Q1 | B: three fixed checklists (text and audio, audio only, text only) |
| Q2 | A: no AI first pass until #42 |
| Q3 | A: an overdue assignment is marked and listed first; no emails |
| Q5 | A: only admins and editors can be assigned, and their Yes counts as Native reviewed |
| Q9 | The list opens on "Assigned to me"; no messages |
| Q10 | Skip, with a comment, is a third answer |
| Q11 | A: a range only, no hand-picked assets |
| Q12 | B: the list of people to assign goes to signed-in editors only; a token names the reviewer by email |

Q4, Q6, Q7 and Q8 are not part of slice 1 and stay open. The options below are kept as they were written.

The first four are the issue's "To decide" list. The others were found while writing this. "Slice 1" says whether the
first slice relies on the answer.

### Q1. Checklist templates (slice 1 relies on it)

| Option | What it is | Cost |
|---|---|---|
| A | No choice: every item asks about its text and its recordings | Smallest. Asking only about new recordings is not possible |
| **B (recommended)** | Three fixed checklists, as on the board: text and audio, audio only, text only | One stored field and one select more than A |
| C | Staff write their own templates and questions | A template table, an editor screen and its rules, and a rule for which state each question sets. About 6 more tasks and a screen |

B: each question already has a place to go. The text answer sets the asset's state, a recording's answer sets that
recording's state. A free question (C) has no state to set.

### Q2. An AI first pass before the reviewer (slice 1 relies on it: it has none)

| Option | What it is | Cost |
|---|---|---|
| **A (recommended)** | Not offered. The board's checkbox and "AI first pass" column are left out until #42 | None. An AI client can already set AI checked through MCP (#40), before or after assigning |
| B | The list shows how many of an assignment's items are AI checked | About 2 tasks; no AI is started by the CMS |
| C | An assignment waits until its items are AI checked | A waiting state, and someone has to run the check: an assignment can hang. Needs #42 |

### Q3. What happens when an assignment is overdue (slice 1 relies on it)

| Option | What it is | Cost |
|---|---|---|
| **A (recommended)** | It is marked Overdue and listed first. The reviewer can still finish; an editor can move the date or reassign | None beyond the list |
| B | Also a reminder by email | The CMS sends no email today: a mail service, its secret, and a scheduled job |
| C | It closes or goes to someone else by itself | A scheduled job and a rule for who gets it. Half-finished work can be lost from view |

### Q4. "Send to re-record" (not in slice 1)

| Option | What it is | Cost |
|---|---|---|
| **A (recommended)** | No button. The worklist also lists an item whose served recording is Problem found, with the comment. A new recording starts at Not reviewed, so the item leaves by itself | About 3 API tasks and 1 web task; no table. Widens R-63 from "not recorded" to "not recorded, or recorded with a problem" |
| B | A button on each flagged item adds it to the worklist | A stored request, who sent it and when it is settled: a migration, and #41's "nothing stored" ends |
| C | Nothing; an editor finds problems with the library's review filter | None. That filter shows the asset's own state, not its recordings', so audio problems stay hidden |

With A, every recording marked Problem found is listed, also one marked outside an assignment. That is slice 3.

### Q5. Who can be assigned, and does their "Yes" mean Native reviewed? (slice 1 relies on it)

The roadmap (A17) says "any user can be assigned". #40 lets only editors set states, and does not record whether the
person is a native speaker.

| Option | What it is | Cost |
|---|---|---|
| **A (recommended for slice 1)** | Admins and editors can be assigned. Yes sets Native reviewed, as #40 already lets them do by hand | None. Whoever assigns answers for choosing a native speaker |
| B | Contributors too | The assignment gives a contributor the right to set states on its items: a new exception to R-61 and R-02, about 2 tasks |
| C | The assignment says whether the reviewer is a native speaker | If not, Yes needs a fifth state ("checked by a person"), and #40 decided on four |

Outside reviewers follow in slice 4, once they are switched on.

### Q6. What a game review's checklist is made of (slice 2, blocks it)

The board shows "FTM ha v6 · 20 levels" and "12 pages". The CMS does not know a game's levels or pages: packs are ZIPs
built elsewhere, and only some games have gameplay data here.

| Option | What it is | Cost |
|---|---|---|
| A | One item: the whole game, one verdict | Smallest. "Item by item" is not met |
| **B (recommended)** | The editor says what to check when assigning: a word and a range, such as "Level 1 to 20" | About 2 more tasks than A; works for every game |
| C | Levels are read from the gameplay data | Needs a rule per game schema for what a level is; games without gameplay data still need B |

### Q7. Review states of a game, and what an "activity" is (slice 2, blocks it)

- **Which thing has the state?** Recommended: one language pack version of a game (for example FTM Hausa v6), with the
  engine and book versions it was played with written on the review. A new version starts at Not reviewed, as a
  recording does. The alternative, one state per game and language, would leave an old review on a new version.
- **Which states?** Recommended: Not reviewed, Reviewed, Problem found. "Native reviewed" and "AI checked" do not
  describe playing a game. Cost: a second, shorter state list.
- **What is an activity?** Recommended: a game or book in the activity library, so nothing beyond the game version. If
  a gameplay document is meant (it has versions too), that is a third thing with a state, about 4 more tasks.

### Q8. UI text (not in slice 1)

The board assigns "Hausa UI text", but UI text has its own approval (R-48) and #40 gave it no review state. Recommended:
leave it out. The alternative, letting a checklist approve UI text, changes who approves it and how.

### Q9. How the reviewer finds out (slice 1 relies on it)

The CMS sends no messages. Recommended: the list opens on "Assigned to me" for someone with open work, and whoever
assigns tells them. A count on Home is a small later addition (1 API and 1 web task); email costs what Q3 B does.

### Q10. "I can't check this" (slice 1 relies on it)

Neither the issue nor the board says what a reviewer does with a deleted item, a recording that was removed, or a word
they do not know. Recommended: a third answer, Skip, with a comment. It finishes the item and sets no state. Without
it such an assignment can never reach 100%.

### Q11. A range, or also hand-picked assets (slice 1 relies on it)

The issue says "a set of assets". The board only shows ranges ("Words · 201–400", "Letters (all)").

| Option | What it is | Cost |
|---|---|---|
| **A (recommended for slice 1)** | One kind, an optional review state, and a range | None beyond the form. Ten scattered words cannot be one assignment |
| B | Also single assets, picked in the library | The request takes ids too; checkboxes and "Assign" in the library table: about 1 API and 1 web task more |

Option B can follow later without changing what is stored.

### Q12. Who sees the list of people to assign (slice 1 relies on it)

Today only a signed-in admin can list users. Editors already see the email of whoever made a review or a recording, but
not everyone's. To assign, an editor has to pick a person.

| Option | What it is | Cost |
|---|---|---|
| A | Every editor and every `edit` token gets the emails of all admins and editors | None. An AI client can read the staff list |
| **B (recommended)** | Signed-in editors get the list. An AI client does not: the person tells it the reviewer's email | None: the MCP tool takes an email |
| C | Only admins assign | None, but editors depend on an admin for each assignment |

Whatever the answer, editors and their `edit` tokens see the reviewer's email on each assignment they read, as they see
who made a review today.

### Which tasks change if George picks differently

| Question | Another answer | Tasks of slice 1 that change |
|---|---|---|
| Q1 | A | T002, T003, T008, T013: the field and the select go. Nothing else |
| Q1 | C | T002, T003, T005, T013, T014, and new tasks for templates: decide before starting |
| Q2 | B | T004, T012 show a count |
| Q2 | C | Not possible before #42; T003 and T005 get a waiting state |
| Q3 | B or C | None; new tasks for the job |
| Q4 | any | None: slice 3 only |
| Q5 | B | T003, T005 to T007 let a contributor be assigned and answer; PRD R-61 changes (T010) |
| Q5 | C | T002, T005 and #40's states: decide before starting |
| Q6, Q7 | any | None: slice 2 only |
| Q8 | UI text included | T002, T003, T005: decide before starting |
| Q9 | Home count or email | None; new tasks |
| Q10 | No skip | T002, T005, T014: the third answer goes, and a deleted item is left out of the count |
| Q11 | Hand-picked too | T003, T006, T008, T013 take ids; one new web task in the library table |
| Q12 | A | T006 (`GET /reviewers` open to an `edit` token), T008 (the list in a tool) |
| Q12 | C | T006, T008, T012, T013: creating is for admins; User Story 1 and FR-001 change |

## Slices

- **Slice 1 (proposed first)**: asset reviews inside the team. An editor assigns a range of one kind of asset in one
  language to an admin or editor with a due date; the reviewer answers item by item; the answers become #40's states;
  a list shows progress and due state; MCP creates assignments and reads them. Safe to release alone: nothing it does
  reaches the apps, and reviewers stay off.
- **Slice 2**: game reviews and the review state of a game version (Q6, Q7), and the list's filter by type.
- **Slice 3**: problems with recordings on the worklist (Q4).
- **Slice 4**: outside reviewers answer their assignments and see only those (R-59), after cutover.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An editor assigns assets to a reviewer (Priority: P1, slice 1)

An editor picks Swahili, Words, items 1 to 200, "Text and audio", a colleague and a due date.

**Why this priority**: without an assignment there is no checklist.

**Independent Test**: create an assignment and read it back with its items in the library's order.

**Acceptance Scenarios**:

1. **Given** a language with 300 words, **When** an editor assigns words 1 to 200, **Then** the assignment holds those
   200 words, and words added later do not join it.
2. **Given** a review state as part of the selection, **When** it is assigned, **Then** only assets in that state are in.
3. **Given** "Audio only", **When** some items have no recording, **Then** they are left out and the answer says how many.
4. **Given** "Text and audio" and an item without a recording, **Then** the item asks about its text only.
5. **Given** a letter with three recorded sounds, **Then** its audio is asked per sound.
6. **Given** a selection that matches nothing, an unknown language, a due date in the past, or a reviewer who is removed
   or is not an admin or editor, **When** it is assigned, **Then** it is refused and nothing is stored.
7. **Given** a contributor or an `upload` token, **When** they assign, **Then** it is refused.

### User Story 2 - The reviewer completes the checklist (Priority: P1, slice 1)

**Why this priority**: it is the other half of the feature, and what sets the states.

**Independent Test**: answer both checks of one word; read the word's review state and its recording's.

**Acceptance Scenarios**:

1. **Given** an item, **When** the reviewer answers Yes on its text, **Then** the asset is Native reviewed in their name.
2. **Given** an item, **When** they answer Yes on a recording, **Then** that recording version is Native reviewed, and
   the asset's own state does not change.
3. **Given** a Yes with a comment (optional), **Then** the comment is kept with the answer and in #40's history.
4. **Given** a problem, **When** it is sent without a comment, **Then** it is refused; with one, the asset or recording is
   Problem found with that comment.
5. **Given** an item they cannot check, **When** they skip it with a comment, **Then** it counts as done and no state
   changes.
6. **Given** the asset's content changed, or the recording was replaced, since the page showed it, **When** they answer,
   **Then** it is refused (409) and nothing is stored, neither the answer nor a state.
7. **Given** an answered check, **When** they answer it again, **Then** the new answer counts and #40's history keeps both.
8. **Given** a check answered Yes or Problem, **When** they skip it, **Then** it is refused: the state it set stays, so
   they answer Yes or Problem instead. A skipped check can still be answered.
9. **Given** the last open check, **When** it is answered, **Then** the assignment is Done.
10. **Given** anyone but the assigned reviewer, or any token, **When** they answer, **Then** it is refused.
11. **Given** a cancelled assignment, **When** an answer is sent, **Then** it is refused and no state changes.

### User Story 3 - See every assignment and its progress (Priority: P1, slice 1)

**Independent Test**: three assignments (open, overdue, done) are listed in that state with their counts.

**Acceptance Scenarios**:

1. **Given** assignments, **When** staff read the list, **Then** each shows its title, language, reviewer, items done of
   the total, items with a problem, due date and state (Open, Overdue, Done, Cancelled).
2. **Given** the list, **Then** overdue ones come first, then open ones by due date, then done and cancelled ones.
3. **Given** a filter by language, reviewer ("me" included) or state, **Then** list and total follow it.
4. **Given** a contributor, **When** they read, **Then** they get no names, as with #40's reviews.

### User Story 4 - An editor corrects an assignment (Priority: P2, slice 1)

**Acceptance Scenarios**:

1. **Given** an assignment, **When** an editor changes its title, due date or reviewer, **Then** the answers so far stay
   and the new reviewer goes on with the rest.
2. **Given** an open assignment, **When** an editor cancels it, **Then** it takes no more answers, stays in the list, and
   the states already set stay.
3. **Given** a token, **When** it changes or cancels an assignment, **Then** it is refused.
4. **Given** a reviewer who was removed or lost their role, **Then** the assignment says they can no longer review.

### User Story 5 - An AI client assigns and reads (Priority: P2, slice 1)

**Acceptance Scenarios**:

1. **Given** an `edit` token, **When** it creates an assignment, **Then** it is the one REST would create.
2. **Given** any token of staff, **When** it asks for progress and results, **Then** it gets what REST answers.
3. **Given** any token, **Then** no tool answers a checklist: a person does (R-61).

### User Story 6 - Assign a game version to a person who plays it (Priority: P2, slice 2; needs Q6 and Q7)

**Acceptance Scenarios**:

1. **Given** a game's language pack version, **When** an editor assigns it with "Level 1 to 20", **Then** the reviewer
   gets 20 items and a way to play that version.
2. **Given** all items answered, **Then** the version is Reviewed, or Problem found when one item has a problem.
3. **Given** a new version, **Then** it starts at Not reviewed.
4. **Given** the list, **When** it is filtered by type, **Then** only asset or only game reviews are listed.

### User Story 7 - A bad recording goes back to the recorder (Priority: P2, slice 3; needs Q4)

**Acceptance Scenarios**:

1. **Given** a served recording marked Problem found, **When** the worklist is read, **Then** the item is listed with the
   comment.
2. **Given** that item, **When** an editor uploads a new recording, **Then** it leaves the worklist.

### User Story 8 - An outside reviewer sees only what is assigned (Priority: P3, slice 4)

**Acceptance Scenarios**:

1. **Given** an asset reviewer with one assignment, **When** they sign in, **Then** they see its items and no other asset,
   nor which games use one.
2. **Given** another person's assignment, **When** they ask for it, **Then** it is refused as if it did not exist.
3. **Given** an asset reviewer, **Then** a game review cannot be assigned to them, and the other way round.

### Edge Cases

- An asset is deleted after it was assigned: the item stays, marked deleted; it can only be skipped.
- A recording is replaced before it is answered: the current one is asked about. After it was answered: the answer stays,
  and the new recording is Not reviewed (R-61).
- The text is edited after it was answered: the answer stays and the item stays done; the asset shows "changed since its
  review" in the library (#40). Checking it again is a new assignment, or a new answer by the same reviewer.
- A recording is added to an item that had none: it is not asked about; its state says Not reviewed.
- The same asset is in two assignments: allowed; the later answer is the state, the history has both.
- Cancelling and answering at the same moment: either the answer and its state are both stored, or neither.
- Reassigning and answering at the same moment: the answer of someone who is no longer the reviewer is refused, and no
  state is set.
- The language is deleted while an assignment is made: it is refused (404) and nothing is stored.
- The language is deleted: its assignments go with it, as its reviews do.
- The previous release ignores the new tables.

## Requirements *(mandatory)*

### Functional Requirements (slice 1)

- **FR-001**: An editor (session, or `edit` token) MUST be able to create an assignment of type "asset review" from one
  language, one kind (letter, syllable, word, sentence), an optional review state, and a range of the library's order;
  1 to 500 assets, fixed at creation.
- **FR-002**: It MUST have a checklist (text and audio, audio only, text only), a reviewer, a due date that is not past,
  and a title (at most 200 characters; one is made from the selection when none is given).
- **FR-003**: The reviewer MUST be an active admin or editor. A signed-in editor MUST be able to list who can be
  assigned; a token MUST NOT, and names the reviewer by email (Q12).
- **FR-004**: Each item MUST hold one text check and one check per recording it had, as its checklist asks.
- **FR-005**: A check MUST be answered Yes (comment optional), Problem (comment required) or Skip (comment
  required); comments follow #40's (trimmed, at most 500 characters).
- **FR-006**: Yes and Problem MUST add one entry to #40's history (`nativeReviewed` or `problemFound`, with the comment) on
  the asset or the recording version, under all of #40's rules, in one unit with the answer. Skip MUST add none, and be
  refused (409) on a check already answered Yes or Problem.
- **FR-007**: An answer MUST name the content it is about (the asset's marker; for a recording also its version) and be
  refused (409) when that is no longer current.
- **FR-008**: Only the assigned reviewer, signed in, MUST be able to answer, while they are an admin or editor.
- **FR-009**: Progress MUST be the number of items with every check answered, of all items. An assignment is Done when all
  are, Overdue when it is not and its due date has passed (UTC), Cancelled when cancelled.
- **FR-010**: Any staff member MUST be able to list assignments a page at a time, filter them, and read one with its items
  and answers; names are for editors only.
- **FR-011**: Signed-in editors MUST be able to change title, due date and reviewer, and cancel; a token MUST NOT.
  Nothing is deleted.
- **FR-012**: MCP MUST offer creating (`edit`), listing and reading (any token); no tool answers a check.
- **FR-013**: Every write MUST be in the audit log as a change of its own kind of record (R-54); an answer's
  entry MUST name the asset too, and the recording version it is about, so it is in their history as a review made in the
  library is.
- **FR-014**: The reviewer roles MUST be refused every one of these routes.
- **FR-015**: What the apps are served, Publish, snapshots and requirement checks MUST NOT depend on an assignment.
- **FR-016**: The stored change MUST be expand-only with a guarded down. The content copy leaves assignments behind (their
  people are not copied either); the states they set move with #40's.

Slices 2 to 4 get their requirements when George has answered Q4, Q6 and Q7; stories 6 to 8 are their outline.

### Key Entities

- **Assignment**: type, language, title, checklist, reviewer, due date, who made it and when, whether it is cancelled.
- **Check**: one question about one asset of an assignment (its text, or one recording), with its answer.

## Success Criteria *(mandatory)*

- **SC-001**: An editor assigns 200 words in one form, without picking them one by one.
- **SC-002**: After a finished assignment, every check that was not skipped has set its state in the reviewer's name, and
  no one has to copy a result into the library by hand.
- **SC-003**: Anyone on staff can say which assignments are late from the first page of the list.
- **SC-004**: The published files of a language are byte for byte the same before and after a review.

## Choices made while building

Smallest reasonable choices where this spec was silent; none is a product decision.

- **A range past the end is cut off** at the last asset; only a selection that matches nothing is refused. A range spans
  at most 500 places, also when fewer assets are there.
- **An unchanged due date or reviewer does not block another change**: an overdue assignment, or one whose reviewer left,
  can be renamed without a new date or person.
- **Cancelling a Done assignment is allowed**, as FR-011 names no exception.
- **A made title** says the state too, for example "Swahili words 1–200 (problem found)".
- **Any staff member can open an item** (its text, recordings and answers), as they can in the library.
- **A reviewer who lost their role cannot answer** any more (FR-008); the assignment says so and an editor reassigns.
- **A deleted item's answer is a 409**, the same as for changed content, saying that it can only be skipped.
- **An item's checks have a stored order** (`place`), so its text always comes before its recordings, on Postgres as in
  the mock.
- **A small window is left against FR-007.** The asset's marker and the recording it serves are read just before the unit of
  work that stores the answer, as #40 reads them. An edit that lands between the two is not refused: the answer is stored
  against the content that was read, so the review shows as changed since, not as a review of the new content.
- **The same answer sent again changes nothing**: from the same person, with the same verdict, comment and recording, and the state it set still
  standing, there is no second entry in the history. Two copies that arrive at the same moment can still add two.
- **A Skip that names a recording is checked too** (409 when the check does not serve it); a Skip can leave it out.

## For George, not decided in slice 1

Found by the review; the behaviour is as built until he answers.

- **Assets that changed since their review cannot be picked.** An assignment's selection takes one of the four states, and
  "changed since review" is a mark on a state, not a state. An editor can find them in the library, not assign them alone.
- **Cancelling cannot be undone, and a Done assignment can be cancelled.** It then shows as Cancelled, which hides that it
  was finished; its answers and the states they set stay.

## Assumptions

- "Text" covers what #40's marker covers for that kind: the text, the meaning, a letter's picture and sounds. The question
  on the page names what is shown.
- Phonemes are left out, as in the reviewer view (#61): there is nothing of theirs to listen to.
- Items already reviewed are included unless the selection names a state.
- People are shown by email: the CMS keeps no display name for other users.
- Slice 1 assigns a range and a state, not hand-picked assets (Q11).

## Clarifications

### Session 2026-12-30 (the agent's answers: assumptions, not product decisions)

- Q: Is progress a second review state? → A: No. The state stays #40's; a check keeps only what was answered here.
- Q: Does Done close the checklist? → A: No. The reviewer can still correct an answer; cancelling closes it.
- Q: Can someone answer for the reviewer? → A: No. An editor assigns it to themselves first, so the names stay true.
- Q: Where does an outside reviewer answer? → A: Under `/api/review` in slice 4, calling the same service; this mount
  stays closed to them.

- Q: May a token reassign or cancel? → A: No, a signed-in editor does. A token may propose work by creating an
  assignment; taking it from a person, or stopping it, is a person's act, as with states (R-58, R-61).

### Analyze 2026-12-30 (the agent's answers)

- Every slice 1 requirement has a task: FR-001 to 004 (T002, T003), FR-005 to 008 (T001, T005, T007), FR-009 and 010
  (T004, T006), FR-011 (T003, T006), FR-012 (T008), FR-013 (T006), FR-016 (T002). FR-014 is tested once for every mount
  (#61), and FR-015 has no code to test; neither gets a task.
- The issue's "a game version", "filterable by type" and "extends to games and activities" are met only with slice 2: the
  issue stays open after slice 1.
