# Feature Specification: v2 reading contract for the parent app team

**Feature Branch**: `feature/087-parent-app-contract` (from `origin/develop` at `2cc80f2`)

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "v2 contract page for the parent app team" (GitHub issue #87): the people building the
parent app get one page that says exactly how to read what the CMS publishes, with real files to try. Extends the
developer spec page; no new format.

**Issue**: [#87](https://github.com/curiouslearning/cl-cms-express-api/issues/87) in
curiouslearning/cl-cms-express-api; the folder number matches it. Milestone "Release (Manifest v2)", which tracks the
Cutover Plan, not a roadmap stage; the page belongs to the developer spec (roadmap Stage 1 · F27, kept current at
every later stage). Feeds #51.

**Requirements touched**: R-40 (extended: the developer spec gains the parent app reading contract and its sample
files), R-31 (read only: the samples are the v2 format's real output and a test keeps them in step). No new id.

## Overview

The parent app (Curious Reader, repository `cl_parents_app_expo`) still reads the old manifests
(`static/manifests/index.json`, `static/manifests/<id>.json` with numeric `appId`s and `zips[]`). Nothing in it reads
the Manifest v2 files yet. The facts it needs are spread across the v2 format's JSON Schemas, the DEVSPEC (sections
23 to 25) and section 11.8 of the game developer spec, which is written for game teams, not for the app team.

This feature adds one more document to the public developer spec: **the parent app reading contract**. It says, for a
developer who is not on the CMS team, which files to fetch, in what order, how to verify them, how to notice a new
publish without downloading what has not changed, what a rollback looks like, and which fields can be relied on. It is
served exactly like the two existing documents (public REST and the `developer_spec_get` MCP tool). It comes with
sample files produced by the CMS's own code from the repository's fixtures, and a test fails when that code's output
stops matching the samples.

## Clarifications

### Session 2026-12-11 (agent, from the issue, the code and the living documents; no human stop)

- Q: A new page, or a section of the main spec? → A: A new companion document in the developer spec's catalogue (id
  `parent-app-contract`), served by the existing routes and MCP tool. The issue says "extends the developer spec
  page; no new format": the catalogue is the extension point the developer spec was built with ("adding a document is
  one entry here and one file"). The main spec's section 11.8 and its companion line point to it (main spec 2.0 → 2.1,
  an addition).
- Q: "Sample files on test": can they be published there? → A: No. This work cannot reach the test environment. The
  samples are generated from the repository's fixtures by the real pipeline (spec 034's pack backfill, which runs
  spec 028's extraction, then a real Publish through the API) and committed next to the page under
  `docs/game-developer-spec/parent-app-samples/`, laid out like the bucket (`static/v2/…`, `static/packs/…`). Linking
  live files published on test is left for a person (stated in the PR).
- Q: How do readers get the samples, since only Markdown documents are served? → A: The page embeds the language list,
  one language file and one pack manifest in full, each block marked with the sample's path, so the served page is
  self-contained. The full set stays in the repository folder. No new route (YAGNI; a sample route can follow if the
  app team asks).
- Q: What does the drift scenario compare? → A: (1) The committed sample files equal, as parsed JSON (or as bytes for
  the one pack file), what the pipeline writes to the content store now. (2) Each sample embedded in the page equals
  its committed file. Either drift fails `npm test`. The samples are pretty-printed for reading; the CMS writes compact
  JSON, so the comparison is on parsed values, never on whitespace.
