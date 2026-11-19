# Feature Specification: Game asset requirements (lists, versions and checks)

**Feature Branch**: `clt-129` (from `main` at `0b6a203`)

**Created**: 2026-11-18

**Status**: Draft

**Jira**: [CLT-129](https://curiouslearning.atlassian.net/browse/CLT-129) ("F26 · Game asset requirements")

**Input**: CLT-129; Miguel's decisions D1-D11 (2026-11-09, "to be confirmed with stakeholders"); and the CLT-129 code
built with Bernhard on this branch (2026-11-12 to 2026-11-18), before this spec. **This spec describes exactly what
that code does.** Where a product question is still open, it keeps the code's current answer and is marked PIN (see
the contract's
[Open questions](contracts/game-asset-requirements-contract.md#open-questions-pin)). The front end is spec
`018-game-asset-requirements` in `cl-cms-react-app`; both share
[contracts/game-asset-requirements-contract.md](contracts/game-asset-requirements-contract.md).

## Overview

Today a game doesn't say which language material it needs, so nobody can tell whether a language is ready for it.
With this feature, each game has a **requirements list**: rules such as "at least 32 letters, each with a recorded
sound". The API checks a language's library against the list and says, per rule, how many items are needed, how many
match, how many pass, how many are missing, and which items fail which check.

Lists are owned by the CMS (D3). An admin edits them, and every save is a numbered version; one version per list is
active, and every save and activation is logged. A book (a core) can change its game's list (D2). A game developer can
ship a list inside the game's or book's ZIP as `asset-requirements.json` (D4): the CMS keeps it as a version that waits
for an admin.

## Scope

In this repository:

- `src/features/requirements/`: two tables, the repository (mock and Postgres), the check, the service and the routes
  under `/api/requirements` (the contract's sections 2 to 7).
- The ZIP upload in `src/features/content-items/`: an engine or core ZIP's requirements file is read before the ZIP is
  stored, saved once the upload is recorded, and reported in the upload's answer (contract section 8).
- `docs/openapi.yaml`: the routes, and `UploadResult.requirements`.
- One migration with its down file.

Out of scope, with the reason:

- **Pushing missing items to the recording worklist (D8)**: CLT-125's worklist doesn't exist. This ticket ships the
  missing-items list only.
- **Reading requirements over MCP (D11)**: planned in CLT-159. The ticket's "readable through MCP" waits for it (open
  question).
- **Running the check for every game in a manifest, or stopping a publish**: CLT-130. Here, `blocking` only informs.
- **An image check (A5)** and **a review-state check** (`minReviewState`, needs CLT-126): not in the catalogue.
- **Pinning a list version to a ZIP version (D7)**: versions belong to the list.
- **UI or feedback audio**: the library has no item type for it (CLT-124).

## Ticket requirements mapping

| CLT-129 | Where |
|---|---|
| Each game declares required asset types and lists | US1 to US3; FR-001 to FR-005 |
| Stored per game version | Open: D7 keeps list versions apart from ZIP versions (FR-006; PIN) |
| Every registered game has a requirements list | Open: only FTM has one, its built-in draft (FR-033; PIN #16) |
| Requirements are readable through MCP | Out of scope (D11, CLT-159) |
| F25 cross-check runs for every game | CLT-130 calls this feature's check (FR-014) |
| D4: a ZIP may ship `asset-requirements.json`, as a version an admin approves | US6; FR-027 to FR-031 |

## Clarifications

### Sessions 2026-11-12 to 2026-11-18 (with Bernhard, while CLT-129 was built)

The decisions D1-D11 are taken as written. These answers were settled while CLT-129 was built, or are PIN defaults
kept until stakeholders answer:

- Q: Whose list is it? → A: the game's (engine). A book's list adds rules or replaces a game rule with the same key; it
  can't remove one (D2; PIN A7). A book's list on a game with no list is checked on its own.
- Q: Which version is used? → A: the active one. Only a list's very first version activates itself (D3); every later
  version waits for an admin, even when nothing is active, as schema versions do.
- Q: Can a ZIP's version activate itself? → A: never, not even a list's first: anyone who can upload could otherwise
  set a list (PIN A6).
- Q: "Every letter of the language"? → A: a rule may say every matching item must pass (`allMustPass`); `minCount`
  stays a number and is then a floor (PIN A2, #2).
- Q: When does a letter have audio? → A: the library's own audio state: a letter when every one of its sounds is
  recorded, a sound when a letter's use of it is, anything else when its own recording is (PIN A4; N6).
- Q: What does "longest text" count? → A: characters as a reader sees them (grapheme clusters), for every item type.
- Q: How are FTM's stones limited? → A: a separate check for words only, `maxStones`, counting the library's segments
  of the word. A word not split yet fails (PIN #5, an addition to D5).
- Q: Tags? → A: a tag filter only on word rules, with the library's own limits (NFC, at most 40 characters).
- Q: "Used by"? → A: `any`, `none` or an app id, and the app must exist when the list is saved, imported, read from a
  ZIP or dry-run. An app deleted later makes its rule match nothing, with a note, instead of failing the check.
- Q: Empty lists? → A: a game's list needs a rule; a book's may be empty and then changes nothing (N9).
- Q: A game with no list? → A: the check answers `status: "no-requirements"` with no rules, not a 404. An unknown game,
  book or language stays a 404 (finding 15).
- Q: A book's rules in the result? → A: each says whether it replaces the game's rule (`replaces`) or is added (#15).
- Q: When is an imported or uploaded file "the same"? → A: when its rules equal any saved version's, same rules in the
  same order; the note doesn't count. Nothing is saved, and the answer names that version (#13, finding 12).
- Q: How big may a ZIP's file be? → A: 1 MB unpacked and 64 kB packed; it is read before the ZIP is stored, and the
  upload's answer says what became of it (findings 1, 7, 9; PIN #21).
- Q: Which games have a list? → A: only FTM, through a built-in draft in code, used until FTM has an active version
  (PIN #1, #16).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Check a language against a game's list (Priority: P1)

A screen, or later CLT-130 and CLT-135, asks whether a language has what a game needs. The API answers per rule:
needed, matching, passing, short, status and the failing items, plus an overall status and which list was used.

**Why this priority**: it is the point of the feature; everything else feeds it.

**Independent Test**: service scenarios on a fake library and API scenarios through the HTTP app, with one saved list.

**Acceptance Scenarios**:

1. **Given** FTM's active version 1 needs 2 letters with audio (blocking) and English has 2 letters with audio,
   **When** FTM is checked in English, **Then** the status is `complete`, `engineList` is `{ revision: 1, source:
   "admin" }`, and the rule has needed 2, matching 2, passing 2, short 0.
2. **Given** a rule needs more items than pass, **When** checked, **Then** the rule is `blocking` with `short` the
   difference.
3. **Given** items without audio and audio required as blocking, **When** checked, **Then** they don't count as
   passing and are listed in `failures` with `{ type: "audioRequired", severity: "blocking", measured: null }`.
4. **Given** enough passing items and other items failing a check, **When** checked, **Then** the rule is `warnings`
   and lists those items.
5. **Given** a check with severity `warning` that an item fails, **When** checked, **Then** the item still counts as
   passing, and is listed.
6. **Given** a rule with `allMustPass`, 89 matching letters and 87 passing, **When** checked, **Then** needed is 89,
   short 2, status `blocking`. With fewer matching items than `minCount`, needed is `minCount`.
7. **Given** `maxTextLength` 8, **When** the Hindi word "पुस्तकालय" (9 code points) is checked, **Then** it passes,
   measured 5.
8. **Given** a words rule with `maxStones` 3, **When** checked, **Then** a word in 4 stones fails (measured 4), a word
   not split yet fails (measured 0), and a word in 3 stones passes.
9. **Given** a game with no list in use, **When** it is checked, **Then** the answer is 200 with `status:
   "no-requirements"`, `engineList` and `coreList` null and no rules.
10. **Given** an unknown language, **When** any game is checked, even one with no list, **Then** the answer is 404
    `Unknown language "xx"`. An unknown game is 404 `Unknown engine "nope"`.
11. **Given** FTM has no active version, **When** it is checked, **Then** its built-in draft is used (`engineList`
    `{ revision: null, source: "built-in" }`).
12. **Given** a rule "used by" an app that was deleted after the list was saved, **When** checked, **Then** that rule
    has 0 matching and the note `App "<id>" in "used by" no longer exists, so no item matches`, and the other rules
    are checked as usual.
13. **Given** several rules, **When** checked, **Then** the overall status is the worst of them (`complete` <
    `warnings` < `blocking`); a list with no rules is `complete`.

---

### User Story 2 - Admins keep versioned lists (Priority: P1)

An admin saves a game's list as a new version, sees every version, activates one, and reads the log of saves and
activations. Anyone signed in can read; only admins write.

**Why this priority**: without stored lists there is nothing to check but the built-in draft.

**Independent Test**: service scenarios on the mock repository; API scenarios for roles and status codes; repository
contract scenarios on the mock and on Postgres.

**Acceptance Scenarios**:

1. **Given** a list with no versions, **When** an admin saves it, **Then** it is version 1, active, source `admin`,
   saved by the admin's email, and checks use it.
2. **Given** version 1 is active, **When** an admin saves again, **Then** version 2 is saved, not active, and checks
   still use version 1. **When** the admin activates version 2, **Then** checks use version 2.
3. **Given** a ZIP's version 1 that nobody activated, **When** an admin saves, **Then** version 2 is saved and waits
   too: nothing is active.
4. **Given** versions 1 and 2, **When** an admin saves with `baseRevision` 1, **Then** the answer is 409
   `REQUIREMENTS_REVISION_CONFLICT` with `latestRevision` 2, and nothing is saved.
5. **Given** two saves and two activations, **When** the log is read, **Then** it reads "activated 2, saved 2,
   activated 1, saved 1", newest first.
6. **Given** version 2 is active, **When** an admin activates version 2 again, **Then** nothing is logged.
7. **Given** any of the contract's refusals (section 4: a key used twice, a tag on a non-word rule, a tag over 40
   characters, a "used by" that isn't `any`, `none` or an app id, an unknown app, a stones check on a non-word rule,
   a check used twice, an empty game list), **When** an admin saves, **Then** the answer is 400 naming the field, and
   nothing is saved. An unknown game or book is 404.
8. **Given** a user or contributor, **When** they read a list, its versions, a version or the log, or run a check,
   **Then** it works; **when** they save or activate, **Then** the answer is 403.
9. **Given** FTM with no active version, **When** its list is read, **Then** it is the built-in draft (revision null,
   source `built-in`); a game with neither is 404.

---

### User Story 3 - A book changes its game's list (Priority: P2)

Most needs are the same for every book of a game; a book may need more of something, or something else (D2).

**Why this priority**: only games with books (Curious Reader) need it, and they can use the game's list alone.

**Independent Test**: service scenarios with a game list and a book list.

**Acceptance Scenarios**:

1. **Given** the game's rules "letters needing 1, words needing 0" and the book's "letters needing 3, sounds needing
   0", **When** the book is checked, **Then** the rules are: letters replaced by the book needing 3, words from the
   game needing 0, sounds added by the book needing 0. The replacing rule says `replaces: true`, the added one
   `replaces: false`.
2. **Given** a book with no list of its own, **When** it is checked, **Then** the game's list is used and `coreList`
   is null.
3. **Given** a book's list on a game with no list, **When** it is checked, **Then** the book's rules are checked
   alone.
4. **Given** an admin saves an empty list for a book, **Then** it is saved (version 1, active) and changes nothing.
5. **Given** neither the game nor the book has a list in use, **When** the book is checked, **Then** the answer is
   `no-requirements`.
6. **Given** a book that has never been uploaded, **When** it is checked or saved, **Then** the answer is 404
   `Unknown book "<book>" for engine "<engine>"`.

---

### User Story 4 - Admins dry-run an unsaved list (Priority: P2)

Before saving, an admin checks an edited list against one language. Nothing is stored.

**Why this priority**: it makes editing safe, but saving and activating already work without it.

**Independent Test**: service and API scenarios.

**Acceptance Scenarios**:

1. **Given** FTM and English with 2 letters, **When** an admin dry-runs a list needing 3 letters, **Then** the result
   is `blocking`, `engineList` is `{ revision: null, source: "dry-run" }`, and FTM still has 0 saved versions.
2. **Given** a book, **When** an admin dry-runs a book list, **Then** the game's list in use is merged with the unsaved
   rules as the book's.
3. **Given** a refused list (section 4) or an unknown language, **When** dry-run, **Then** 400 or 404 as for a save
   and a check. A non-admin gets 403.

---

### User Story 5 - Lists from a file (Priority: P2)

An admin imports an `asset-requirements.json` by hand (D4); the same format is what the builder downloads (contract
section 7).

**Why this priority**: it carries lists between environments and from developers, but admins can type them too.

**Independent Test**: service and API scenarios.

**Acceptance Scenarios**:

1. **Given** a list with no versions, **When** an admin imports a file, **Then** it is saved as version 1 from
   `import`, active (201, `created: true`).
2. **Given** the same rules are imported again, **Then** nothing is saved (200, `created: false`), and the answer is
   the version they equal.
3. **Given** versions 1 and 2, **When** a file equal to version 1 is imported, **Then** nothing is saved and the
   answer is version 1.
4. **Given** a version without `allMustPass`, **When** a file with the same rules saying `"allMustPass": false` is
   imported, **Then** nothing is saved.
5. **Given** a file with `formatVersion` 2, or any refusal of section 4, **When** imported, **Then** 400.

---

### User Story 6 - A game or book ZIP carries its list (Priority: P3)

A developer puts `asset-requirements.json` in the engine or core ZIP. The CMS keeps it as a version that waits for an
admin, and the upload says what became of it.

**Why this priority**: lists can be made in the CMS without it; it saves typing for developers.

**Independent Test**: package scenarios on ZIP files; service scenarios for the outcomes; an upload scenario with an
object store that moves the uploaded file.

**Acceptance Scenarios**:

1. **Given** an engine ZIP for FTM whose file needs 2 letters, **When** uploaded, **Then** version 1 is saved from
   `package`, not active, the list in use is still the built-in draft, and the upload's answer says `{ outcome:
   "saved", revision: 1 }`.
2. **Given** the same file again, **Then** the answer is `{ outcome: "unchanged", revision: 1 }`. **Given** versions 1
   and 2 and a file equal to version 1, **Then** `unchanged` with revision 1, and still 2 versions.
3. **Given** a ZIP without the file, **Then** `{ outcome: "none" }`. **Given** a broken file (for example
   `formatVersion` 2, or a stones check on letters), **Then** `invalid` with a message saying where (for example
   "words only"), and nothing is saved.
4. **Given** the file at the ZIP's root or one folder down, **Then** it is found; two folders down, or another file
   name, it is not.
5. **Given** a file that unpacks to 2 MB, or a ZIP that claims 10 bytes for 100 kB stored, **Then** reading fails with
   "too large", and nothing is unpacked beyond the limits.
6. **Given** an object store that moves the uploaded file when it stores it, **When** an engine ZIP is uploaded,
   **Then** the requirements file was read while the upload was still there, and the answer carries the outcome.
7. **Given** a language pack upload, or a replayed upload, **Then** `requirements` is null.
8. **Given** a file whose rule breaks one of the library's limits, **Then** `invalid` with the matching message: `A tag
   filter is for words only`, `used more than once`, `at most 40 characters`, `an app id`. A file with no rules for a
   game is `invalid`.

### Edge Cases

- A save without `baseRevision` is not checked against the latest version (PIN).
- Two saves taking the same revision at the same moment: the second is 409 `CONFLICT`.
- A rule matching more than 200 items: the library is read page by page, 200 at a time, until every item is counted.
- Two admins activating at the same moment: the later activation wins (the log keeps both).
- An admin activates an older version: allowed; the log names the version it replaced.
- A ZIP holding the file both at the root and one folder down: the root one is used.
- A ZIP that can't be read, or a file that isn't JSON: `invalid`, with the reason; the upload is stored anyway.
- Saving a ZIP's version fails in the database: `error`, with the reason; the upload is stored anyway.
- A game uploaded for the first time with a requirements file: the file is saved once the game exists.

## Requirements *(mandatory)*

### Functional Requirements

**Lists and rules**

- **FR-001**: The system MUST keep one requirements list per game (engine), and one per book (core) of a game, each as
  numbered versions (D2, D3). A book counts once it has been uploaded.
- **FR-002**: A rule MUST have a key, a label, an item type (`grapheme`, `phoneme`, `syllable`, `word`, `sentence`), a
  filter (`tag`, `usedBy`), a minimum count, an optional "every matching item must pass" (`allMustPass`, stored only
  when true) and up to 20 checks, with the contract's limits (section 3).
- **FR-003**: The check catalogue MUST be `audioRequired`, `maxTextLength` (1 to 1000) and `maxStones` (1 to 100, word
  rules only), each with severity `blocking` or `warning`, at most one of each per rule (D5; PIN A5 for images).
- **FR-004**: The system MUST refuse, with 400 and the field's path, every case in the contract's section 4, on save,
  import, a ZIP's file and dry run.
- **FR-005**: A list MUST hold at most 100 rules, and a note of at most 2000 characters (trimmed).

**Versions and activation**

- **FR-006**: An admin's save MUST add the list's next version (highest revision plus 1, starting at 1), with source
  `admin`, the time and the admin's email. Versions MUST never change once saved.
- **FR-007**: A list's first version (revision 1, saved by an admin or imported by hand) MUST activate itself. No other
  version may activate itself, and a version from a ZIP never does (PIN A6).
- **FR-008**: A save whose `baseRevision` isn't the list's latest revision (or null when it has none) MUST be refused
  with 409 `REQUIREMENTS_REVISION_CONFLICT` and `details.latestRevision`. A save without `baseRevision` MUST be
  accepted unchecked (PIN).
- **FR-009**: When two saves take the same revision at the same moment, the second MUST get 409 `CONFLICT`.
- **FR-010**: An admin MUST be able to activate any version. Each activation MUST be logged with the version active
  before it; activating the active version again MUST change and log nothing.
- **FR-011**: Any signed-in user MUST be able to read a list's versions (newest first, with `ruleCount` and `active`),
  one version, and the log (saves and activations, newest first; at the same instant, an activation before the save it
  activates).
- **FR-012**: Saved versions and activations MUST only ever be added, never updated or deleted.
- **FR-013**: The list in use MUST be the active version; for a game with none, its built-in draft if it has one;
  otherwise there is none. `GET /{scope}` MUST return it, or 404.

**Checking**

- **FR-014**: Any signed-in user MUST be able to check a language against a game's or a book's list
  (`GET /{scope}/check?language=`).
- **FR-015**: An unknown game, book or language MUST be 404, even when there is no list. With no list in use, the
  check MUST answer 200 with `status: "no-requirements"`, both list references null and no rules.
- **FR-016**: A book's list MUST be merged on top of its game's: game rules in order, a book rule with the same key in
  that rule's place (`replaces: true`), the book's other rules after them (`replaces: false`). A book can't remove a
  rule (PIN A7). A book's list on a game with no list is checked alone.
- **FR-017**: A rule's matching items MUST be every library item of its type in the language that matches its filter,
  read page by page until all are counted.
- **FR-018**: The checks MUST work as in the contract's section 6.5: audio from the library's audio state; text length
  in characters as a reader sees them; stones as the word's segment count, where 0 (not split yet) fails.
- **FR-019**: Per rule, the system MUST report needed, matching, passing, short and status as in the contract's
  section 6.6 and 6.7, and every matching item that fails any check, with each failed check's type, severity and
  measured value. The overall status MUST be the worst rule status; a list with no rules is `complete`.
- **FR-020**: A rule whose "used by" app no longer exists MUST match nothing and carry a note saying so, without
  failing the check.
- **FR-021**: The result MUST say which lists were used (`engineList`, `coreList`: revision and source) and, per rule,
  its origin (`engine` or `core`) and whether it replaces a game rule.
- **FR-022**: Word segments MUST be read once per check, and only when a rule has a stones check.

**Dry run**

- **FR-023**: An admin MUST be able to check an unsaved list without storing anything: for a game, the unsaved rules
  replace its list; for a book, the game's list in use is merged with the unsaved rules as the book's. The refusals of
  FR-004 apply.

**Files**

- **FR-024**: The requirements file MUST be `{ formatVersion: 1, note?, rules }` (contract section 7; PIN D10, A12).
- **FR-025**: An admin MUST be able to import a file by hand. When its rules equal those of any saved version of the
  list, nothing is saved and the answer (200, `created: false`) is that version; otherwise it is saved with source
  `import` (201, `created: true`).
- **FR-026**: "Equal" MUST mean the same rules in the same order, compared as JSON; the note doesn't count, and a
  left-out `allMustPass` equals `false` (PIN #13).

**A file in a ZIP**

- **FR-027**: An engine or core upload MUST look for `asset-requirements.json` at the ZIP's root or one folder down,
  and use the shallowest. Language packs MUST NOT be read.
- **FR-028**: The file MUST be read before the ZIP is stored, and only that entry unpacked.
- **FR-029**: The file MUST be refused as too large when the ZIP says it unpacks to more than 1 MB or takes more than
  64 kB packed, or when more than 1 MB comes out (PIN #21).
- **FR-030**: Once the upload is recorded, the file MUST be checked as in FR-004 and compared as in FR-025; a new one
  is saved with source `package` and never activates itself. The game's list takes an engine ZIP's file, the book's
  list a core ZIP's.
- **FR-031**: The upload MUST NOT fail because of the file. Its answer MUST carry `requirements` (contract section 8):
  `none`, `saved` or `unchanged` with the revision, `invalid` or `error` with the reason (for a file that doesn't fit
  the format, up to three problems, each with where it is); null for a language pack or a replay. `invalid` and
  `error` MUST be logged as warnings.

**The built-in draft, storage, access, docs**

- **FR-032**: Admins MUST be the only role that can save, activate, dry-run and import (403 otherwise); any signed-in
  user can read and check.
- **FR-033**: FTM MUST have a built-in draft in code, used until it has an active version: letters at least 32, every
  letter must pass, audio blocking; words tagged `ftm`, at least 180, audio blocking, at most 8 stones as a warning.
  Its note says the numbers are examples (PIN #1, #16).
- **FR-034**: Versions and activations MUST be stored in two tables added by one migration, with a down file whose
  guards protect both tables; `core_slug` is `''` for a game's list; a revision is unique per game and book; no
  foreign keys (as in the rest of the API).
- **FR-035**: `docs/openapi.yaml` MUST document every route of the contract's section 2 (tag `requirements`, with the
  roles) and `UploadResult.requirements`.

### Key Entities

- **Requirement version**: one saved state of a game's or a book's list: game, book (or none), revision, note, rules,
  source (`admin`, `import`, `package`), when and by whom. Never changed.
- **Activation**: from this moment, this version of this list is the active one; records the version it replaced,
  when and by whom. Never changed.
- **Rule**, **check** (validation), **filter**: what a list asks of a language (contract section 3).
- **Check result** and **checked rule**: the answer for one language (contract section 3).
- **Requirements notice**: what became of a ZIP's requirements file (contract section 8).
- **Built-in draft**: FTM's list in code.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every acceptance scenario above maps to a passing Gherkin scenario; `npm run typecheck`, `npm run lint`
  and `npm test` pass at every task commit, and `npm run test:db` passes on the branch.
- **SC-002**: A game with no list never reads as complete or as an error: 100% of checks on a known game and language
  without a list answer `no-requirements`.
- **SC-003**: Re-uploading builds whose requirements equal any earlier version adds 0 versions.
- **SC-004**: No requirements file larger than 1 MB, or 64 kB packed, is ever unpacked.
- **SC-005**: For FTM and FTM's English content (89 letters, 80 words), one check answers with every rule's counts and
  failing items, as it did on the dev database on 2026-11-17.

## Assumptions

- The library feature lists items by language, type, tag and "used by", with each item's audio state, through a port
  wired in `app.ts`; phonics gives each word's segments. The code uses both as they are.
- The engines feature says whether a game and a book exist; the apps feature whether an app exists.
- An upload stays in its temporary file until the object store stores it.
- What the code leaves for later (plan.md, "Known limitations") is not a requirement of this spec.
