# Feature Specification: Activity library, three tiers (engine / core / lang)

**Feature Branch**: `claude/clt-132-activity-library-971ce7` (from `origin/main` at `7e04829`)

**Created**: 2026-12-02

**Status**: Ready (clarified; no open product question)

**Jira**: [CLT-132](https://curiouslearning.atlassian.net/browse/CLT-132) "[CMS] F6 · Activity library, three tiers
(engine / core / lang)", epic [CLT-197](https://curiouslearning.atlassian.net/browse/CLT-197). Roadmap: feature **F6**;
it is not in a stage of the roadmap's staged plan. It is started early because its stakeholder questions are answered.

**Input**: CLT-132, its three comments (the ENHANCE recommendation, the 2026-11-20 v2-wording audit and the 2026-11-20
scope cut), and the stakeholder answers in the CMS open-questions doc (quoted under Clarifications).

**Scope**: ONE spec for both repositories.

- **This repository (`cl-cms-express-api`)**: a read model, `/api/activity-library`, that organizes what is uploaded
  into the three-tier tree and gives the detail a page needs (versions, requirements, the language app and its
  language-library check). No new table, no migration, no new write route.
- **`cl-cms-react-app`**: the Activity library page. It is a separate follow-up session; this spec gives it the
  [web hand-off](#web-hand-off-cl-cms-react-app). Nothing in the web repository changes here.

## Overview

Games and books are built outside the CMS and uploaded as ZIPs in three tiers: the **engine** (the game code, the same
for every language), an optional **core** (language-agnostic media for one engine; for the book player, a core is one
book) and a **lang** pack (one language's gameplay data for one engine, or for one book). Uploading stays exactly as
it is. What changes is that lang packs no longer bundle the language's letters, words and recordings: they draw them
from the **language library**, which already lists them per language (CLT-130's asset set).

Today the CMS shows uploads as a flat inventory. The **activity library** organizes the same uploads as a tree,
engine → book → language, and for each language tier says which version is newest, whether the language publishes the
activity, and whether the language library has what the activity needs. Everyone signed in can see it; only editors
change anything.

## Words used in this spec

- **Activity**: something a learner opens in an app: a game. The book player is one kind of game; each of its books is
  an activity of its own (app key `<engine>:<book>`, spec 026).
- **Engine**: an engine record (`/api/engines`) or a reserved engine slug that has no upload yet (**not initialized**).
- **Activity kind**: `game` for an engine without a core level (e.g. Feed The Monster), `book-player` for an engine
  with one (e.g. Curious Reader, whose cores are books).
- **Book**: a core of a book-player engine: a core record, or a reserved core slug with no upload yet.
- **Tier**: `engine`, `core` or `lang`, the content-item kinds (`CONTENT_KINDS`).
- **Slot**: the versions of one logical pack: same kind, engine, book and language (spec 035). Each upload is the next
  version of its slot.
- **Lang tier**: one slot of kind `lang`: (engine, book or none, language).
- **Newest version**: the highest version of a slot. In Manifest v2 it is the one the next Publish uses
  (`pickLiveVersion`, CLT-206); there are no pins, channels or promotion in this feature.
- **Language app**: the entry for (language, app key) in the language's app list (spec 029/035): its state
  (`on`/`off`/`removed`), title, chosen packs, problems and whether Publish shows it (`visible`).
- **Library check**: CLT-129's check of an activity's requirements list against one language's library, shaped as
  CLT-130 shapes it (`AppAssetCheck`: overall status, and per rule needed / matching / passing / failing keys).
- **Requirements list**: CLT-129's list in force for an engine or a book: an active version, or a built-in draft.

## Clarifications

### Stakeholder answers (CMS open-questions doc), applied

- "The library alone is not enough -- there are still engines, cores, & languages games to upload -- the difference is
  that they use the languages libraries instead of wrapping all those assets into themselves." → Upload stays as it
  is (all three tiers); the activity library organizes what is uploaded; a lang tier shows how it draws on the
  language library (its library check). This also answers the audit's pack-layout question: separate downloads (game
  files, the language's library assets, the game data), which CLT-130 already writes into each language file. Nothing
  about pack layout changes here.
- On whether books and games share one tree: "the idea is the all games (including a book player that is just a type
  of game) use language content stored in a language library." → One tree. The book player is an engine of kind
  `book-player`; its books are its children.
- "Everyone can see -- but not everyone can change." → Every signed-in role reads every activity-library route; the
  page's changes go through existing routes, which keep their editor-only rules.

### Session 2026-12-02 (agent, from the ticket, the code and the answers above)

- Q: Does the API need new tables? → A: No. The tiers, slots and versions already exist (ticket: "Existing three-tier
  registration retained"); the library is a read model over engines, cores, slug reservations, content items, the
  language app lists, requirements and the library check.
- Q: Which writes does the library page offer, and who may use them? → A: Only existing routes: engine settings
  (`PATCH /api/engines/{slug}`), version notes (`PATCH /api/content-items/{id}`), delete a version
  (`DELETE /api/content-items/{id}`), and the app's state and title in a language (`/api/languages/{code}/apps/...`):
  all editor-only today and unchanged. Uploading stays open to every signed-in role, as spec 003 decided (uploading
  language packs is the contributor's main job); an upload adds a version, it does not change or remove anything.
  Recorded as decision D1 for George/Miguel to confirm; it needs no change now.
- Q: Are reserved slugs with no upload shown? → A: Yes, as not initialized ("Story Bus engine (new)" in the mockup),
  with empty tiers.
- Q: What order? → A: Engines by title, books by title, languages by display name then code (the API's shared text
  order, `compareText`, as the language library sorts; ties by slug/code), so the tree reads the same every time.
- Q: Is the library check run for an app that is off, removed or has problems? → A: Yes. The detail informs editors;
  CLT-130 only skips such apps for Publish's asset set. A check that cannot run answers `check-failed` with its reason
  (CLT-130's rule), and the rest of the detail stands.
- Q: What is shown for a lang pack whose language is not in the languages list? → A: The app as the app-list
  builder makes it from the uploads (it does not read the languages list), and `library: null`, since there is no
  language library to check (research R6; corrected after review, T011). `app` is null only when the language has no
  entry for the app key.
- Q: Does a lang tier of a book-player engine need its book in the URL? → A: Yes, as the `book` query parameter;
  without it the slot is the engine-level one (for a book player that slot never exists, so 404).
- Q: Are `/inventory` and `/upload` replaced? → A: Not now. The new page sits beside them; the Upload page is reached
  from its "Upload game ZIP" button; removing Inventory is a later cleanup (with CLT-221).
- Q: Schema (F9/CLT-133), versions provenance (F21/CLT-138), the FTM Level Designer link? → A: Not here. The web page
  shows those panels as "coming later" placeholders; the API adds them when those tickets land.
- Q: MCP tools? → A: Out of scope; CLT-159 already reads engines, cores and inventory.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See every activity as a three-tier tree (Priority: P1)

Any signed-in person opens the activity library and sees every engine (games and the book player alike), each book
under the book player, and each language tier, with the newest version and how many versions each tier has.

**Why this priority**: it is the organization the ticket asks for, and the page's left side.

**Independent Test**: API scenarios through the HTTP app against the seeded fixtures; service scenarios with fakes.

**Acceptance Scenarios**:

1. **Given** Feed The Monster (a game) with engine versions and English and Swahili lang packs, **When** a contributor
   reads `/api/activity-library`, **Then** FTM is listed as kind `game` with its engine tier's newest version and
   version count, and its two languages, each with its newest version and count.
2. **Given** Curious Reader (book player) with books "My Family" and "The Cat", **When** the tree is read, **Then** it is
   kind `book-player`, its books are its children (by title), and each book lists its core tier and its languages.
3. **Given** a reserved engine slug with no upload, **When** the tree is read, **Then** it is listed as not initialized,
   titled by its slug, with empty tiers.
4. **Given** a reserved book slug with no upload, **When** the tree is read, **Then** the book is listed under its engine
   as not initialized, with empty tiers.
5. **Given** engines, books and languages in any stored order, **When** the tree is read twice, **Then** both answers are
   identical and sorted as the clarifications say.
6. **Given** no credential, **When** the tree is asked for, **Then** 401. Every signed-in role (admin, user,
   contributor), by session or by token, gets 200.

### User Story 2 - One activity's detail (Priority: P1)

Selecting an engine shows its settings, every version of its engine tier, its requirements list in force, and (for the
book player) each book with its core versions and requirements.

**Why this priority**: the detail panel's top half; it replaces opening several inventory rows.

**Independent Test**: API and service scenarios.

**Acceptance Scenarios**:

1. **Given** FTM with three engine versions, **When** `/api/activity-library/ftm` is read, **Then** it lists them newest
   first, each with its notes, size, file count, uploader and date, plus the engine settings and the requirements
   summary (its source, revision and rule count).
2. **Given** an engine with no requirements list in force, **When** its detail is read, **Then** `requirements` is null.
3. **Given** Curious Reader, **When** its detail is read, **Then** it gives the engine's list in force, and each book
   lists its core versions and its own list (applied on top of the engine's), and the engine's languages list is empty.
4. **Given** an unknown engine slug, **When** it is read, **Then** 404; a malformed slug, 400.

### User Story 3 - A language tier and how it uses the language library (Priority: P1)

Selecting a language under an activity shows the header card: the activity, its tiers, the lang tier's versions,
whether the language publishes the activity (its app state and problems) and the library check: what the activity
needs from that language's library against what the library has.

**Why this priority**: AC3 ("lang tier references language library instead of bundling assets").

**Independent Test**: API scenarios with the seeded fixtures; service scenarios with fake app lists and checks.

**Acceptance Scenarios**:

1. **Given** FTM's English lang tier, **When** `/api/activity-library/ftm/languages/en` is read, **Then** the answer
   names FTM, English, the lang versions newest first, English's app `ftm` (state, title, visible, problems, chosen
   packs) and FTM's library check in English.
2. **Given** a book's lang tier, **When** it is read with `?book=<book>`, **Then** the app is `<engine>:<book>` and the
   check is the book's.
3. **Given** the app is turned off in the language, **When** the tier is read, **Then** the app shows state `off`,
   `visible: false`, and the check is still run.
4. **Given** the check cannot run (an API error such as an unknown book), **When** the tier is read, **Then** the check
   is `check-failed` with the reason, and the rest of the answer stands.
5. **Given** a lang slot that does not exist (no version for that engine, book and language), **When** it is read,
   **Then** 404. A malformed code or slug, 400.
6. **Given** a lang pack whose language is not in the languages table, **When** it is read, **Then** the versions
   and the builder's app entry are listed, and `library` is null.

### User Story 4 - Everyone can see, not everyone can change (Priority: P1)

**Acceptance Scenarios**:

1. **Given** each role, **When** it reads any activity-library route, **Then** 200 (bearer tokens included).
2. **Given** a contributor, **When** they use any write route the page links to (engine settings, version notes,
   deleting a version, the app's state or title), **Then** 403, as today.
3. **Given** the activity-library mount, **When** anything other than GET is sent to it, **Then** it is not found or
   not allowed: the library has no write route of its own.

### Edge Cases

- A content item whose engine has no record (data from before reservations): it appears under an engine titled by
  its slug, marked not initialized.
- A core upload of a book with no core record: the book is listed, titled by its slug.
- An engine re-uploaded with another core level (review T007): its earlier uploads stay listed where they were
  uploaded (books, or engine-level languages), since the app lists still build apps from them; `kind` follows the
  engine record.
- A language display name missing: the code is shown and used to sort.
- Many versions: the tree carries counts and the newest version only; the full lists are in the details.

## Requirements *(mandatory)*

### Functional Requirements

**Tree (US1)**

- **FR-001**: `GET /api/activity-library` MUST answer every engine (engine records, plus reserved slugs and content
  items whose engine has no record) with: slug, title, kind (`game` | `book-player`), `initialized`, its engine tier
  summary, its books and its engine-level languages (normally only a book player has books and only a game has
  engine-level languages; uploads that do not fit are still listed).
- **FR-002**: A tier summary MUST give the version count and the newest version (id, version, size, uploader, date),
  or `newest: null` and count 0 when the tier has no version.
- **FR-003**: A book MUST give its slug, title, `initialized`, its core tier summary and its languages.
- **FR-004**: A language entry MUST give the code, the display name (or null) and its lang tier summary.
- **FR-005**: Order: engines by title, books by title, languages by display name (code when none), each compare
  in the API's shared text order (`compareText`), with ties broken by slug or code.
- **FR-006**: The route reads only; it MUST answer the same for every signed-in role.

**Engine detail (US2)**

- **FR-010**: `GET /api/activity-library/{engine}` MUST answer the tree node plus: the engine settings (orientation,
  user type, cacheable, URL template; null when not initialized), the engine tier's versions newest first, each book's
  core versions newest first, the requirements summary of the engine's list in force (every engine, a book player's
  too) and of each book's own list (CLT-129 checks a book against both together; review T008).
- **FR-011**: A version MUST give id, version, notes, the ZIP's size in bytes, the extracted pack's bytes and file
  count (each null while unknown), whether it has an icon, the uploader and the date.
- **FR-012**: A requirements summary MUST give the source, revision (null for a built-in draft) and rule count; null
  when no list is in force.
- **FR-013**: 404 when the engine is unknown (no record, no reservation, no content item); 400 for a malformed slug.

**Lang tier detail (US3)**

- **FR-020**: `GET /api/activity-library/{engine}/languages/{code}` (optional `book`) MUST answer: the engine (slug,
  title, kind), the book (slug, title) or null, the language (code, display name), the lang versions newest first,
  the language app and the library check.
- **FR-021**: The language app MUST be the language's app-list entry for the app key (`<engine>` or `<engine>:<book>`):
  app key, state, title, visible, problems and chosen packs; null when the language has no such entry.
- **FR-022**: The library check MUST be CLT-130's per-app check (`AppAssetCheck`) of the activity in that language,
  run whatever the app's state; `check-failed` with the reason when the check answers an API error; null when the
  language is unknown.
- **FR-023**: 404 when the slot has no version; 400 for a malformed engine, book or code.

**Access (US4)**

- **FR-030**: Every activity-library route MUST be mounted `signed-in` (session or bearer token) with no role guard;
  401 without a credential.
- **FR-031**: The activity library MUST NOT add any write route. Existing write routes keep their rules and answers;
  the Inventory and Upload pages' routes are unchanged.
- **FR-032**: `docs/openapi.yaml` MUST document the three operations (security for signed-in, `x-roles` listing every
  role as for every unguarded signed-in operation, a 400 on each operation with a path parameter, and their schemas).

### Key Entities

- **ActivityLibrary**: `{ engines: ActivityEngine[] }`.
- **ActivityEngine**: slug, title, kind, initialized, `engine: TierSummary`, `books: ActivityBook[]`,
  `languages: ActivityLanguage[]`.
- **ActivityBook**: slug, title, initialized, `core: TierSummary`, `languages: ActivityLanguage[]`.
- **ActivityLanguage**: langCode, languageDisplayName, `lang: TierSummary`.
- **TierSummary**: count, newest (`TierVersion` | null).
- **TierVersion**: id, version, versionNotes, size, packBytes, fileCount, hasIcon, uploadedBy, createdAt.
- **ActivityEngineDetail**, **ActivityLangDetail**: as FR-010 and FR-020.

## Success Criteria *(mandatory)*

- **SC-001**: Every uploaded engine, core and lang version in the seeded data appears exactly once in the tree under
  the right engine, book and language (checked by scenario).
- **SC-002**: A person finds any language tier's newest version and its library status in at most two selections
  (activity, then language), without opening the inventory.
- **SC-003**: All three routes answer 200 for each of the three roles and 401 signed out; no route of the feature
  changes data.
- **SC-004**: The Inventory and Upload routes' existing scenarios pass unchanged.

## Assumptions

- The tree is small (tens of engines and books, hundreds of lang tiers), so it is built from full reads in memory, as
  the inventory already is.
- "Newest version" is what the next Publish uses (v2, no channels); the detail shows the language app's chosen packs
  for exactly what goes live.
- The library check reads the language library once per request (one language).

## Out of scope

- New uploads, upload rules, slug reservation, deletion rules (unchanged).
- Schema (F9/CLT-133), versions provenance (F21/CLT-138), editors list, the FTM Level Designer link: placeholders on the
  page until those tickets land.
- Device-side downloading of the language library (CLT-210 and the app tasks).
- MCP tools for the activity library.

## Web hand-off (cl-cms-react-app)

A follow-up session builds this in `cl-cms-react-app` (its own spec, Spec Kit flow and gates). It needs no API beyond
this spec and existing routes.

**Page and route**: "Activity library" at `/activities`, a nav entry visible to every role. `/inventory` and `/upload`
stay (Inventory removal is a later cleanup).

**Layout** (mockup "Game library"):

- Intro: games and books are built outside the CMS and registered here in three tiers: engine (code), core
  (language-agnostic media; a book for the book player) and lang (one language's gameplay data, drawing on the language
  library). Button **Upload game ZIP** → the Upload page (`/upload`, prefilled engine/book when one is selected).
- **Tree** (left): engine nodes with an Engine chip and newest version (`vN`), "(new)" when not initialized; book nodes
  with a Core chip; language nodes with a Lang chip and `vN`. Keyboard navigation (arrow keys, Enter) and visible focus.
- **Engine detail** (right): settings (edit for editors only, `PATCH /api/engines/{slug}`), engine versions (notes edit
  and delete for editors only), requirements summary with a link to the Requirements page, books with their core
  versions and requirements, placeholders for Schema (F9) and Versions provenance (F21).
- **Lang tier header card**: "<Activity> · <Language> — lang tier of <book> on the <engine> engine vN · version vM",
  the app's state in that language with its problems, a link to the language's Apps tab, **Preview & play** (existing
  `POST /api/content-items/{id}/previews` with the newest lang version), the library check (status, each rule's
  needed/matching/passing, failing keys), and the lang versions.

**Client calls**: `GET /api/activity-library`, `GET /api/activity-library/{engine}`,
`GET /api/activity-library/{engine}/languages/{code}?book=` (new); existing writes listed under Clarifications.

**States**: loading (skeleton tree), empty (no engines: invite to upload), error (retry), a selected node that no longer
exists (404: clear the selection with a notice), `check-failed` and `library: null` (say why), contributor (read-only
detail: edit and delete controls hidden; Upload shown). Tests: page spec with React Testing Library and jest-axe (zero
violations); update `specs/001-cms-frontend/contracts/routes.md` and `CHANGELOG.md`.

## Decisions to confirm (not blocking)

- **D1**: Contributors keep uploading (spec 003) although "not everyone can change": an upload adds a version and
  changes nothing else; everything that changes or removes stays editor-only.
- **D2**: The page sits beside Inventory and Upload; both stay until the Inventory cleanup.
