# Feature Specification: Asset-level review status (API part)

**Feature Branch**: `40-asset-review-status`

**Created**: 2026-12-29

**Status**: Draft

**Input**: GitHub issue #40 in curiouslearning/cl-cms-express-api, "F20 · Asset-level review status" (CMS Product Features,
Staged plan, Stage 1): each language asset shows its review state, who reviewed it and when, per audio version too.

**Issue**: #40. `specs/040-engine-schema` has the issue's number, so this folder takes the next free one, 174 (173 is
`specs/173-recording-worklist`, of #41); the commits up to T023 name it by its first number, 040. The web part is
`specs/040-asset-review-status` in cl-cms-react-app.

**Requirements touched**: new **R-61** (review state of an asset and of a recording version). Read, not changed: R-05 and
R-58 (what a token may do), R-59 (reviewers, switched off), R-60 (recording versions), R-13 (library list), R-48 (UI text
approval), R-54 (audit log).

## Decisions *(from the product owner's stand-in, george, 29 December 2026)*

- **D1**: Four states: Not reviewed, AI checked, Native reviewed, Problem found.
- **D2**: An asset has a state, and so does each recording version. A new recording version starts at Not reviewed.
- **D3**: Editors (`admin`, `user`), signed in, set states. Who and when are kept as history. Marking Problem found
  requires a comment.
