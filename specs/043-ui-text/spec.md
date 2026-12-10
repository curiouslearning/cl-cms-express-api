# Feature Specification: UI text in the language library

**Feature Branch**: `issue-43` (from `origin/main` at `26051ef`)

**Created**: 2026-12-10

**Status**: Ready (clarified; written after the code, from it; see [plan.md](plan.md#complexity-tracking))

**Input**: Git Issue #43 "F4 · UI text in the language library" and the work brief written from it on 2026-12-09.
Jira CLT-124 is probably the same feature; it was read as background only.

**Issue**: #43 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: new R-47, R-48, R-49; changed R-05, R-09, R-13, R-14, R-15, R-38. R-28 and R-31 are kept
as they are: UI text never enters them.

**Scope**: ONE spec per repository. This one covers `cl-cms-express-api`: storage, routes, rules and MCP tools.
`cl-cms-react-app` has its own `specs/043-ui-text/` for the UI text page. The parent app (`cl_parents_app_expo`) does
not change.

## Overview

The parent app shows its own words (buttons, titles, messages) from one JSON file per language. Today only its
English file (`en.json`, 139 strings at `9c9c268`, 19 of them with `{placeholders}`) is complete, and translations are
made outside any tool. This feature puts the app's UI text in the CMS language library: an editor imports the English
file, translators (people in the CMS, or Claude through MCP as drafts) write each language's translations, an editor
signed in to the CMS approves them, an audit shows what each language still needs, and anyone signed in downloads a
language's file for the app, with the English wherever a translation is not approved and up to date.

## Words used in this spec

- **UI text**: one string of the parent app's interface in one language, under the app's key (for example
  `common.tryAgain`).
- **English (the source)**: the language `en`. Its strings come from the app's English file; every other language
  translates them.
- **Translation**: a UI text in any language other than English. It records the English it was made from.
- **State** of a translation: **draft** (written or reworded, not approved), **approved** (an editor approved it and
  the English has not changed since), **out of date** (the English changed after the translation was written or
  approved). A key with no translation in a language is **missing** there.
- **The app's file**: what the parent app bundles for a language, a flat JSON object of keys and texts.

## Clarifications

### Bernhard's decisions (2026-12-09 and 2026-12-10)

- **The approved mark** (2026-12-09): a translation is a draft until an editor approves it, because `main` has no
  review step to reuse. Approval needs someone signed in to the CMS; a token (Claude's included) cannot approve.
- **Every build choice below stands** ("All stand", 2026-12-10). They were defaults set while building, piece by piece.

### Session 2026-12-09 to 2026-12-10 (the build choices, confirmed)

- Q: Which language is the source? → A: English, `en`, the template language the API already names.
- Q: Where does UI text live in the web app? → A: Its own page, "UI text", with an Audit tab; no new tab on Library.
- Q: A re-import that lacks a string the CMS has? → A: It is listed in the preview and kept; nothing is deleted
  automatically.
- Q: A translation that loses a `{placeholder}`, or adds one the English doesn't have? → A: Refused, with a message
  naming it (a typo would show in the app as `{nmae}`).
- Q: The download's file name? → A: `<language code>.json` (for example `fr.json`). The app's own files use names like
  `french.json`; whoever adds the file to the app names it there. Flagged and accepted.
- Q: The order of the keys? → A: As in the imported English file, so developers see a small diff.
- Q: Who can download? → A: Anyone signed in. Not public, and not part of Publish.
- Q: Which languages does the audit cover? → A: Every language except English and retired ones.
- Q: A UI text without a recording? → A: Recordings are optional; one without is never counted as missing audio.
- Q: A translation identical to the English? → A: Allowed. Missing means there is no translation.
- Q: Spaces at the start or end of a text? → A: Kept, for UI text only (`parent.ofGoalMin` starts with a space).
- Q: Can an editor approve their own translation? → A: Yes. Flagged (it is less of a review) and accepted.
- Q: Is UI text in library snapshots? → A: Yes, like every other type.
- Q: Deleting an English string that has translations? → A: Refused, naming how many; delete the translations first.
- Q: What may a key and a text be? → A: Key: letters, digits, `_` and `-` in dot-separated parts, up to 200
  characters. Text: 1 to 1,000 characters, not blank.
- Q: What does approval record? → A: The approver's email and the time, like the other `*_by` columns.
- Q: Approving an out-of-date translation as is, when the English's placeholders changed? → A: Refused, with the
  placeholder message.
- Q: Saving a translation without changing its text? → A: Changes nothing; an out-of-date one stays out of date.
- Q: Exporting when there is no English UI text? → A: Refused (409), so an empty `{}` never replaces the app's file.
- Q: Does approving count as an update? → A: No: the update time and the library registry stay.
- Q: English through the MCP bulk write? → A: Refused: English comes from the app's file, imported with its preview.
  One English string through `library_create_asset` works, as on the page.
- Q: What does Claude's drafting read list? → A: Missing and out-of-date strings; drafts too only when asked.
- Q: Recordings through MCP? → A: Allowed, as on the page.
- Q: Strings the app splits at commas (`parent.dayInitials`, `M,T,W,T,F,S,S`)? → A: The drafting read tells Claude to
  keep the number of parts; saving does not check it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Import the app's English strings (Priority: P1)

An editor imports the parent app's English file into the CMS, sees first what it would add and change, and later
imports a newer file the same way.

**Why this priority**: every other story starts from the English strings.

**Independent Test**: preview and import a file through `/api/ui-texts/import/preview` and `/api/ui-texts/import`, then
list `en`; a second file adds, changes and reorders.

**Acceptance Scenarios**:

1. **Given** no UI text, **When** an editor previews a file of strings, **Then** every string is listed as new and
   nothing is written.
2. **Given** the preview, **When** the editor imports the file, **Then** the strings are stored in the file's order,
   spaces at their ends kept, each with a library key made from its app key.
3. **Given** imported strings, **When** a newer file adds one string, changes one and leaves one out, **Then** the
   preview and the import list each; the left-out string is kept and follows the file's strings.
4. **Given** imported strings, **When** the same file is imported again, **Then** nothing changes.
5. **Given** a file that is not a flat object of keys and texts (or has a bad key, a blank text, or too many strings),
   **When** it is previewed or imported, **Then** the answer is 400 and nothing is written.

### User Story 2 - Translate a string (Priority: P1)

An editor writes a language's translation of an English string, keeping its placeholders, and can add a recording.

**Why this priority**: translations are what the feature exists for.

**Independent Test**: create, read, update and delete translations through `/api/ui-texts`.

**Acceptance Scenarios**:

1. **Given** an English string, **When** an editor saves its French translation, **Then** it is stored as a draft and
   records the English it was made from.
2. **Given** a key with no English string, **When** a translation is saved, **Then** the answer is 400.
3. **Given** the English `{count} days`, **When** a translation drops `{count}` or adds `{cnt}`, **Then** the answer is
   400 naming the placeholder.
4. **Given** a key that already has a French text, **When** a second one is created, **Then** the answer is 409; the
   same text under another key is fine.
5. **Given** an English string with translations, **When** it is deleted, **Then** the answer is 409 naming how many,
   until they are deleted.
6. **Given** a translation, **When** a recording is uploaded, **Then** it is served to signed-in staff; deleting the
   translation removes it.

### User Story 3 - Approve translations (Priority: P1)

An editor signed in to the CMS approves translations. A translation reworded later, or whose English changed, needs
approving again.

**Why this priority**: only approved translations reach the app's file.

**Independent Test**: approve through `POST /api/ui-texts/{id}/approval` with a session and with a token; change the
English by importing a file.

**Acceptance Scenarios**:

1. **Given** a draft, **When** an editor approves it from a session, **Then** it is approved with their email and the
   time, and its update time does not change.
2. **Given** an approved translation, **When** its text is reworded, **Then** it is a draft again; **When** it is saved
   with the same text, **Then** nothing changes.
3. **Given** an approved translation, **When** the import changes its English, **Then** it is out of date; it becomes a
   draft when reworded, or approved again when approved as is.
4. **Given** an out-of-date translation whose English gained a placeholder, **When** it is approved as is, **Then**
   the answer is 400 with the placeholder message.
5. **Given** a bearer token (an MCP token), **When** it calls the approval route, **Then** the answer is 403; a
   contributor gets 403; approving an English string is 400.

### User Story 4 - See what each language needs (Priority: P2)

Staff see, for every language being translated, how many strings are missing, draft, out of date and approved.

**Why this priority**: it steers the translation work but changes nothing.

**Independent Test**: `GET /api/ui-texts/audit` with several languages in several states.

**Acceptance Scenarios**:

1. **Given** English, French (some states), a draft language and a retired one, **When** the audit is read, **Then**
   it lists French and the draft language, not English or the retired one, in code order, with counts and the keys
   that need work in English order.

### User Story 5 - Download a language's file for the app (Priority: P2)

Anyone signed in downloads a language's file, ready to add to the app.

**Why this priority**: it is how the work reaches the app, by a developer adding the file.

**Independent Test**: `GET /api/ui-texts/export?language=fr` and `?language=en`.

**Acceptance Scenarios**:

1. **Given** French with approved, draft, out-of-date and missing strings, **When** its file is downloaded, **Then**
   `fr.json` holds every English key in English order, the French where approved and up to date, the English
   elsewhere.
2. **Given** English, **When** its file is downloaded, **Then** it gives back what was imported, spaces kept.
3. **Given** an unknown language, **Then** 400; **given** no English UI text yet, **Then** 409.

### User Story 6 - Claude drafts translations through MCP (Priority: P3)

Claude, with an edit token, reads what a language needs and writes drafts, one by one or in one bulk write; a person
approves them in the CMS.

**Why this priority**: it speeds up translating, and depends on Stories 1 to 3.

**Independent Test**: `library_list_ui_text_to_translate`, `library_create_asset` / `library_update_asset` with
`ui_text`, `library_upsert_assets` dry run and apply.

**Acceptance Scenarios**:

1. **Given** French with missing, draft and out-of-date strings, **When** Claude reads what French needs, **Then** it
   gets the missing and out-of-date strings with their English, in English order (drafts only when asked), and a note
   on strings the app splits at commas.
2. **Given** Claude writes or rewords a translation, **Then** it is a draft.
3. **Given** a bulk write with a key without English, a lost placeholder, or a second text for a key, **Then** the dry
   run shows each as a conflict, and the apply is refused while any remains (409, nothing written); once they are
   gone, the apply writes drafts.
4. **Given** a bulk write for English, **Then** it is refused; English comes from the app's file.
5. **Given** any MCP token, **Then** no tool approves.

### Edge Cases

- A text with a space at its start or end (`" of {goal} minutes"`) keeps it everywhere: storage, list, export.
- The same English text under several keys is fine; keys are unique, texts are not (11 of the app's English texts
  stand under more than one key: "Cancel" is both `common.cancel` and `children.cancel`).
- A deleted UI text's library key stays retired: a string created again under the same app key gets `-2`.
- Keys that look like numbers stay in the English order in the export.
- A language that has UI text cannot be deleted (409, retire it instead).
- Two imports at once never interleave; one that loses the race gets 409 and is previewed again.
- A string the app splits at commas is saved even if the parts don't match; only the drafting read warns.

## Requirements *(mandatory)*

### Functional Requirements

**Importing the English (R-47)**

- **FR-001**: English (`en`) MUST be the source of UI text. Its strings come from the app's English file, sent as
  `{ "strings": { "<key>": "<text>", ... } }`. The language `en` must exist (400 otherwise).
- **FR-002**: `POST /api/ui-texts/import/preview` MUST report, without writing, the file's total, the strings it adds
  (key, text), changes (key, from, to), leaves unchanged (a count), and the strings in the CMS that the file lacks
  (key, text).
- **FR-003**: `POST /api/ui-texts/import` MUST apply the same plan in one all-or-nothing unit: add new strings, update
  changed ones, and order the English as the file does. A string that only moves gets no new update time and no
  registry write. Strings the file lacks are kept and follow the file's, in their earlier order.
- **FR-004**: The file MUST be a non-empty flat object of at most 2,000 strings. A key is dot-separated parts of
  letters, digits, `_` and `-`, up to 200 characters. A text is NFC-normalized, 1 to 1,000 characters, not blank, and
  otherwise kept exactly, spaces at its ends included. Anything else is 400, with nothing written. Keys that look
  like whole numbers (`2`) come first once the file is read as JSON, so they don't keep the file's order.
- **FR-005**: Imports MUST run one at a time (under the English language's lock). An import that meets a conflicting
  write MUST be undone whole and answered 409, asking to preview the file again.

**Strings and translations (R-47)**

- **FR-006**: A UI text is one app key in one language; the key is unique per language, texts may repeat.
- **FR-007**: Every UI text MUST have a library registry row and a stable key
  `<language>.ui_text.<app key with dots as dashes, lower case>`, cut to 60 characters, that is never reused (a key
  already used gets `-2`).
- **FR-008**: An editor MAY add one English string by hand; it goes after the others.
- **FR-009**: A translation MUST have the English string of its key (400 otherwise) and MUST record the English it was
  made from.
- **FR-010**: A translation MUST keep every `{placeholder}` of the English and add none (400, naming them). It MAY be
  identical to the English.
- **FR-011**: The language and the key of a UI text MUST NOT change. Saving the same text MUST change nothing.
- **FR-012**: An English string with translations MUST NOT be deleted (409, naming how many).
- **FR-013**: A UI text MAY have one recording: the library's audio types, at most 5 MB, stored at
  `ui-texts/<id>/audio.<ext>` and served to signed-in staff. Deleting the UI text removes it. A UI text without a
  recording MUST NOT count as missing audio.
- **FR-014**: Lists MUST follow the English file's order.

**Review and audit (R-48)**

- **FR-015**: A new or reworded translation MUST be a draft, whoever writes it.
- **FR-016**: `POST /api/ui-texts/{id}/approval` MUST let an editor (admin or user) in a signed-in session approve a
  translation as it is, recording their email, the time, and the English it now matches. A bearer token MUST get
  403. An editor MAY approve their own translation. English MUST NOT be approved (400).
- **FR-017**: Approving MUST NOT change the update time or the library registry row.
- **FR-018**: A translation MUST be out of date while its English differs from the English it was made from or
  approved against; that state wins over approved.
- **FR-019**: Approving as is MUST be refused (400) when the translation no longer keeps the English's placeholders.
- **FR-020**: Each UI text read MUST carry its `state` (`draft`, `outOfDate`, `approved`; null for English),
  `sourceText`, `approvedAt` and `approvedBy`.
- **FR-021**: `GET /api/ui-texts/audit` MUST give the English total and, for each language except English and retired
  ones, in code order: the counts of missing, draft, out-of-date and approved strings, and the keys that are missing,
  draft and out of date, in English order.

**The app's file (R-49)**

- **FR-022**: `GET /api/ui-texts/export?language=<code>` MUST return the file `<code>.json` as a download: every
  English key in English order, with the language's text where its translation is approved and up to date, and the
  English otherwise. It is written like the app's files (two-space indent, a final newline) and keeps the English
  order even for keys that look like numbers.
- **FR-023**: The export MUST be refused for an unknown language (400) and while there is no English UI text (409).
- **FR-024**: The export MUST NOT be public or part of Publish.

**Claude through MCP (R-38, R-15)**

- **FR-025**: A read tool `library_list_ui_text_to_translate { language, states? }` MUST give a language's counts and,
  in English order, each string in the asked states (default missing and out of date) with its English, its current
  translation and the English it was written for, a note when the app splits the English at commas, and the rules
  for writing a translation. It writes nothing. English and unknown languages are `VALIDATION`.
- **FR-026**: The library tools that create, update, delete, read and record assets MUST take `ui_text`
  (`uiKey`, `text`) through the same service rules as REST.
- **FR-027**: `library_upsert_assets` MUST match UI text by `uiKey`, show a key without English or with other
  placeholders as a conflict in its dry run, write new and reworded translations as drafts made from the English as it
  is at the apply, and refuse English (`VALIDATION`).
- **FR-028**: No MCP tool may approve UI text: approval is for a signed-in session only (FR-016).

**The rest of the library (R-13, R-14, R-09)**

- **FR-029**: UI text MUST be a library type, `ui_text`: in the asset list, the summary (its `missingAudio` always 0),
  the asset detail and snapshots with their counts.
- **FR-030**: A language with UI text MUST NOT be deleted (R-09's 409).
- **FR-031**: UI text MUST NOT reach games: the published language file and its asset set (R-28, R-31) and game
  requirement rules keep only grapheme, phoneme, syllable, word and sentence. A requirement rule for `ui_text` is 400.

**Access (R-02, R-05)**

- **FR-032**: Reading UI text (list, item, usages, recording, audit, export) MUST need a signed-in user of any role.
  Importing, previewing, creating, changing, deleting and recordings MUST need an editor. Approving MUST need an
  editor's signed-in session.

**Data (R-44)**

- **FR-033**: Migration `0033_ui_texts` MUST add the `ui_texts` table and nothing else. Its rollback drops it, needs
  `--allow-data-loss` once UI text exists, and leaves the `ui_text` registry rows, to be deleted by hand (the down file
  says how).
- **FR-034**: `db:reset` MUST clear UI text recordings from a local store, as it does for syllables and sentences.

### Key Entities

- **UI text** (`ui_texts`): id (also its registry id), language, app key, text, position (English only), the English
  it was made from (translations only), approval time and approver (translations only), recording key, type, size and
  fingerprint, created and updated times. Unique by language and app key.
- **Registry row** (`library_assets`, type `ui_text`): the stable key and fingerprints, as for every library asset.
- **Import report**: total, added, changed, unchanged, not in the file, applied.
- **Audit**: source language, English total, and per language its counts and keys that need work.
- **Export file**: a file name and its text.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The app's English file (139 strings) imports in one preview and one import, in the file's order, with
  `parent.ofGoalMin`'s leading space kept.
- **SC-002**: A language's file holds all 139 English keys in the English order, and its own text only where
  approved and up to date.
- **SC-003**: Claude drafts a whole language in one dry run and one apply, with every string saved as a draft (tried
  on 2026-12-10: 138 French strings, 137 created and 1 changed, 0 conflicts), and its token cannot approve (403).
- **SC-004**: No UI text appears in a published file, a language asset set or a requirements check.
- **SC-005**: typecheck, lint, `test:coverage` and `test:db` pass at every task commit.

## Assumptions

- The parent app keeps loading one bundled JSON file per language, keys and texts, `{name}` placeholders replaced at
  run time. A downloaded file reaches phones only when a developer adds it to the app and the app is released.
- Only the app's English file is imported; its six other files are not.
- The language `en` exists wherever UI text is used.
- The API and the web app are deployed together: a web app older than this change refuses an asset type it doesn't
  know, so its "Take snapshot" would fail against this API once a language has UI text.
- Only the English file is imported because the app's six other files are not what they seem: each has all 139 keys,
  but many still hold English (French 105 of 139), so importing them would make the audit say nothing is missing.
- The app's own test (`i18n.test.ts`) fails when a file misses a key or has an empty one, so the export holds every key,
  with the English wherever a translation is not ready, which is also what those files hold today.

## Out of scope

- Any change to the parent app.
- A general review step for other library types.
- AI inside the CMS (Claude works through MCP only).
- FTM feedback sounds.
- Published files, v2, Publish and requirements: unchanged except that UI text is kept out of them.
- UI text counts on the Languages page, and copying UI text when a language is seeded from the template.
- Importing the app's six other files.

## Decisions

- UI text has its own table and the shared library registry, so keys, snapshots, usages and recordings work as for
  the other types, and the game types are named apart (`GAME_ASSET_TYPES`) so UI text cannot leak into game files.
- The MCP bulk write calls the UI text rules itself (it writes in batches, not through the service), so a translation
  written in bulk is checked and marked like one written on the page.
