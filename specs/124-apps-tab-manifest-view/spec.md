# Feature Specification: The Apps tab and the language app tools are views of the manifest (API)

**Feature Branch**: `124-apps-tab-manifest-view` (from `origin/develop` at `f18990d`)

**Created**: 2026-12-21

**Status**: Decided; building. Written and clarified by the agent from the issue, the #121 and #122 working papers,
the living documents and the code. The clarify and analyze answers are the agent's, recorded below with their reasons
(CLAUDE.md: stop only on a real product decision the specs and the issue cannot settle; none was found: the PRD's
R-30 already says the Apps tab edits the language manifest).

**Input**: GitHub issue #124 in curiouslearning/cl-cms-express-api ("F12 · Apps tab and the language app MCP tools
become views of the manifest"), part of #116, after #121. Decided 16 Dec 2026 (#116): each language's Apps tab becomes a
view of its manifest. The issue leaves one question to the spec: whether the tab and the five `language_apps_*` tools
stay editable (writing to the manifest) or become read-only with a link to the Manifests page. #121 moved the issue's
"API and MCP" part forward (its decision Q3: the routes and tools already read and write the language manifest) and
left #124 the contract step: stop keeping `language_app_overrides` in step with the manifest (#121 research R8, plan
"Seam with #124"). Roadmap: CMS Product Features, Stage 3, **F12** (manifests per language).

**Issue**: #124 in curiouslearning/cl-cms-express-api; the folder number matches it. This folder is the API part; the
Apps tab itself is the web part (cl-cms-react-app, `specs/124-…`).

**Requirements touched**: changed **R-30** (each change is a change of the language manifest only: the per-language
overrides are no longer written); changed **R-29** (the games with a language pack that are not in the manifest are
listed with their default title and no saved order). **R-38** (the language app tools) and **R-52**, **R-53**, **R-55**
are unchanged.

## How it works today, and what changes

Today (after #121 and #122) the Apps tab's list (`GET /api/languages/:code/apps`) and `language_apps_list` are built
from the language manifest: its games in position order with the versions they pin, then the games that have a
language pack in the language but are not in the manifest, shown as `removed`. Every write (state, title, order,
reset) changes the language manifest (a new version, who changed it; refused with 409 `MANIFEST_IN_QA` while the
manifest is in QA) **and** writes the old per-language overrides (`language_app_overrides`), so that the image before
#121, which built its lists from those rows alone, would publish the same games, titles and order after a rollback.
The games not in the manifest are described from those rows too (their saved title and order), and an app switched on
again comes back with the title its row kept.

The image before #121 is no longer the one a rollback returns to: the test server runs `b6cab01` (the release of
15 to 18 December, cl-cms-infra-tofu pin #43), which builds every list from the language manifests. So:

| | Today | After this change |
|---|---|---|
| Apps tab routes and `language_apps_*` tools | Read and write the language manifest | The same: editable, same paths, bodies and answers |
| `language_app_overrides` | Written with every change (dual write, `keepOrder`) | Not written by the Apps tab or the tools; still read only by the start-up change-over (a language with no manifest) |
| A game not in the manifest | Its row's title and order | Its default title, no saved order (as the Manifests page's "available to add") |
| An app switched on again after being removed | Comes back with the title its row kept | Comes back with its default title, as a game added on the Manifests page |
| An app whose language pack is gone and that is not in the manifest | Could be set back to `on` through its row | Not in the list, so `NOT_FOUND` like any unknown app |
| The table | Kept | Kept: the previous image (`b6cab01`) still reads it; dropping it is a later release's contract step |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - One list, edited from the language or from the manifest (Priority: P1)

Staff keep using a language's Apps tab, and AI assistants the five `language_apps_*` tools, to switch an app on or off,
remove or re-add it, retitle it, reorder it and reset it. Each change is a change of the language's manifest and of
nothing else: the Manifests page shows it at once and the next Publish ships it.

**Why this priority**: the issue's goal is one list and not two. Since #121 the manifest is what Publish reads; any
second copy is either dead weight or a source of drift.

