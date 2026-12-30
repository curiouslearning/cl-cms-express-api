# Feature Specification: Recording and upload worklist, slice 3 (API): items still to be created

**Feature Branch**: `41-worklist-slice3` (from `origin/develop` at `cde17b67`)

**Created**: 2026-12-30

**Status**: Draft. The product owner chose option A of `specs/175-worklist-recording/spec.md`, "Decisions for George", on
30 Dec 2026. The clarify and analyze answers are the agent's.

**Input**: GitHub issue #41 in curiouslearning/cl-cms-express-api, "F5 · Recording and upload worklist" (CMS Product
Features, Staged plan, Stage 1), what slices 1 and 2 left: "to be created" placeholders for the items a new game needs.

**Issue**: #41. The folder is `191` in both repositories: 041, 173 and 175 are used, and 191 is slice 2's pull request, so no
issue will need it. The web part is `specs/191-worklist-placeholders` in cl-cms-react-app.

**Requirements touched**: **R-63**. Read, not changed: **R-10** and **R-02** (creating items, roles), **R-27** and **R-28**
(requirement checks, which only inform).

## What was decided

- **What a placeholder is** (the product owner, option A): a line on the worklist, worked out from what the games need
  each time the list is read, and not stored. "Words: up to 7 to be created", with the rule's own words (type, tag,
  longest text). It goes away by itself when the items exist.
- The questions that section raises take its recommendations:
  - **Who may create**: nobody creates a placeholder. The real item is created through the library's own create routes, so by
    whoever may today: admins and users; a contributor is refused (403).
  - **What the new item starts as**: any new library item: no recording, "Not reviewed", so it is on the worklist at once.
  - **What is published**: a placeholder never reaches a published file or an app, and never counts as an item in a
    requirement check. A game with items to be created can still be published, as the checks only inform (R-28).

A rule knows how many items a game needs, not which: the line can never say "the word *sun*".

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what a game needs that the library does not have (Priority: P1)

Staff read, with the recordings still to make, a line for each kind of item that a game asks for and the library lacks.

**Independent Test**: English with Feed The Monster switched on, whose list asks for 180 words tagged `ftm` while the
library has none.

**Acceptance Scenarios**:

1. **Given** a game that asks for 10 words and a library with 3 that match, **When** the worklist is read, **Then** it has
   a line: words, up to 7, needed by that game.
2. **Given** a rule for a tag and a longest text, **Then** the line names both.
3. **Given** two games that ask for the same thing, **Then** one line names both games, with the larger number, as one new
   item serves both.
4. **Given** as many items as the rule asks for, recorded or not, and none with a text too long for it, **Then** there is no
   line.
5. **Given** a filter by kind or by game, **Then** the lines follow it; paging does not change them.
6. **Given** a game that is not switched on, or whose check cannot run, **Then** it adds no line.
7. **Given** a rule for 10 words with a blocking longest text, **When** 7 words match and 3 of them are too long, **Then** the
   line says up to 6; with 10 of which 3 are too long, up to 3. When every matching item must pass, the 3 count as in the
   library: up to 3, and no line.

### User Story 2 - The created item takes the line's place (Priority: P1)

**Independent Test**: create a word with the tag; the line asks for one fewer and the word is an item to record.

**Acceptance Scenarios**:

1. **Given** a line, **When** an editor creates an item that matches it through the library's create route, **Then** the next
   read asks for one fewer and lists the item.

### User Story 3 - AI clients read the same (Priority: P2)

1. **Given** a token that may read, **When** it calls `recording_worklist_get`, **Then** it gets the same lines.

### Edge Cases

- A rule that counts only items some app uses (`usedBy`: `any` or an app): creating an item does not help, as nothing uses
  it yet. No line; the game's `notInLibrary` still counts it. An app deleted since falls under this too.
- A rule about phonemes: a phoneme has no recording of its own and is never on this list. No line; still counted.

## Requirements *(mandatory)*

- **FR-001**: The worklist MUST answer `toCreate`: for each kind of item (type, tag, longest text) that the rules of the games
  switched on ask for beyond the library's matching items (without those over a blocking longest text, unless every matching
  item must pass), the type, how many (an upper bound), the tag, the longest text
  and the games.
- **FR-002**: The same need of several rules or games MUST be one line with the largest number.
- **FR-003**: `toCreate` MUST follow the `type` and `neededBy` filters and MUST NOT count in `items`, `total` or `counts`.
- **FR-004**: Nothing MUST be stored, and no published file, requirement check or other route's answer may change.
- **FR-005**: Creating the item MUST use the existing create routes and their role guard, unchanged.
- **FR-006**: The MCP tool MUST answer the same.

## Success Criteria *(mandatory)*

- **SC-001**: Every need that a new letter, syllable, word or sentence can meet has a line, and no line asks for something
  that creating an item cannot meet. A line's number is never below what the games are short of because of items that do not
  exist or, unless every matching item must pass, are too long.
- **SC-002**: No migration, no new route, no new role.

## Clarifications

### Session 2026-12-30 (the agent's answers)

- Q: Among `items`, or beside them? → A: Beside, in `toCreate`: a line has no id, key or text, and must never be taken for an
  item or change a page.
- Q: One line a game, or one a need? → A: One a need, naming its games, as an item's `neededBy` does. Several books of one engine
  share its rules, and would repeat the same line.
- Q: The longest text when the rule only warns about it? → A: Named too: a text within it passes either way.
- Q: Does the check's public answer change? → A: No. The rule's words travel on the internal check only.

### Choices made while building

- No line for phonemes, or for rules that count only used items (Edge Cases): a line whose "Add" cannot shorten it would
  mislead. The game's row still counts them.

- **Texts that are too long (review, M1).** `upTo` is an upper bound, so an item over a blocking longest text does not count
  as in the library: a new item can stand in for it. With "every matching item must pass" it cannot: the long item has to be
  shortened, however many are added. So there the line says only what the minimum count
  lacks, and shortening is not asked for by a line. The game's `notInLibrary` keeps its meaning (items matched by type and
  filter), so it can be smaller than the lines.

- **`maxStones` is not on a line (review, L2).** Where a rule blocks on it, a word made from the line also has to be split into at
  most that many stones, and into at least one: a word with too many, or none yet, takes one off the line but still fails the
  game's check, so the game stays short (`short`) while nothing more is to be created. Such a word counts as in the library,
  unlike one that is too long, because splitting it again can fix it and changing its text is not needed. The requirement check
  names those words. The line does not say the limit.
  Known limit (second review, L3): a word with more letters than `maxStones` cannot be fixed by splitting it again and has
  to be replaced; the line does not count that replacement, so `upTo` can then be too low.

### Analyze, 2026-12-30 (the agent's answers)

- FR-001 to FR-003 and FR-006 are T002, FR-004 is T001 and T002; FR-005 needs no code and is exercised by an API scenario in T002. No critical finding.
