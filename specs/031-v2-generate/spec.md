# Feature Specification: Generate the v2 files (pure function)

**Feature Branch**: `feature/031-v2-generate`

**Created**: 2026-11-20

**Status**: Draft, waiting for Miguel's review (open questions Q1 to Q4 below carry a recommended answer)

**Jira**: [CLT-207](https://curiouslearning.atlassian.net/browse/CLT-207) (T6 of the manifest v2 plan, epic
[CLT-198](https://curiouslearning.atlassian.net/browse/CLT-198))

**Input**: CLT-207 "[CMS] Manifest v2 · API · Generate the v2 files (pure function)". Builds on
[CLT-202](https://curiouslearning.atlassian.net/browse/CLT-202) (spec 026: v2 format, types, validator and path rules,
`src/features/v2-format`) and [CLT-206](https://curiouslearning.atlassian.net/browse/CLT-206) (spec 029: a language's
app list, `src/features/language-apps`). Both are merged. The next ticket,
[CLT-209](https://curiouslearning.atlassian.net/browse/CLT-209) (T7), publishes: it reads the CMS, calls this function,
writes the files to the bucket and records revisions.

## Overview

In manifest v2 a language **is** the manifest (agreed design). Devices read `static/v2/index.json` (which languages are
published) and `static/v2/languages/<code>.json` (the apps of one language), both defined by spec 026.

This feature adds **one pure function** that turns a snapshot of CMS data (the languages, each with its app list from
spec 029, the next revision number and the publish time) into the exact set of v2 files to publish: a map from bucket
path to JSON text. It reads nothing, writes nothing, has no clock and no network. Publish (T7), preview (T19) and tests
call the same function, so they always produce the same bytes.

The function decides only two things itself: **which languages are published** (an `active` language with at least one
visible app, decision D5) and **how CMS fields map to v2 fields**. Everything about apps (which apps, which packs, which
URL, which title, which order, what blocks an app) was already decided by the spec 029 builder: the generator publishes
exactly the apps it marks `visible`, in the order it gives, and adds no rule of its own (spec 029: "`visible` means the
v2 generator will publish this app").

## Words used in this spec

- **Snapshot**: the plain data the function receives: the next `revision`, the `publishedAt` time and a list of
  languages, each with its fields and its app list.
- **App list**: the output of the spec 029 builder for one language (`LanguageAppList`): every app with its `state`,
  `title`, `order`, packs, icon, engine settings (incl. the filled `url`), `problems` and `visible`.
- **Visible app**: an app the builder marks `visible` (state `on` and no problems).
- **Blocked app**: an app the builder does not mark `visible`: it has at least one problem (missing runtime, invalid
  engine settings, missing book pack, missing icon, pack not ready) or its state is `off` or `removed`.
- **Publishable language**: a language whose status is `active` and whose app list has at least one visible app [D5].
- **Two-tier / three-tier app**: an app without a book (packs `engine` + `lang`) / a book app (packs `engine` + `core`
  + `lang`), as in spec 026 and 029.
- **v2 files**: `static/v2/index.json` and one `static/v2/languages/<code>.json` per publishable language. Pack
  manifests (`static/packs/<id>/manifest.json`) are written at upload (spec 028) and are not part of this output.

## Clarifications

### Facts checked in the code (2026-11-20) that correct or sharpen the ticket text

- **Where the URL comes from (AC9).** The engine's URL template is the engine record's `urlTemplate`. The spec 029
  builder already fills it (`{lang}` → language code, `{book}` → book slug, `fillUrl` in
  `language-apps.assemble.ts`) and gives the result as `app.engine.url`; an app whose template cannot be filled is not
  visible (problem `invalid-engine-settings`). The generator uses `app.engine.url` as it is and does not fill templates
  a second time.
- **"URL-encoded" (AC9).** `fillUrl` does not URL-encode. It does not need to: language codes, engine slugs and book
  slugs are all limited to `^[a-z0-9][a-z0-9-]*$` (spec 026 R4; `languages.validation.ts`, `engines.validation.ts`,
  `content-items.validation.ts`), and URL-encoding such a value returns it unchanged. So the URL in the file is the
  encoded one. See Q3 for the ticket wording.
- **How a blocked app shows up in the T5 output.** As `visible: false` with a non-empty `problems` list, or with
  `state` `off` / `removed`. The generator skips every app with `visible: false`; it never reads `problems` or `state`.
- **How a three-tier app shows up in the T5 output.** `bookSlug` is not null and `packs` holds `engine`, `core`, `lang`
  in that order. The v2 schema checks the tiers (spec 026 US1 scenario 6).
- **Title and order overrides** are already applied by the builder: `app.title` is the override title when one is set
  (else the default title), and `apps` is already in list order (saved orders first, then title, then app key; spec
  029 FR-008). The generator keeps that order.
- **Pack sizes.** `ChosenPack.size` is `number | null` (null = pack not ready), and `ChosenPack` also has a `version`.
  A visible app never has a null size (spec 029 research R16); the generator drops `version` (not a v2 field).
- **Icon (AC10).** `app.icon.path` is built by the builder with `iconPath()` from `v2-format`
  (`static/icons/<lang pack id>.png`, relative to the bucket base URL). Packs are referenced by `kind`, `id` and `size`
  only; readers find their files with `packManifestPath(id)`. No bucket URL is ever written (spec 026 D3).
- **AC8 vs the T1 schema.** Only `index.json` has a `publishedAt` field; a language file has `revision` but no
  `publishedAt`, and its schema is strict (`additionalProperties: false`). See Q2.
- **Language fields.** `Language` / `LanguageRecord` (`src/features/languages`) have `code`, `displayName`,
  `displayNameNative`, `languageInEnglishName`, `script` (`Latin` | `Bengali` | `Arabic`), `direction` (`ltr` | `rtl`)
  and `status` (`draft` | `active` | `retired`).
- **Native name may be empty.** `displayNameNative` defaults to `""` when a language is created, and the v2 schema
  requires `nativeName` to have at least one character. See Q4.
- **Order of `index.json` languages.** Sorted by `englishName`, then `code`, in plain code-unit order; the T1 validator
  refuses any other order (spec 026 research R5).
- **Validator.** `createV2Validator()` from `v2-format` returns `index(data)` and `languageFile(data)`, each giving
  `{ valid: true }` or `{ valid: false, issues: [{ path, message }] }` with a JSON Pointer path that names the field.
  The pack-store code already takes an optional validator (`deps.validator ?? createV2Validator()`) and writes compact
  `JSON.stringify` output; the generator does the same.
- **Version choice.** The generator never chooses a pack version; `pickLiveVersion` (spec 029) did that already. Spec
  029's hand-off asks T6 to add its folder to `LIVE_VERSION_GUARDED_FOLDERS`.

### Open questions for Miguel (each has a recommended answer, in bold; the plan and tasks follow it)

- **Q1. Where does the function live?** The ticket offers `src/features/language-apps/generate.ts` or "the new publish
  feature from T7". Spec 029 says the app list builder ignores language status ("status is T6's job"), and the
  generator needs languages (status, names), app lists and the v2 format. **Recommended: a new feature folder
  `src/features/v2-publish/` that holds only the generator now (index.ts exports `generateV2Files`); T7 (CLT-209) adds
  its service, revisions and bucket writes to the same folder.** Alternative: `src/features/language-apps/
  language-apps.generate.ts` (no new folder; T7 imports it from there).
- **Q2. AC8 "All files share the same `revision` and `publishedAt`".** The language file format (T1) has no
  `publishedAt`. **Recommended: no format change. `index.json` carries `revision` and `publishedAt`; every language
  file carries the same `revision`. AC8 is reworded on the ticket to "All files share the same `revision`; `index.json`
  carries `publishedAt`".** Alternative: add an optional `publishedAt` to the language file schema (allowed without a
  `schemaVersion` bump, but it changes T1 and the Expo copy of the schema).
- **Q3. AC9 "URL-encoded".** **Recommended: use the builder's filled URL unchanged; the generator adds no encoding
  step, because every value put into the template is a slug and encoding does not change it (see facts). A test shows
  the URL equals the filled template. The ticket's AC9 gets a note: "(slugs need no encoding)".** Alternative: encode
  inside `fillUrl` in language-apps (a spec 029 change with no visible effect today).
- **Q4. An `active` language with an empty native name.** The schema needs a non-empty `nativeName`, but the CMS allows
  an empty `displayNameNative`. With the ticket's AC6, one such language makes the whole generation throw, so T7
  refuses to publish any language. **Recommended: keep AC6 as written: throw, naming
  `static/v2/index.json` and `/languages/<i>/nativeName`, so the editor sees what to fix. No fallback. A separate,
  small ticket can require a native name before a language can be activated.** Alternatives: fall back to
  `displayName`; or skip that language (publish the others).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The files to publish come from one function (Priority: P1)

As the publisher (T7) and the preview (T19), I want to hand a snapshot of CMS data to one function and get back the
exact files to write, so that what is previewed, tested and published is the same.

**Why this priority**: It is the ticket. Without it T7 cannot publish.

**Independent Test**: call the function with a snapshot built in the test (languages and app lists as plain data) and
check the returned map: its paths and each file's parsed content.

**Acceptance Scenarios**:

1. **Given** an `active` language with 2 visible apps, **When** the files are generated, **Then** `index.json` lists
   the language with `appCount: 2`, and its language file holds those 2 apps in the app list's order (AC2).
2. **Given** an `active` language whose app list has no visible app (an empty list, or only blocked apps), **When** the
   files are generated, **Then** the language is not in `index.json` and there is no file for it (AC3, D5).
3. **Given** a `draft` language and a `retired` language, each with visible apps, **When** the files are generated,
   **Then** neither is in `index.json` and neither has a file (AC4, D5).
4. **Given** no publishable language (none at all, or none `active` with a visible app), **When** the files are
   generated, **Then** the output is only `index.json`, with an empty `languages` list (AC5). Refusing to publish it is
   T7's job.
5. **Given** a language with a visible app and a blocked app (one with a problem, one with state `off`, one with state
   `removed`), **When** the files are generated, **Then** only the visible app is in the language file and `appCount`
   counts only it (AC11 "blocked app").
6. **Given** an `active` language with `direction: rtl` and `script: Arabic`, **When** the files are generated,
   **Then** its `index.json` entry has `direction: "rtl"` and `script: "Arabic"` (AC11 "RTL language").
7. **Given** a language's fields `displayName`, `displayNameNative`, `languageInEnglishName`, `script`, `direction`,
   **When** the files are generated, **Then** its `index.json` entry has `name`, `nativeName`, `englishName`,
   `script`, `direction` with those values, and `code` = the language code.
8. **Given** a visible three-tier app (book `my-family`, packs engine + core + lang), **When** the files are generated,
   **Then** its entry has `id: "crwp:my-family::<lang>"`, `engine: "crwp"`, `book: "my-family"` and `packs` with the
   three kinds in order, each with `kind`, `id`, `size` only (AC11 "three-tier app").
9. **Given** a visible app whose title was overridden, **When** the files are generated, **Then** its `title` is the
   override title (AC11 "title override").
10. **Given** visible apps whose saved order puts the second-by-title app first, **When** the files are generated,
    **Then** the language file lists them in the saved order (AC11 "order override").
11. **Given** an engine URL template `https://apps.curiouslearning.org/crwp/?book={book}&lang={lang}`, **When** the
    files are generated, **Then** the app's `url` is the template with `{lang}` and `{book}` filled
    (`...?book=my-family&lang=spanish`) and contains no `{` or `}` (AC9).
12. **Given** any snapshot, **When** the files are generated, **Then** every icon `path` is `static/icons/<id>.png`,
    every pack is `{ kind, id, size }`, and no file contains the bucket base URL or `storage.googleapis.com` (AC10).
13. **Given** revision 7 and publish time `2026-11-20T09:30:00.000Z`, **When** the files are generated, **Then**
    `index.json` has `revision: 7` and `publishedAt: "2026-11-20T09:30:00.000Z"`, and every language file has
    `revision: 7` (AC8, see Q2), and every file has `schemaVersion: 2`.
14. **Given** several publishable languages given in any order, **When** the files are generated, **Then**
    `index.json` lists them by `englishName`, then `code`.

---

### User Story 2 - The function never returns an invalid file (Priority: P1)

As the publisher, I want the function to refuse to produce a file that breaks the v2 format, and to tell me which file
and which field, so a bad file never reaches devices.

**Why this priority**: Devices trust these files; a bad one breaks every device of that language.

**Independent Test**: give snapshots that produce an invalid file, and check the thrown error names the file path and
the field.

**Acceptance Scenarios**:

1. **Given** an `active` language with visible apps and an empty `displayNameNative`, **When** the files are
   generated, **Then** it throws an error naming `static/v2/index.json` and `/languages/0/nativeName` (AC6, Q4).
2. **Given** a revision of 0, or a publish time that is not ISO 8601 UTC (e.g. `2026-11-20T09:30:00+02:00`), **When**
   the files are generated, **Then** it throws naming `static/v2/index.json` and the field (`/revision`,
   `/publishedAt`) (AC6).
3. **Given** a visible app whose data breaks the language file schema (e.g. a title that is empty), **When** the files
   are generated, **Then** it throws naming `static/v2/languages/<code>.json` and the field (`/apps/0/title`) (AC6).
4. **Given** an app marked `visible` that lacks something a v2 app needs (no engine settings, no URL, no user type, no
   icon, or a pack without a size), which the spec 029 builder never produces, **When** the files are generated,
   **Then** it throws naming the language file and the app (it never writes a partial app).
5. **Given** a snapshot whose language code differs from its app list's `langCode`, or a language code that appears
   twice, **When** the files are generated, **Then** it throws naming the code (a broken snapshot, not a publishable
   one).
6. **Given** the error, **When** read by T7, **Then** it exposes the file path and the list of issues (`path`,
   `message`) as data, not only as text.

---

### User Story 3 - Same input, same bytes (Priority: P1)

As the publisher, I want the same snapshot always to give byte-identical files, so an unchanged CMS gives an unchanged
publish and preview equals publish.

**Why this priority**: T7 compares and stores files; noise in the bytes would look like changes.

**Independent Test**: generate twice, and from shuffled copies of the snapshot, and compare the texts.

**Acceptance Scenarios**:

1. **Given** the same snapshot, **When** the files are generated twice, **Then** both maps have the same paths in the
   same order and byte-identical texts (AC7).
2. **Given** the snapshot's languages in a different order, **When** the files are generated, **Then** the output is
   byte-identical to the first (AC7).
3. **Given** a snapshot that describes the checked-in spec 026 examples (Arabic: one two-tier app; Spanish: a two-tier
   app and a three-tier book app; revision 42), **When** the files are generated, **Then** each file equals the
   compact form of its example (`examples/index.json`, `examples/languages/arabic.json`,
   `examples/languages/spanish.json`) byte for byte, so the key order is the example's (AC7, golden test).
4. **Given** the output, **When** inspected, **Then** each text is compact JSON (no indentation, no trailing newline)
   with keys in the order of the spec 026 examples.

### Edge Cases

- A language with visible apps but status `draft` or `retired`: not published (D5).
- An `active` language that is missing from the CMS app lists (no language packs): its app list is empty, so it is not
  published.
- An app list with only `off` / `removed` apps: the language is not published.
- Two languages with the same `englishName`: ordered by `code`.
- A publish with no publishable language: only `index.json`, `languages: []` (T7 refuses it).
- Revision and publish time are taken as given; the function does not check that the revision is "next" (T7 owns
  revisions).
- Empty `displayName` or `languageInEnglishName` (only possible through old data): the schema refuses them, so the
  function throws naming the field, as for the native name (Q4).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (AC1): The function takes only plain data: `revision`, `publishedAt` (an ISO 8601 UTC string) and a list
  of languages, each with the language fields it needs (`code`, `status`, `displayName`, `displayNameNative`,
  `languageInEnglishName`, `script`, `direction`) and that language's app list as the spec 029 builder returns it. It
  returns a map from bucket path to JSON text. It reads no repository, clock, environment or network, and does not
  change its input.
- **FR-002** (AC3, AC4, D5): A language is published only when its status is `active` and at least one of its apps is
  visible. Other languages get no file and no `index.json` entry.
- **FR-003** (AC2): A published language's file holds exactly its visible apps, in the app list's order; its
  `index.json` entry has `appCount` = that number of apps.
- **FR-004**: Language fields map as `code` → `code`, `displayName` → `name`, `displayNameNative` → `nativeName`,
  `languageInEnglishName` → `englishName`, `script` → `script`, `direction` → `direction`.
- **FR-005** (AC9, AC10): App fields map as `appId` → `id`, `engineSlug` → `engine`, `bookSlug` → `book`, `title` →
  `title`, `engine.url` → `url`, `engine.orientation` → `orientation`, `engine.userType` → `userType`,
  `engine.cacheable` → `cacheable`, `icon` → `icon` (`path`, `size`, `sha256`), each pack → `{ kind, id, size }` in
  the app list's order. No other app field is written.
- **FR-006** (AC6): Each file is checked with the spec 026 validator (`createV2Validator`) before it is returned. If
  any file fails, the function throws an error that names the file's bucket path and lists each issue's field path
  and message; nothing is returned.
- **FR-007**: A visible app missing data a v2 app needs (engine settings, URL, user type, icon, a pack size), a
  language code that differs from its app list's `langCode`, and a language code listed twice each make the function
  throw, naming the language (and the app).
- **FR-008** (AC8): `index.json` carries the snapshot's `revision` and `publishedAt`; every language file carries the
  same `revision`; every file has `schemaVersion: 2` (Q2).
- **FR-009** (AC7): The output is deterministic: `index.json` languages sorted by `englishName`, then `code` (plain
  code-unit order, the validator's rule); apps in the app list's order; keys in a fixed order (the spec 026 examples'
  order); compact `JSON.stringify` text; map entries in a fixed order (the language files in `index.json` order, then
  `index.json`).
- **FR-010** (AC10): Paths are built only with the spec 026 path helpers (`indexPath`, `languagePath`); icon paths come
  from the app list (built there with `iconPath`). No file contains a bucket URL.
- **FR-011**: The generator never chooses pack versions; its folder is added to the spec 029
  `LIVE_VERSION_GUARDED_FOLDERS` so the existing guard test covers it.
- **FR-012**: The validator can be passed in (so callers compile it once); without one, the function creates its own.

### Key Entities

- **Snapshot** (`V2Snapshot`): `revision`, `publishedAt`, `languages[]` of `{ language, apps }`.
- **Snapshot language**: the subset of the languages feature's `Language` needed here (code, status, names, script,
  direction), plus the spec 029 `LanguageAppList`.
- **v2 files** (`V2Files`): an ordered map from bucket path to compact JSON text.
- **Invalid v2 file error**: the file's bucket path and the validator issues (`path`, `message`).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every acceptance scenario above, the generated files pass the spec 026 validator, or the function
  throws naming the file and field; no scenario returns an invalid file.
- **SC-002**: Generating the same snapshot twice, or a reordered copy of it, gives byte-identical output in 100% of the
  scenarios.
- **SC-003**: A snapshot that describes the spec 026 examples reproduces them byte for byte (in compact form).
- **SC-004**: Every case listed in AC11 (0 visible apps, draft/retired language, blocked app, RTL language, three-tier
  app, title override, order override) has its own scenario.

## Assumptions

- The snapshot's app lists come from the spec 029 builder (`assembleLanguageApps` / `createLanguageAppsBuilder`); T7
  loads the inputs once and assembles every language (spec 029 research R11).
- The publish time is given by the caller as an ISO 8601 UTC string (T7 uses its clock's `toISOString()`).
- Compact JSON is what T7 writes; devices do not need pretty-printed files, and pack manifests are already compact.
- No HTTP route, repository, migration or `src/app.ts` wiring is added; T7 wires it.
- T7 go-live still depends on CLT-205 (spec 029: apps built only from pre-028 packs are not visible until the backfill).

## Out of Scope

- Writing to the bucket, revisions, refusing an empty publish, write order and rollback (T7, CLT-209).
- Preview (T19), the Apps tab (T12/T13).
- Pack manifests (written at upload, spec 028) and an icon fallback (spec 026: a later ticket; spec 029: missing icon
  blocks the app).
- Any change to which apps are visible, their titles or order (spec 029 builder).
- Requiring a native name before activation (possible follow-up, Q4).