- Q: The issue's "three download tiers (game files, core data, game data)" against the code? → A: In the files these
  are an app's packs, by `kind`: `engine` (game files), `core` (core data, for an engine with books: one book) and
  `lang` (game data for one language). Each pack is its own download with its own manifest, so a pack shared by
  several apps (an engine) is downloaded once. This matches the decision of 11 Dec 2026 and spec 041 ("separate
  downloads"). Note: spec 041's sentence names the three separate downloads as game files, the language's library
  assets and the game data; in the code the library assets have no download path (informational only), so the page
  describes the three pack kinds and says the asset set is informational.
- Q: The issue's "schemaVersion rules: added fields minor, breaking major"? → A: The code and the schemas say
  `schemaVersion` is an integer, the constant 2: adding an optional field keeps 2; removing, renaming or changing the
  meaning of a field means 3. There is no minor number in the files. The page states the code's rule and the
  tolerant-reader rule (ignore unknown fields).
- Q: New requirement id? → A: No. R-40 is extended (the developer spec is the delivered thing). Avoids an id collision
  with parallel work; the PRD change log records it.
- Q: Does a rolled-back revision's file look different from the original? → A: Only `revision` (every file) and
  `publishedAt` (the index) change to the new revision's values; everything else is the target revision's, key order
  kept (DEVSPEC 25.4). The page says so.
- Q: Which fixture language do the samples show? → A: `en`: it is the one fixture language with both a two-tier app
  (`ftm::en`: engine + lang) and a three-tier app (`crwp:the-cat::en`: engine + core + lang) and a non-empty asset
  set, so one file shows every shape. The index lists every fixture language the pipeline publishes.
- Q: How are the samples regenerated? → A: `UPDATE_PARENT_APP_SAMPLES=1 npx jest developer-spec.samples` rewrites the
  committed files from the pipeline (and the page's embedded blocks stay checked: they are updated by hand, the
  scenario says which one differs). Without the variable the scenario only compares.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The app team reads the contract (Priority: P1)

A parent-app developer opens the public developer spec index, finds the parent app reading contract, and reads it
(or their AI agent fetches it with `developer_spec_get`). Without asking the CMS team, they can write the code that
lists languages, loads one language, downloads each app's packs and verifies them.

**Why this priority**: it is the issue's goal; everything else supports it.

**Independent Test**: GET the index and the document without credentials; call the MCP tool with the new id.

**Acceptance Scenarios**:

1. **Given** the API is running, **When** anyone GETs `/api/public/developer-spec`, **Then** the index lists three
   documents: `game-developer-spec`, `asset-requirements`, `parent-app-contract`, each with its version and URL.
2. **Given** the API is running, **When** anyone GETs `/api/public/developer-spec/parent-app-contract`, **Then** the
   answer is the Markdown of `docs/game-developer-spec/parent-app-contract.md`, byte for byte, with the same headers
   as the other documents.
3. **Given** an MCP client, **When** it calls `developer_spec_get` with `{ "id": "parent-app-contract" }`, **Then** it
   gets the document, its version and its public URL.
4. **Given** the document, **Then** it covers: the bucket base URL and paths; the language list file; one file per
   language; app ids; the three pack kinds as separate downloads; pack manifests and file paths; checksums and how to
   verify a file; caching; what a new publish changes and how to detect it without re-downloading; rollback; stable
   and growing fields; the asset set being informational; and what changes for the app (old manifest → v2).

---

### User Story 2 - The samples are real and stay real (Priority: P1)

The app team tries the reader against sample files. The samples are what the CMS really writes, and they cannot
silently go stale.

**Why this priority**: the issue asks for real files; a sample that drifts from the code would mislead.

**Independent Test**: run the samples scenario; change one value in a committed sample and see it fail.

**Acceptance Scenarios**:

1. **Given** the repository's fixtures, **When** the pack backfill and a Publish run through the real code, **Then**
   the content store's `static/v2/index.json`, `static/v2/languages/en.json` and the three pack manifests of the
   `crwp:the-cat::en` app equal the committed samples as parsed JSON, and its core pack's one file equals the
   committed sample byte for byte.
2. **Given** a committed sample that differs from the pipeline's output, **When** the scenario runs, **Then** it fails,
   naming the sample.
3. **Given** the page, **Then** each sample block it embeds (marked with its path) equals the committed file, and the
   scenario fails otherwise.
4. **Given** the committed samples, **Then** each passes the v2 format validator for its kind, and the sample pack
   file's size, MD5 and SHA-256 equal its entry in the sample manifest (so the page's verification recipe works on
   the samples).

---

### User Story 3 - Game teams and the main spec point to it (Priority: P2)

A reader of the main game developer spec (section 11.8, "Delivery") is told where the parent app contract is.