**Independent Test**: switch an app off, retitle it, reorder and reset through the routes and through the tools; read
the language manifest: every change is there, one version each, by the person (or the token's owner) who made it; no
override row was written.

**Acceptance Scenarios**:

1. **Given** English's language manifest listing `ftm` then `crwp:the-cat`, **When** an editor switches `ftm` off,
   retitles `crwp:the-cat` "  Cat  " and orders `crwp:the-cat, ftm`, **Then** the manifest lists
   `crwp:the-cat (Cat), ftm (off)`, three versions later, by that editor, and the answer of each change is the list
   built from it.
2. **Given** any of those changes, **When** it is made, **Then** no `language_app_overrides` row is written or deleted.
3. **Given** a language manifest in QA, **When** the Apps tab or a tool changes it, **Then** 409 `MANIFEST_IN_QA` and
   nothing changes (#122, unchanged).
4. **Given** an editor resets `ftm`, **Then** in the manifest it is switched on with its default title and keeps its
   place (#121 A6, unchanged).

---

### User Story 2 - Removing and re-adding works as on the Manifests page (Priority: P1)

Removing an app takes its game out of the language manifest. Switching it on (or off, or resetting it) adds the game
again at the end, pinned to the newest stored version of each part, with its default title, as "Add game" does on the
Manifests page.

**Why this priority**: with no second copy there is nowhere to keep a removed game's title; the two screens must agree.

**Independent Test**: retitle `ftm` "Feed", remove it, switch it on: it is last in the manifest, pinned to the newest
version of each part, with its default title.

**Acceptance Scenarios**:

1. **Given** `ftm` titled "Feed" in English's manifest, **When** it is removed and then switched on, **Then** the
   manifest lists it last with no title (the default) and the newest version of each part.
2. **Given** a removed app, **When** an editor retitles it, **Then** `NOT_FOUND` ("switch it on first", unchanged).

---

### User Story 3 - The games not in the manifest are shown as they are (Priority: P2)

The list's games that have a language pack but are not in the manifest (state `removed`) carry their default title, no
saved order, and follow the manifest's games by title then key. Old override rows no longer show through.

**Why this priority**: the Apps tab offers these games to add; showing a title or position from a table nobody writes
any more would mislead.

**Independent Test**: store an override row with a title and an order for a game that is not in the manifest; read the
list: the game shows its default title and order null.

**Acceptance Scenarios**:

1. **Given** Spanish's manifest without `crwp:the-cat` and an old row titling it "Old" with order 1, **When** the list
   is read, **Then** `crwp:the-cat` is `removed`, titled with its default title, `isDefaultTitle` true, `order` null,
   after the manifest's games.

---

### User Story 4 - Every app list is built from the manifests (Priority: P3)

The app list builder always reads the language manifests. Its mode without manifests (the automatic list built from
the override rows, kept for the image before #121 and the dual write's `previousList`) is removed; the automatic list
itself stays only where the start-up change-over makes a missing language manifest.

**Why this priority**: code that no production path can reach, and its tests, go (constitution III).

**Independent Test**: building one language equals loading the inputs and the published manifests and assembling them
with `assemblePublishedApps`.

**Acceptance Scenarios**:

1. **Given** the builder, **When** it builds one or several languages, **Then** it reads the inputs once and the
   published manifests once and answers `assemblePublishedApps` for each language.

### Edge Cases

- A language that has lost its language manifest gets it back with the first Apps tab change (#121 T047, unchanged).
- An app with no language pack that is not in the manifest is not in the list, so every write names it `NOT_FOUND`
  (before, a row with state `removed` let it be switched on, which only deleted the row).
- Rollback to the previous image (`b6cab01`): it lists and publishes from the manifests, so it shows every change made
  here; its own Apps tab writes the manifest and the rows. The rows this image leaves untouched only describe games not
  in the manifest there (titles and order of non-published games).
- Rollback to an image older than #121 is not supported by this release (its runbook note already said such an image
  publishes the newest uploads; after this change it also misses every Apps tab change). The test server is past it.
- Deleting a language still deletes its override rows (the table stays until it is dropped).
- The start-up change-over and its one-time refresh (`game-manifests.adopt.ts`) still read the rows for a language
  with no manifest, or one nobody edited: unchanged.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The Apps tab routes (`/api/languages/:code/apps…`) and the five `language_apps_*` MCP tools MUST stay,
  with the same paths, inputs, answers, roles and annotations; each write changes the language manifest (R-30).
- **FR-002**: The routes and tools MUST NOT write or delete `language_app_overrides` rows. The overrides service keeps
  no repository and no clock; `LanguageManifestPort` keeps only `change`.
- **FR-003**: Switching on, switching off or resetting an app that is not in the language manifest MUST add its game at
  the end, pinned to the newest ready version of each part (else the newest), with no title (the default).
- **FR-004**: A write MUST be `NOT_FOUND` for an app key that is not in the language's list (unknown language first).
- **FR-005**: An order MUST still name every app that is not removed exactly once (400 `VALIDATION_ERROR`, nothing
  changes); a manifest game the order does not name keeps its place after them (unchanged).
- **FR-006**: The list's games that are not in the manifest MUST be described without override rows: default title,
  `isDefaultTitle` true, `order` null, ordered by title then key after the manifest's games.
- **FR-007**: `createLanguageAppsBuilder` MUST require its `manifests` port; its mode without it is removed with its
  tests.
- **FR-008**: `language_app_overrides`, its schema, repositories and fixtures MUST stay (the previous image reads the
  table; the change-over reads it): no migration in this change.
- **FR-009**: `docs/openapi.yaml`, `docs/mcp-tools.md`, the tool descriptions, and the PRD, DEVSPEC and TESTSPEC MUST
  say that the routes and tools edit the language manifest only and that a re-added game takes its default title.

### Key Entities

- **Language manifest** (`game_manifests`, purpose `language`; #121): the one list. Unchanged.
- **Override row** (`language_app_overrides`): no longer written by the Apps tab or the tools; read by the change-over
  only; dropped in a later release.

## Success Criteria *(mandatory)*

- **SC-001**: After any Apps tab or tool write, the override rows are as they were before it (service scenarios).
- **SC-002**: The routes and tools answer the same shapes as before (the OpenAPI contract test and the MCP output
  schema pass unchanged in shape).
- **SC-003**: No source file outside `game-manifests.adopt.ts`, the language-apps inputs and the repository's own files
  and wiring reads `language_app_overrides`; nothing outside the repository's files and the language delete writes it.

## Assumptions

- The test server runs `b6cab01` or later (cl-cms-infra-tofu pin #43, checked on 2026-12-21), so the previous image
  of the release that carries this change reads the manifests.
- The web Apps tab (web part of #124) keeps calling these routes; it shows the manifest's state and hands manifest-only
  actions (pins, other manifests) to the Manifests page.

## Clarifications

### Session 2026-12-21 (answered by the agent; reasons given)

- **Q1. Do the Apps tab and the `language_apps_*` tools stay editable, or become read-only with a link to the
  Manifests page?** → **Editable, writing the language manifest** (no change to the routes and tools). Reasons: the
  PRD's R-30 (as built by #121) already says each Apps tab edit is a change of the language manifest, and R-38 lists
  the language app tools; MCP tokens have no other way to edit a manifest (#121 Q9 gave `game_manifests_*` reads only,
  and #122 added no write tools); the 16 Dec decision ("a view of its manifest") is met by the list being built from
  the manifest and the writes going to it, with no second list. Making them read-only would remove a capability the
  PRD promises and break AI clients; that would be a product change, not a reading of the specs.
- **Q2. Drop `language_app_overrides` now?** → **No; stop writing it now, drop it in a later release.** The previous
  image (`b6cab01`) still reads the table (its builder loads the rows for every list), and the constitution
  (Principle V, expand/contract) forbids removing what the previous image uses. So no migration here.
- **Q3. A removed app switched on again: which title?** → **Its default title.** With no second copy there is nowhere
  to keep it; the Manifests page's "Add game" also adds a game with its default title. The tool and route
  descriptions say so.
- **Q4. An app with no language pack that has only an old row (Spanish `crwp:old-book` in the mock data)?** → It is
  not in the list, so `NOT_FOUND`. Before, switching it on only deleted the row (the manifest was untouched); with no
  rows to manage that write has no effect left.
- **Q5. Rename the reset route (`…/override`) or the service file (`language-apps.overrides.ts`)?** → **No.** The path
  is public (OpenAPI, the web app, the tools' documentation); the file name is internal. Smallest change.
- **Q6. Does the issue need a web part?** → Yes: "Web: Apps tab reads the manifest" (state, QA lock, the games
  available to add, the mock answering as this API does). It is the web repository's `specs/124-…`.

### Decision (2026-12-21, George)

- Titles of removed and re-added apps: accepted. A game removed from a language's app list, or removed and added back,
  takes its default title; the custom title of a game already removed is dropped too, including games already removed
  today, with no data step. Removed games are never published (Q3).

### Analyze (2026-12-21)

- Coverage: FR-001 → T001 (API and MCP scenarios keep their shapes); FR-002, FR-003, FR-004, FR-005 → T001; FR-006 →
  T002; FR-007 → T003; FR-008 → no task (nothing changes; checked by `npm run db:generate` producing nothing, T001);
  FR-009 → T004 to T007. Every story has a task; no task lacks a requirement.
- Consistency: the issue's "or are retired" is answered by Q1; #121's plan expected #124 to drop the table "with a
  guarded down": answered by Q2 (expand/contract forbids it in this release). No CRITICAL finding.
- Removed tests: the scenarios of override rows (service, API, MCP) and #121 T024's previous-image comparison
  (`game-manifests.expand.db.feature`) go with the code they test (T001); the builder's automatic mode scenarios with
  T003. The TESTSPEC counts follow by the stamp.

## Out of scope

| Item | Owner |
|---|---|
| Dropping `language_app_overrides`, its repositories and fixtures (with a guarded down) | A later release, once one carrying this change is the previous image (#45 or its own issue) |
| Moving a single pin from the Apps tab or a tool | The Manifests page and `PUT /api/game-manifests/:id/entries/:appKey/pins/:kind` (#121) |
| MCP write tools for manifests | Not planned here (#121 Q9) |
| The web Apps tab | Web part of #124 |