- **D4**: The reviewer roles (#61) stay switched off. The design lets reviewers set states for their languages once they
  are switched on; nothing is enabled here.
- **D5**: Nothing a token does sets Native reviewed on its own authority. An MCP client may read state and history, may
  set AI checked and may comment.
- **D6**: Asset requirements do not ask for a minimum state, and what Publish ships does not change. The review state is
  information only.
- **D7**: The library list gets a filter by review state.
- **D8** (29 December 2026, during the review of the branch): "Changed since its review" is content only: what a learner sees
  or hears described. The text, the gloss, pictures, a letter's sounds, a word's segments and the derived pronunciation
  count, so a phoneme's IPA edit, or a letter's sound pointed at another phoneme, marks the words and letters that show it.
  Tags and internal notes do not count, nor do recordings, which have states of their own. The reviews have a content marker
  of their own for this; the registry's fingerprint, which snapshots and the content copy use, stays as it is.

## Clarifications

### Session 2026-12-29 (the agent's answers: assumptions, not product decisions)

- Q: What happens to a state when the asset's content changes afterwards? → A: It stays, and is marked "changed since the
  review". No person decided to change it, so the CMS does not; an unmarked Native reviewed on new text would mislead.
- Q: May a token mark Problem found, or replace a person's Native reviewed with AI checked? → A: No. D5 gives a token AI
  checked and comments only, and R-58's rule is that a token does not undo what a person accepted. It comments instead.
- Q: Does UI text get a review state? → A: No. It has its own approval with a person and a date (R-48), and its recordings
  have no versions (R-60); two review states on one text would contradict each other.
- Q: Who sees who set a state? → A: Editors, on REST and MCP, as with a recording's uploader and a snapshot's author. A
  contributor sees the state, the comment and when.
- Q: Does the list filter look at the recordings' states? → A: No, at the asset's own state. The recordings' states are in
  the recordings list and the history.

### Analysis 2026-12-29 (findings and the agent's answers)

- FR-011 has no task of its own: nothing that serves, publishes, snapshots or checks reads the new table, so there is no
  code to test; a test would only prove an absence (constitution III, "test each rule once").
- FR-013: that reviewers are refused `/api/library` is tested once for the whole mount (#61); no new scenario repeats it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An editor records what a review found (Priority: P1)

An editor listens to a word with a native speaker and marks it Native reviewed, or marks a sentence Problem found and says
what is wrong. Everyone on staff sees the state, and the history keeps every earlier one.

**Why this priority**: it is the feature; without it nothing else has data.

**Independent Test**: set two states on one word and read its history.

**Acceptance Scenarios**:

1. **Given** an asset nobody reviewed, **When** staff read it, **Then** its state is Not reviewed and its history is empty.
2. **Given** an asset, **When** a signed-in editor sets Native reviewed with a comment, **Then** the asset shows that
   state, and the history shows the state, the comment, who and when.
3. **Given** an asset, **When** an editor sets Problem found without a comment, or with a blank one, **Then** it is refused
   and nothing changes.
4. **Given** an asset in any state, **When** an editor sets any of the four states, Not reviewed included, **Then** it is
   the new state and the earlier ones stay in the history, newest first.
5. **Given** an asset, **When** an editor adds a comment without a state, **Then** the state does not change and the
   comment is in the history.
6. **Given** a contributor, **When** they set a state or comment, **Then** it is refused; they can read states and history,
   without who set them.

### User Story 2 - Each recording has its own review (Priority: P1)

**Why this priority**: the issue asks for a state per audio version; a replaced recording must not inherit a review.

**Independent Test**: review version 1 of a word's recording, upload another, read both.

**Acceptance Scenarios**:

1. **Given** a recording version, **When** an editor sets its state, **Then** that version shows it, and neither the asset
   nor another version changes.
2. **Given** a recording marked Native reviewed, **When** it is replaced, **Then** the new version is Not reviewed and the
   earlier one keeps its state and history.
3. **Given** an asset with recordings, **When** its history is read, **Then** the entries of its recordings are in it, each
   naming its version.

### User Story 3 - Find what still needs a review (Priority: P2)

**Why this priority**: a state is useful for a whole language only when it can be listed.

**Independent Test**: set states on three words and list the words by each state.

**Acceptance Scenarios**:

1. **Given** words in several states, **When** the list is filtered by a state, **Then** only the words in that state are
   listed and counted, those never reviewed under Not reviewed.
2. **Given** any library list, **Then** each item carries its state and when it was set.
3. **Given** an unknown state, **When** the list is filtered by it, **Then** it is refused.

### User Story 4 - An AI client checks and comments (Priority: P2)

**Why this priority**: AI checked is one of the four states, and an AI client is who sets it.

**Independent Test**: with an `edit` token, set AI checked on a new word, then try each other state.

**Acceptance Scenarios**:

1. **Given** an asset or recording that is Not reviewed or AI checked, **When** a token (MCP or REST) sets AI checked, with
   or without a comment, **Then** it is set, in the name of the token's owner and marked as a token's.
2. **Given** any asset, **When** a token sets Native reviewed, Problem found or Not reviewed, **Then** it is refused as
   forbidden and nothing changes.
3. **Given** an asset a person marked Native reviewed or Problem found, **When** a token sets AI checked, **Then** it is
   refused, so a token never takes a person's finding away; a comment is still accepted.
4. **Given** an MCP client, **When** it asks for an asset's reviews, **Then** it gets the state, the history and each
   recording version with its state.
5. **Given** an `upload` token, **When** it sets a state or comments, **Then** it is refused.

### Edge Cases

- The asset's content (D8) changes after its review: the state stays as it was set, and is marked
  as "changed since the review", so nobody reads an old review as one of the new content. A recording's file never changes.
- Two people set a state at the same time: both are in the history; the later one is the state. A token's AI checked that
  races with a person's Native reviewed never ends above it.
- The asset is deleted: its history can still be read, as its recordings can (R-60); setting a state is a 404.
- A language is deleted: the reviews of its (deleted) assets go with it.
- UI text: has its own approval (R-48) and no review state; setting one is refused, and filtering a UI text list by a state
  lists nothing.
- An asset moves to another environment with the content copy: its reviews move with it.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every letter, phoneme, syllable, word and sentence, and every recording version, MUST have exactly one review
  state: `notReviewed`, `aiChecked`, `nativeReviewed` or `problemFound`; `notReviewed` until one is set.
- **FR-002**: `POST /api/library/assets/{id}/reviews` and `POST /api/library/audio-versions/{versionId}/reviews` MUST add one
  entry, `{ state?, comment? }` with at least one of the two, for the editor roles; the comment is trimmed, at most 500
  characters, and a blank one is none.
- **FR-003**: `problemFound` MUST be refused (400) without a comment.
- **FR-004**: Entries MUST never be changed or deleted, except with their language. Each keeps the state, comment, who, when
  and whether a token wrote it.
- **FR-005**: `GET /api/library/assets/{id}/reviews` MUST answer any staff member the asset's entries and its recordings',
  newest first, a page at a time (`limit` 1 to 200, default 50, `offset`, `total`), a deleted asset's too; 404 for an id the library never had. Who wrote one is shown to editors only, as a
  recording's uploader is (R-60).
- **FR-006**: Library list items and the asset detail MUST carry the asset's state, when it was set and whether the asset
  changed since; the recordings list MUST carry each version's state and when it was set.
- **FR-007**: The library list MUST filter by one review state, or by what changed since its review, with the other filters.
- **FR-008**: A bearer token MUST be refused (403) any state but `aiChecked`, and `aiChecked` over `nativeReviewed` or
  `problemFound`, checked together with the write.
- **FR-014** (review of the branch): the asset detail, each recording version and the MCP read MUST carry an opaque marker
  of the content. A review MAY send it back; when the content is another one by then, it MUST be refused (409) and not stored.
- **FR-015** (second review of the branch): a recording's entry MUST keep the asset's marker too, and its state say whether the
  asset's content changed since. It is heard against that content, and an edit can land between the check and the write.
- **FR-009**: MCP MUST offer a read of an asset's reviews (any token) and a write with FR-002, FR-003 and FR-008's rules
  (`edit`). The library list tool MUST take the filter.
- **FR-010**: Each entry MUST be an audit log change that names the asset (R-54).
- **FR-011**: What the apps are served, what Publish writes, snapshots, and requirement checks MUST NOT depend on a review.
- **FR-012**: The stored change MUST be expand-only, with a guarded way back; the content copy MUST move the reviews.
- **FR-013**: The reviewer roles MUST still be refused every one of these routes. The rules MUST NOT assume an editor beyond
  the route's role check, so a reviewer route can use them later.

### Key Entities

- **Review**: one entry in the history of an asset or of one recording version: a state, a comment, or both; who, when,
  and by session or token.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For any asset or recording, staff can tell its state and when it was set in one look, and an editor who set it.
- **SC-002**: All assets of a type in one state can be listed with one filter.
- **SC-003**: No token can produce, or take away, a Native reviewed or Problem found.
- **SC-004**: The published files of a language are byte for byte the same before and after any review.

## Assumptions

- The previous release ignores the new data; nothing has to be filled in for existing assets: they are Not reviewed.
- Pictures have no state of their own: a letter's picture is part of the letter.

## At the merge: the migration is regenerated

Git Issue #178 also has a migration 0046 (`0046_audit-user-access`) and merges into `develop` first, so this one becomes
0047. After #178 is in `develop`, on this branch:

1. Before the merge, copy the text of `drizzle/down/0046_asset-reviews.sql` aside. Then merge `develop` without committing
   yet; for `drizzle/meta/_journal.json` and `drizzle/meta/0046_snapshot.json` take `develop`'s side.
2. Remove `drizzle/0046_asset-reviews.sql` and `drizzle/down/0046_asset-reviews.sql`; `develop`'s 0046 files stay as they are.
3. `npm run db:generate -- --name asset-reviews` writes `0047_asset-reviews.sql`, its snapshot and its journal entry. The SQL
   must be the same as before: the table `library_reviews` and its two indexes, nothing of #178's.
4. Put the down back as `drizzle/down/0047_asset-reviews.sql`, its comments and any tag in it renamed.
5. Rename the tag where it stands for this migration: `docs/migrations.md`, DEVSPEC, TESTSPEC, the fragments of this issue,
   `rollback.db.feature`, `rollback.db.steps.ts` and `scripts.db.feature`. In the two features the lists of what is rolled back
   gain #178's 0046 after 0047, and the number of migrations goes from 47 to 48.
6. Commit the merge, then run the full gates again, `npm run test:db` included (it runs up, down and up). No database but
   throwaway ones has had the old 0046, so none needs repair.
