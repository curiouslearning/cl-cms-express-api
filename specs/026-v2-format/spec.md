# Feature Specification: v2 device file format (JSON Schema, types, examples, path rules)

**Feature Branch**: `feature/CLT-202-v2-format`

**Created**: 2026-11-16

**Status**: Draft

**Jira**: [CLT-202](https://curiouslearning.atlassian.net/browse/CLT-202)

**Input**: CLT-202 "[cms-api] Define the v2 format: JSON Schema, types, examples and path rules" (T1 of the manifest v2
plan). Design decisions D1-D8 of the manifest v2 design (2026-11-13): a language is the manifest (D1), test and prod are
separate buckets with no channels (D3), version choice stays inside the API (D4), no backward compatibility (D6),
packs and icons live under fixed immutable paths (D8).

## Overview

The CMS will publish small JSON files that the Expo app (2.0) reads from the environment's bucket:

- `static/v2/index.json`: the list of published languages, with every language field;
- `static/v2/languages/<code>.json`: the ordered apps of one language, with their icon and packs.

Packs are published as extracted files plus a per-pack `manifest.json` (`static/packs/<id>/manifest.json`, files under
`static/packs/<id>/files/<rel>`), and icons at `static/icons/<id>.png`.

This feature writes the format down once, in this repository, as the source of truth: JSON Schema files, TypeScript
types that are tested against them, checked-in example files, a validator, and one module holding every bucket path
rule. Nothing is written to a bucket or served over HTTP yet (later tickets do that). The Expo app will keep a copy
later; its repository is not changed here.

## Clarifications

### Session 2026-11-16

Confirmed by Miguel on 2026-11-16; they replace every "(confirm)" in the ticket:

- Q: What is an app id? → A: `<engine>[:<book>]::<langCode>` (e.g. `ftm::spanish`, `crwp:cat::spanish`), with no
  version. App key = `<engine>` or `<engine>:<book>`. The schema description says readers treat the id as an opaque
  label and never parse it; a variant segment may be added later for new apps.
- Q: Pack kinds? → A: exactly `engine`, `core`, `lang` (FTM's runtime is its `engine` pack).
- Q: `url`? → A: a full URL built from the engine's URL template (the hosted game, not the bucket). Icon and pack
  paths are relative to the environment's bucket base URL; no file contains a bucket URL.
- Q: Order of `languages[]`? → A: by `englishName`, then `code` (since spec 033, CLT-264: ignoring case
  and accents). An editor-set order may come later as an optional
  field without a new `schemaVersion`.
- Q: Where does the format live? → A: in this API repo (schema + types + path rules + examples). The Expo repo copies
  it later.
- Q: How are packs published? → A: extracted files plus a per-pack `manifest.json` whose shape is exactly the app's
  `PackManifest` (`itemId`, `version`, `patchVersion`, `indexRel`, `files[{path,size,md5,sha256}]`, `totalBytes`).
- Q: Is `icon` required? → A: yes, in the file. The fallback (engine default icon, then a general Curious Learning icon)
  happens at publish time in a later ticket; here the rule is only documented in the schema description.
- Q: Strict or tolerant? → A: the writer schema is strict (`additionalProperties: false`). Its description states the
  tolerant-reader rule (readers ignore unknown fields) and the versioning rule: adding an optional field keeps
  `schemaVersion: 2`; removing, renaming or changing the meaning of a field means `schemaVersion: 3`.

Agent decisions (recorded in research.md):

- Slugs and language codes inside the files use the API's slug rule `^[a-z0-9][a-z0-9-]*$`, so `:` can never appear in
  an engine, book or language code and the id stays unambiguous (R4). Engine and book slugs are already restricted to
  that rule by `engines.validation.ts` and `content-items.validation.ts`; no new slug rule is needed.
- The writer additionally checks what JSON Schema cannot express: `languages[]` order and `id` = app key + `::` +
  `langCode` (R5).
- A book app (`book` not null) is three-tier (`engine` + `core` + `lang`); an app without a book is two-tier
  (`engine` + `lang`) (R6).
- Path functions refuse ids, codes and file paths that would leave their folder (R7).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - One written definition of the v2 files (Priority: P1)

As a developer on the API or the Expo app, I want JSON Schema files and TypeScript types for `index.json` and
`languages/<code>.json` (and the per-pack `manifest.json`), so that the CMS and the app read and write the same thing.

**Independent Test**: validate the checked-in examples and broken copies of them with the exported validator.

**Acceptance Scenarios**:

1. **Given** the checked-in examples (a two-tier app, a three-tier book app, an RTL language and a pack manifest),
   **When** each is validated against its schema, **Then** it passes.
2. **Given** an example with a required field removed (e.g. an app's `title`), **When** it is validated, **Then** it
   fails with a message naming the field and the path of the object that misses it.
3. **Given** an example with an extra field, **When** it is validated, **Then** it fails naming the extra field.
4. **Given** a `schemaVersion` other than `2`, a `revision` below 1, a `publishedAt` that is not ISO 8601 UTC, an
   `appCount` below 1, a `direction`, `orientation`, `userType` or pack `kind` outside its list, an `icon.path` or
   `url` that is not of the required form, **When** validated, **Then** it fails.
5. **Given** an engine or book slug containing `:`, **When** validated, **Then** it fails.
6. **Given** a two-tier app with a `core` pack, or a book app without one, or two `lang` packs, **When** validated,
   **Then** it fails.

### User Story 2 - The writer's extra checks (Priority: P1)

As the publisher (a later ticket), I want the checks JSON Schema cannot express, so a file I write is always valid.

**Acceptance Scenarios**:

1. **Given** an index whose `languages[]` is not sorted by `englishName` (ignoring case and accents)
   then `code` (spec 033, CLT-264), **When** validated, **Then** it
   fails naming the first language out of order.
2. **Given** an app whose `id` is not `<engine>[:<book>]::<langCode>` for its own fields and the file's `langCode`,
   **When** validated, **Then** it fails naming the app.
3. **Given** two languages with the same `englishName`, **When** sorted by code, **Then** the index passes.

### User Story 3 - One place for bucket paths (Priority: P1)

As any code that writes or reads bucket objects, I want one exported module for every path rule.

**Acceptance Scenarios**:

1. `indexPath()` = `static/v2/index.json`; `languagePath("spanish")` = `static/v2/languages/spanish.json`;
   `packManifestPath(id)` = `static/packs/<id>/manifest.json`; `packFilePath(id, "a/b.js")` =
   `static/packs/<id>/files/a/b.js` (a leading `/` in the file path is dropped); `iconPath(id)` =
   `static/icons/<id>.png`.
2. An id or code containing `/`, `..` or nothing, and a file path with a `..` segment, are refused with an error.
3. `appKey("ftm", null)` = `ftm`, `appKey("crwp", "cat")` = `crwp:cat`, `appId("crwp", "cat", "spanish")` =
   `crwp:cat::spanish`.

### User Story 4 - The types cannot drift from the schema (Priority: P1)

**Acceptance Scenarios**:

1. **Given** the TypeScript types and the schema files, **When** the drift test runs, **Then** for every object in the
   format the property names, the required list, the JSON type of each property and every enum are the same.

### Edge Cases

- `book: null` vs a missing `book`: `book` is always present; `null` means no book.
- An empty `apps[]` or `languages[]`: allowed by the schema (D5 makes the publisher skip a language with no visible
  app; `appCount` is still >= 1 for each listed language).
- `publishedAt` with milliseconds (`2026-11-13T10:00:00.000Z`) is valid; a time zone offset (`+02:00`) is not.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (AC1, AC10): JSON Schema (draft 2020-12) files exist for `index.json`, `languages/<code>.json` and the
  per-pack `manifest.json`; `schemaVersion` is `const: 2` in the first two; every object has
  `additionalProperties: false`; the root description states the tolerant-reader and versioning rules.
- **FR-002** (AC2): `index.json` = `schemaVersion`, `revision` (integer >= 1), `publishedAt` (ISO 8601 UTC, `Z`) and
  `languages[]`; each language = `code`, `name`, `nativeName`, `englishName`, `script`, `direction` (`ltr`|`rtl`),
  `appCount` (integer >= 1). `languages[]` is sorted by `englishName` ignoring case and accents, then `code`
  (writer check; spec 033, CLT-264).
- **FR-003** (AC3): `languages/<code>.json` = `schemaVersion`, `revision`, `langCode`, `apps[]`; each app = `id`,
  `engine`, `book` (string or `null`), `title`, `url`, `orientation` (`portrait`|`landscape`|`auto`), `userType`
  (`child`|`parent`|`both`), `cacheable` (boolean), `icon`, `packs[]`. The order of `apps[]` is the display order.
- **FR-004** (AC4): `icon` = `path` (`static/icons/<id>.png`), `size` (bytes, integer >= 1), `sha256` (64 lowercase
  hex). Required. The description documents the publish-time fallback (engine default icon, then a general Curious
  Learning icon).
- **FR-005** (AC5): each pack = `kind` (`engine`|`core`|`lang`), `id` (content item id), `size` (total bytes of the
  extracted files, integer >= 0). Exactly one `engine` and one `lang`; one `core` when `book` is a string, none when it
  is `null`.
- **FR-006** (AC6): the schema description defines app key and app id; the writer checks the id matches its fields.
- **FR-007** (AC7): `url` is an absolute `http(s)` URL (the hosted game); `icon.path` is bucket-relative; packs carry
  only ids. No file contains a bucket URL.
- **FR-008** (AC8): one module exports `indexPath`, `languagePath`, `packManifestPath`, `packFilePath`, `iconPath`
  (plus `appKey`, `appId`); no other source file writes these paths.
- **FR-009** (AC9): the pack manifest schema and type are exactly the app's `PackManifest`/`PackFile`.
- **FR-010** (AC11): example files that pass are checked in: a two-tier app, a three-tier book app, an RTL language,
  and a pack manifest.
- **FR-011** (AC12): validation failures list `{ path, message }`; a missing required field names the field.
- **FR-012** (AC13): a test compares the TypeScript types with the schema files.
- **FR-013**: engine and book slugs can never contain `:` (existing slug validation; the schema patterns enforce it in
  the files).

### Key Entities

- **V2Index**, **V2IndexLanguage**, **V2LanguageFile**, **V2App**, **V2Icon**, **V2Pack**, **PackManifest**,
  **PackFile** (see data-model.md).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: every acceptance criterion AC1-AC13 of CLT-202 maps to a passing scenario or a checked-in file.
- **SC-002**: `npm run typecheck`, `npm run lint` and the feature's scenarios pass at every task commit.

## Assumptions

- No HTTP route, repository or database table is added; the feature is a pure module used by later tickets (T3-T7).
- `appCount` equals the number of apps in the language file; the publisher (later ticket) guarantees it. It is not
  checked here, since the two files are validated separately.
- The language file name `<code>` equals its `langCode`; `languagePath(langCode)` guarantees it.
