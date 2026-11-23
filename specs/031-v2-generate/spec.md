# Feature Specification: Generate the v2 files (pure function)

**Feature Branch**: `feature/031-v2-generate`

**Created**: 2026-11-20 (review fixes applied 2026-11-20: TL, PM, architect)

**Status**: Draft, waiting for Miguel's review. Q1 to Q4 are resolved by the TL; Q5 is an open product question for
Miguel that does not block this ticket.

**Jira**: [CLT-207](https://curiouslearning.atlassian.net/browse/CLT-207) (T6 of the manifest v2 plan, epic
[CLT-198](https://curiouslearning.atlassian.net/browse/CLT-198))

**Input**: CLT-207 "[CMS] Manifest v2 · API · Generate the v2 files (pure function)". Builds on
[CLT-202](https://curiouslearning.atlassian.net/browse/CLT-202) (spec 026: v2 format, types, validator and path rules)
and [CLT-206](https://curiouslearning.atlassian.net/browse/CLT-206) (spec 029: a language's app list). Both are merged.
The next ticket, [CLT-209](https://curiouslearning.atlassian.net/browse/CLT-209) (T7), publishes: it reads the CMS,
calls this function, writes the files to the bucket and records revisions.

## Overview

In manifest v2 a language **is** the manifest (agreed design). Devices read the index (which languages are published)
and one language file per language (the apps of that language), both defined by spec 026.

This feature adds **one pure function** that turns a snapshot of CMS data (the languages, each with its app list from
spec 029, the next revision number and the publish time) into the exact set of v2 files to publish: a map from bucket
path to JSON text. It reads nothing, writes nothing, has no clock and no network. Publish (T7), preview (T19) and tests
call the same function, so they always produce the same bytes.

The function decides only two things itself: **which languages are published** (an `active` language with at least one
visible app, decision D5) and **how CMS fields map to v2 fields**. Everything about apps (which apps, which packs, which
URL, which title, which order, what keeps an app off devices) was already decided by the spec 029 builder: the
generator publishes exactly the apps it marks visible, in the order it gives, and adds no rule of its own.

**Result for learners**: the app's language list shows only languages that have at least one playable app, and each
language shows exactly the apps editors switched on, in the editors' order, with their titles.

## Words used in this spec

- **Snapshot**: the plain data the function receives: the next revision, the publish time and a list of languages,
  each with its fields and its app list.
- **App list**: the spec 029 builder's result for one language: every app with its state, title, order, packs, icon,
  engine settings (incl. the filled game URL), problems and whether it is visible.
- **Visible app**: an app the builder marks visible (state `on` and no problems).
- **Not visible app**: an app the builder does not mark visible: it is **blocked** (it has at least one problem, as
  spec 029 defines it: missing runtime, invalid engine settings, missing book pack, missing icon, pack not ready) or
  **switched off** (state `off` or `removed`).
- **Publishable language**: a language whose status is `active` and whose app list has at least one visible app [D5].
- **Two-tier / three-tier app**: an app without a book (engine + language packs) / a book app (engine + book + language
  packs), as in spec 026 and 029.
- **v2 files**: the index and one language file per publishable language. Pack manifests are written at upload
  (spec 028) and are not part of this output.

## Clarifications

### Facts checked in the code (2026-11-20; details and code references in research.md R0)

- The game URL is already filled by the spec 029 builder from the engine's URL template; the generator uses it as it
  is.
- A value that would need URL-encoding can never be published: the v2 format only accepts lowercase slugs for the
  language code, engine and book, and the path and app-id rules refuse anything else.
- "Blocked", "switched off" and "three-tier" apps can be told apart in the spec 029 output (problems; state; a book
  and three packs).
- Title and order overrides are already applied by the builder; the generator keeps its title and order.
- The language file format has a revision but no publish time; only the index has a publish time.
- An empty native name cannot be created or saved through the CMS (create falls back to the display name; an update
  ignores an empty value). It can only come from legacy rows or rows written straight to the database.
- The index's language order (by English name, then code) is checked by the format's validator.

### Questions resolved by the TL (2026-11-20)

- **Q1. Where does the function live?** **Resolved: a new feature folder `src/features/v2-publish/`, holding only the
  generator now; T7 (CLT-209) adds its publish code to the same folder.**
- **Q2. AC8 "All files share the same `revision` and `publishedAt`".** **Resolved: no format change. The index
  carries `revision` and `publishedAt`; every language file carries the same `revision`. AC8 is reworded on the ticket
  to "All files share the same `revision`; `index.json` carries `publishedAt`".**
- **Q3. AC9 "URL-encoded".** **Resolved: no encoding step is needed. The format only accepts lowercase slugs for the
  language code, engine and book, and the path and app-id rules throw on anything else, so a value that would need
  encoding can never be published. The generator uses the builder's URL unchanged; AC9 gets the note "(slugs need no
  encoding)".**
- **Q4. An `active` language with an empty native name** (legacy or directly written rows only). **Resolved: throw,
  as AC6 says, naming the index and `/languages/<i>/nativeName`; no fallback and no follow-up ticket.**

### Open product question for Miguel (does not block this ticket)

- **Q5. Language order on devices.** *Resolved by CLT-264 (spec 033): the index is now sorted alphabetically, ignoring
  case and accents. The original question follows.* The index is sorted by English name, then code, comparing
  characters by code unit, so case and accents change the order (for example "isiZulu" sorts after every name that starts with a capital
  letter). Does the Expo app re-sort the language list? If not, the follow-up is the editor-set language order already
  planned in spec 026 (an optional field, no new format version).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The files to publish come from one function (Priority: P1)

As the publisher (T7) and the preview (T19), I want to hand a snapshot of CMS data to one function and get back the
exact files to write, so that what is previewed, tested and published is the same.

**Why this priority**: It is the ticket. Without it T7 cannot publish.

**Independent Test**: call the function with a snapshot built in the test (languages and app lists as plain data) and
check the returned map: its paths and each file's parsed content.

**Acceptance Scenarios**:

1. **Given** an `active` language with 2 visible apps, **When** the files are generated, **Then** the index lists the
   language with `appCount: 2`, and its language file holds those 2 apps in the app list's order (AC2).
2. **Given** an `active` language whose app list has no visible app (an empty list, or only not visible apps), **When**
   the files are generated, **Then** the language is not in the index and there is no file for it (AC3, D5).
3. **Given** a `draft` language and a `retired` language, each with visible apps, **When** the files are generated,
   **Then** neither is in the index and neither has a file (AC4, D5).
4. **Given** no publishable language (none at all, or none `active` with a visible app), **When** the files are
   generated, **Then** the output is only the index, with an empty `languages` list (AC5). Refusing to publish it is
   T7's job.
5. **Given** a language with one visible app and three not visible apps (one blocked by a problem, one switched `off`,
   one `removed`), **When** the files are generated, **Then** only the visible app is in the language file and
   `appCount` counts only it (AC11 "blocked app").
6. **Given** an `active` language with direction `rtl` and script `Arabic`, **When** the files are generated, **Then**
   its index entry has `direction: "rtl"` and `script: "Arabic"` (AC11 "RTL language").
7. **Given** a language's display name, native name, English name, script and direction, **When** the files are
   generated, **Then** its index entry has `name`, `nativeName`, `englishName`, `script`, `direction` with those
   values, and `code` = the language code.
8. **Given** a visible three-tier app (book `my-family`), **When** the files are generated, **Then** its entry has
   `id: "crwp:my-family::<lang>"`, `engine: "crwp"`, `book: "my-family"` and `packs` with the kinds engine, core,
   lang in that order, each with `kind`, `id`, `size` only (AC11 "three-tier app").
9. **Given** a visible app whose app-list title is not its default title, **When** the files are generated, **Then**
   its `title` is the app-list title (pass-through; the real override is US1.15).
10. **Given** visible apps whose app-list order is not alphabetical, **When** the files are generated, **Then** the
    language file keeps the app-list order (pass-through; the real override is US1.15).
11. **Given** an engine URL template with `{book}` and `{lang}`, **When** the files are generated, **Then** the app's
    `url` is the template with both filled (`...?book=my-family&lang=spanish`) and contains no `{` or `}` (AC9).
12. **Given** any snapshot, **When** the files are generated, **Then** every icon `path` is `static/icons/<id>.png`,
    every pack is `{ kind, id, size }`, and no file contains a bucket URL (AC10).
13. **Given** revision 7 and publish time `2026-11-20T09:30:00.000Z`, **When** the files are generated, **Then** the
    index has `revision: 7` and that `publishedAt`, every language file has `revision: 7`, and every file has
    `schemaVersion: 2` (AC8, Q2).
14. **Given** several publishable languages in any order, **When** the files are generated, **Then** the index lists
    them by English name, then code.
15. **Given** an app list built by the real spec 029 builder, with an editor title override on one app and a saved
    order that puts it first, **When** the files are generated, **Then** the language file has that title and that
    order, and it passes the format's validator (AC11 "title override" and "order override").
16. **Given** a snapshot language entry, **When** asked whether it is publishable, **Then** the answer is the same
    rule the generator uses (status `active` and at least one visible app), so T7 can report the live state without a
    second rule.

---

### User Story 2 - The function never returns an invalid file (Priority: P1)

As the publisher, I want the function to refuse to produce a file that breaks the v2 format, and to tell me which file
and which field, so a bad file never reaches devices.

**Why this priority**: Devices trust these files; a bad one breaks every device of that language.

**Independent Test**: give snapshots that produce an invalid file, and check the thrown error names the file path and
the field.

**Acceptance Scenarios**:

1. **Given** an `active` language with visible apps and an empty native name (a legacy row), **When** the files are
   generated, **Then** it throws an error naming the index and `/languages/0/nativeName` (AC6, Q4).
2. **Given** a snapshot with no publishable language and a revision of 0, or a publish time that is not ISO 8601 UTC
   (`2026-11-20T09:30:00+02:00`), or a day the month does not have (`2026-02-30T09:30:00.000Z`), **When** the files
   are generated, **Then** it throws naming the index and the field (`/revision`, `/publishedAt`) (AC6).
3. **Given** a snapshot with one publishable language and a revision of 0, **When** the files are generated, **Then**
   it throws naming that language file and `/revision` (language files are checked first).
4. **Given** a visible app whose data breaks the language file format (e.g. an empty title), **When** the files are
   generated, **Then** it throws naming the language file and the field (`/apps/0/title`) (AC6).
5. **Given** an app marked visible that lacks something a v2 app needs (engine settings, URL, user type, icon, a pack
   size), which the spec 029 builder never produces, **When** the files are generated, **Then** it throws naming the
   language file and the app (it never writes a partial app).
6. **Given** a snapshot with a language code that is not a slug, a language code that differs from its app list's
   language, or a code listed twice, **When** the files are generated, **Then** it throws naming the code (a broken
   snapshot, not a publishable one).
7. **Given** several invalid files, **When** the files are generated, **Then** the error names the first failing file
   in output order (language files in index order, then the index).
8. **Given** any call, valid or not, **When** it returns or throws, **Then** the input snapshot is unchanged.
9. **Given** the error, **When** read by T7, **Then** it exposes the file path and the list of issues (field path and
   message) as data, not only as text.

---

### User Story 3 - Same input, same bytes (Priority: P1)

As the publisher and the preview, I want the same snapshot always to give byte-identical files.

**Why this priority**: same snapshot → same bytes, so preview equals publish.

**Independent Test**: generate twice, and from shuffled copies of the snapshot, and compare the texts.

**Acceptance Scenarios**:

1. **Given** the same snapshot, **When** the files are generated twice, **Then** both maps have the same paths in the
   same order and byte-identical texts (AC7).
2. **Given** the snapshot's languages in a different order, **When** the files are generated, **Then** the output is
   byte-identical to the first (AC7).
3. **Given** a snapshot that describes the checked-in spec 026 examples (Arabic: one two-tier app; Spanish: a two-tier
   app and a three-tier book app; revision 42), **When** the files are generated, **Then** each file equals the
   compact form of its example byte for byte, so the key order is the example's (AC7, golden test).
4. **Given** the output, **When** inspected, **Then** each text is compact JSON (no indentation, no trailing newline).

### Edge Cases

- A language with visible apps but status `draft` or `retired`: not published (D5).
- An `active` language with no language packs: its app list is empty, so it is not published.
- An app list with only switched-off (`off` / `removed`) or blocked apps: the language is not published.
- Two languages with the same English name: ordered by code.
- A publish with no publishable language: only the index, `languages: []` (T7 refuses it).
- Revision and publish time are taken as given; the function does not check that the revision is "next" (T7 owns
  revisions).
- Empty display name, English name or native name (legacy or directly written rows only; the CMS does not save them):
  the format refuses them, so the function throws naming the field (Q4).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (AC1): The function takes only plain data: the revision, the publish time (an ISO 8601 UTC string) and a
  list of languages, each with the language fields it needs (code, status, display name, native name, English name,
  script, direction) and that language's spec 029 app list. It returns a map from bucket path to JSON text. It reads
  no repository, clock, environment or network, and does not change its input.
- **FR-002** (AC3, AC4, D5): A language is published only when its status is `active` and at least one of its apps is
  visible. Other languages get no file and no index entry. The same rule is offered on its own
  (`isPublishableLanguage`).
- **FR-003** (AC2): A published language's file holds exactly its visible apps, in the app list's order; its index
  entry has `appCount` = that number of apps.
- **FR-004**: Language fields map as code → `code`, display name → `name`, native name → `nativeName`, English name →
  `englishName`, script → `script`, direction → `direction`.
- **FR-005** (AC9, AC10): App fields map as app id → `id`, engine → `engine`, book → `book`, title → `title`, filled
  game URL → `url`, orientation, user type, cacheable, icon (`path`, `size`, `sha256`), and each pack →
  `{ kind, id, size }` in the app list's order. No other app field is written.
- **FR-006** (AC6): Each file is checked with the spec 026 validator before it is returned. If any file fails, the
  function throws an error that names the first failing file's bucket path (in output order) and lists each issue's
  field path and message; nothing is returned.
- **FR-007**: A broken snapshot makes the function throw, naming the language: a language code that is not a slug
  (checked first, so no path is ever built from it), a code that differs from its app list's language, a code listed
  twice, or a visible app missing data a v2 app needs (engine settings, URL, user type, icon, a pack size).
- **FR-008** (AC8): The index carries the snapshot's revision and publish time; every language file carries the same
  revision; every file has `schemaVersion: 2` (Q2).
- **FR-009** (AC7): The output is deterministic: index languages sorted by English name, then code (the validator's rule:
  plain code-unit order when this was written, alphabetical ignoring case and accents since spec 033);
  apps in the app list's order; keys in a fixed order (the spec 026 examples' order);
  compact JSON text; map entries in a fixed order (the language files in index order, then the index). Map order is
  for determinism only; T7 decides write order.
- **FR-010** (AC10): Paths are built only with the spec 026 path rules; icon paths come from the app list. No file
  contains a bucket URL.

### Constraints (technical)

- **C-001**: The generator never chooses pack versions; its folder joins the spec 029 live-version guard.
- **C-002**: The validator can be passed in, so callers compile it once; without one, the function creates its own.
- **C-003** (AC1 check): the feature's source imports only the v2 format, language-apps and languages features (and
  its own files), and uses no database, repository, network, clock (`Date`) or environment; a test checks this.

### Key Entities

- **Snapshot**: revision, publish time, languages (each: language fields + app list).
- **v2 files**: an ordered map from bucket path to compact JSON text. The keys are the full published set.
- **Invalid v2 file error**: the file's bucket path and the validator issues (field path, message).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every acceptance scenario above, the generated files pass the spec 026 validator, or the function
  throws naming the file and field; no scenario returns an invalid file.
- **SC-002**: Generating the same snapshot twice, or a reordered copy of it, gives byte-identical output in 100% of the
  scenarios.
- **SC-003**: A snapshot that describes the spec 026 examples reproduces them byte for byte (in compact form).
- **SC-004**: Every case listed in AC11 (0 visible apps, draft/retired language, blocked app, RTL language, three-tier
  app, title override, order override) has its own scenario; title and order overrides go through the real builder
  (US1.15).

## Assumptions

- The snapshot's app lists come from the spec 029 builder; T7 loads the inputs once and assembles every language.
- The publish time is given by the caller as an ISO 8601 UTC string.
- Compact JSON is what T7 writes; devices do not need pretty-printed files, and pack manifests are already compact.
- No HTTP route, repository, migration or `src/app.ts` wiring is added; T7 wires it.
- T7 go-live still depends on CLT-205 (spec 029: apps built only from pre-028 packs are not visible until the backfill).

## Out of Scope

- Writing to the bucket, revisions, refusing an empty publish, write order, stale language files and rollback (T7,
  CLT-209).
- Preview (T19), the Apps tab (T12/T13).
- Pack manifests (written at upload, spec 028) and an icon fallback (spec 029: missing icon blocks the app).
- Any change to which apps are visible, their titles or order (spec 029 builder).
- An editor-set language order (Q5 follow-up, if needed).
