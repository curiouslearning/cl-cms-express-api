# Feature Specification: Review assignments, slice 2: finished, changed and half-answered

**Feature Branch**: `62-review-assignments-slice2` (from `origin/develop` at `f7f31632`)

**Created**: 2026-12-30

**Status**: Clarified and analysed by the agent; building.

**Input**: the points `specs/062-review-assignments/spec.md` left "For George, not decided in slice 1", which the product
owner decided on 30 Dec 2026, and the follow-ups that slice recorded.

**Issue**: #62 in curiouslearning/cl-cms-express-api. Its own folder, `specs/062-review-assignments`, is merged and closed,
and #196 is taken by the gate, so this one takes the next free number.

**Roadmap**: Stage 3, feature **F17** (review assignments and checklists).

**Requirements touched**: R-65. Read, not changed: R-61 (review states), R-05, R-38, R-54, R-59.

**Not this slice**: what the plan of `specs/062-review-assignments` called slices 2 to 4 (games, problems on the recording
worklist, outside reviewers). They follow, in that order.

## Decided by the product owner on 30 Dec 2026

1. A finished (Done) assignment cannot be cancelled. Cancelling an open or an overdue one stays as it is.
2. Items marked "changed since review" can be assigned, so they are reviewed again. The checklist says that the item
   changed, and the answer is about the content it has now.
3. An item can be saved half answered and finished later. It is done only when every check is answered.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A finished review stays finished (Priority: P1)

**Independent Test**: answer the last check of an assignment, then cancel it: it is refused and still Done.

1. **Given** a Done assignment, **When** an editor cancels it, **Then** it is refused (409), saying that it is done, and
   nothing of the same request is stored.
2. **Given** an open or overdue assignment, half answered or not, **When** an editor cancels it, **Then** it is cancelled
   as before.
3. **Given** the last answer and a cancel at the same moment, **Then** either the answer is stored and the cancel refused,
   or the cancel is stored and the answer refused.
4. **Given** a Done assignment, **Then** its title, date and reviewer can still be changed, and its answers corrected.

### User Story 2 - What changed since its review is reviewed again (Priority: P1)

**Independent Test**: edit a reviewed word, assign the words that changed, answer Yes: the word no longer says "changed".

1. **Given** reviewed items of which some changed, **When** an editor assigns those that changed since their review, **Then**
   the range counts over exactly the items the library's own "changed since its review" filter lists.
2. **Given** such an item, **When** it is opened, **Then** the answer says that it changed since its review, and which of
   its recordings were reviewed on other content.
3. **Given** the reviewer's answer, **Then** the review is about the content now, and the mark goes.
4. **Given** a selection by one of the four states, or by none, **Then** it holds the changed items too, as before.

### User Story 3 - An item answered in part (Priority: P1)

**Independent Test**: answer one of two checks; the item is not done, its open check can be answered a day later.

1. **Given** an item with two checks, **When** one is answered, **Then** the answer and its review state are stored, the
   item is not done, and the assignment is Open, or Overdue once its day has ended.
2. **Given** that item, **When** the other check is answered later, **Then** the item is done, and the assignment is Done
   when it was the last.

### User Story 4 - The same answer twice at once (Priority: P2)

1. **Given** two copies of one answer that arrive at the same moment, **Then** the history gets one entry, and both are
   answered as stored.

### Edge Cases

- An item changes after its text was answered here: it stays done and says that it changed; the reviewer may answer again.
- "Audio only" over changed items: the recordings are reviewed, the text is not, so the item still says that it changed.
- A changed item that is deleted before it is answered: as any deleted item, it can only be skipped.
- Two answers of one check that differ, at the same moment: both are in the history and the later one counts, as before.

## Requirements *(mandatory)*

- **FR-001**: Cancelling an assignment whose every check is answered MUST be refused with 409 `CONFLICT`, decided while
  holding the assignment, so an answer that lands first counts.
- **FR-002**: The selection's `review` MUST also take `changed`, with the meaning of the library list's filter, in REST and
  in MCP.
- **FR-003**: One item, read alone, MUST say whether its content changed since its own review, and the same of each
  recording it serves.
- **FR-004**: An answer to one check MUST be stored whatever the others of its item hold; progress, Overdue and Done MUST
  count an item only when all its checks are answered.
- **FR-005**: An answer equal to one stored since the check was read MUST add no second review entry.
- **FR-006**: Everything stays behind `REVIEWERS_ENABLED` (R-65). No migration, no new error code.

## Success Criteria *(mandatory)*

- **SC-001**: No sequence of requests turns a Done assignment into a Cancelled one.
- **SC-002**: After a finished "text" review of the changed items of a language, the library's "changed" filter lists none
  of them.

## Clarifications

### Session 2026-12-30 (the agent's answers)

- Q: Does today's API skip changed items? → A: Only in the sense that they cannot be asked for alone. `review` left out, or
  one of the four states, already includes them, since a changed item keeps its state (R-61). So the selection gains one
  value, and nothing else is widened.
- Q: Where does the checklist say it? → A: On the item read alone (`GET …/items/{assetId}`), which is what the reviewer
  looks at. The assignment's own list of up to 500 items does not repeat it.
- Q: What does the API need for half-answered items? → A: Nothing: an answer has always been per check and progress is
  counted from the checks. The web asked for all of them. A scenario now pins it.
- Q: Which cancelled assignments does decision 1 touch? → A: None that exist: one cancelled when it was already finished
  stays Cancelled.

### Analyze 2026-12-30 (the agent's answers)

- FR-001 (T001), FR-002 (T002), FR-003 (T003), FR-004 (T004), FR-005 (T005). FR-006 has no code: the gate's own scenarios
  (`review-assignments.switch.api`) hold for the same mount and tools.

## Choices made while building

- **A request that cancels and also changes the title, date or reviewer of a Done assignment** is refused whole.
- **Two copies of one answer**: the second finds, holding the assignment, that the same answer was stored after it read the
  check; its unit is undone and it is looked at again from the start, so it answers as any repeated answer does.
- **A made title** of such a selection ends in "(changed since review)".