**Independent Test**: the main spec mentions `parent-app-contract`; its version is 2.1 with a changelog entry.

**Acceptance Scenarios**:

1. **Given** the main spec, **Then** its companion line and section 11.8 name the `parent-app-contract` document, its
   front matter version is 2.1 dated 2026-12-11, and its changelog has the entry.

### Edge Cases

- A document larger than half the MCP result limit would be cut: the new document must stay under it (existing
  scenario covers every catalogue document).
- The fixtures change (a new fixture language, a renamed engine): the samples scenario fails until the samples are
  regenerated; regeneration is one documented command, so the failure is cheap to fix and visible in review.
- The generator's output order or key order changes: values are compared as parsed JSON, so key order alone does not
  fail; array order does (array order is part of the contract: languages and apps are ordered).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The developer spec catalogue MUST include a third document, id `parent-app-contract`, file
  `docs/game-developer-spec/parent-app-contract.md`, with the same front matter, version line and changelog rules as
  the others (version 1.0, dated 2026-12-11). It is served by the existing public routes and MCP tool unchanged.
- **FR-002**: The document MUST describe, from the code: the paths relative to the bucket base URL; `index.json`
  (fields, order rule, only active languages with a visible app); `languages/<code>.json` (fields, app order); the app
  id format and that it is opaque; the three pack kinds and that each is a separate download with its own manifest;
  the pack manifest and file URL; `size`, MD5 and SHA-256 and how to verify; the icon's size and SHA-256; cache times
  (60 s for v2 files, a year and immutable for packs and icons); the publish write order (language files, then the
  index); that every language file of a publish carries the new revision even when its content did not change; how to
  detect changes by pack id; rollback; old language files left in the bucket; pack retention for recent revisions;
  `schemaVersion` and tolerant-reader rules; the asset set being informational; a mapping from the parent app's
  current model to v2.
- **FR-003**: Sample files MUST be committed under `docs/game-developer-spec/parent-app-samples/`, laid out like the
  bucket: `static/v2/index.json`, `static/v2/languages/en.json`, the `static/packs/<id>/manifest.json` of the engine,
  core and lang packs of `crwp:the-cat::en`, and that core pack's one file.
- **FR-004**: A scenario MUST regenerate the samples through the real pipeline (fixtures → pack backfill → Publish via
  the API) and fail when any committed sample differs from the output, naming the file.
- **FR-005**: A scenario MUST fail when a sample embedded in the page differs from its committed file.
- **FR-006**: The samples MUST be regenerable with one command (`UPDATE_PARENT_APP_SAMPLES=1` on the same test),
  documented in the page's maintenance section and in the scenario.
- **FR-007**: The main spec MUST point to the new document (companion line and section 11.8) and be bumped to 2.1.
- **FR-008**: The MCP tool's input description and `docs/mcp-tools.md` MUST name the new id.
- **FR-009**: The published format MUST NOT change (no change to `src/features/v2-format`, `v2-publish` or
  `revisions` code).

### Key Entities

- **Developer spec document**: an entry of the fixed catalogue (id → file) with front matter `id`, `title`,
  `version`, `updated`.
- **Sample file**: a committed copy of one file the CMS writes to the content bucket, at its bucket path.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The contract is one public URL and one MCP call away, without credentials.
- **SC-002**: Every topic listed in the issue is covered by a section of the document (checked in review against
  FR-002's list).
- **SC-003**: 100% of the committed samples are checked against the real pipeline on every `npm test`.
- **SC-004**: No change to the published files: the existing v2 format, generator and revisions scenarios pass
  unchanged.

## Assumptions

- The reader knows HTTP, JSON and hashing, not the CMS.
- The bucket base URL per environment is configuration of the app (`CONTENT_PUBLIC_BASE_URL` on the CMS side); the page
  does not print environment URLs (they belong to the deployment, not the contract).
- The parent app's "how and when it refreshes" is the app team's decision; the page gives the facts they need and a
  recommended order, marked as a recommendation.
- Review with the parent app team (the issue's third part) is a human step after merge.
