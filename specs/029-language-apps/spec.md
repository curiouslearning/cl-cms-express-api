# Feature Specification: Build a language's app list

**Feature Branch**: `feature/029-language-apps`

**Created**: 2026-11-19

**Status**: Draft, waiting for Miguel's review (open questions Q1 to Q5 below carry a recommended answer)

**Jira**: [CLT-206](https://curiouslearning.atlassian.net/browse/CLT-206) (T5 of the manifest v2 plan, epic
[CLT-198](https://curiouslearning.atlassian.net/browse/CLT-198))

**Input**: CLT-206 "[CMS] Manifest v2 · API · Build a language's app list (pickLiveVersion, overrides table, engine
cacheable)". Builds on [CLT-202](https://curiouslearning.atlassian.net/browse/CLT-202) (spec 026, v2 format and path
rules, `src/features/v2-format`), [CLT-203](https://curiouslearning.atlassian.net/browse/CLT-203) (spec 027, content
store) and [CLT-204](https://curiouslearning.atlassian.net/browse/CLT-204) (spec 028, packs extracted and icons stored
at upload). All three are merged.

## Overview

In manifest v2 a language **is** the manifest: an app belongs to a language as soon as a language pack for it exists
in that language (automatic membership), and editors adjust the list with sparse per-language **overrides** (hide or
remove an app, change its title, change its order).

This feature adds the one function that answers "which apps does language X have, with which pack versions, and what is
wrong with them". The v2 generator (CLT-207, T6), the Apps tab (T12/T13) and the preview (T19) all call it. It has no
side effects and no HTTP route of its own in this ticket.

It also:

- creates the `language_app_overrides` table with a **read-only** repository (writes and routes come in T12);
- adds `cacheable` to engines (stored, returned by `GET /api/engines`, settable by `PATCH /api/engines/:slug`).

## Words used in this spec

- **Pack**: one uploaded content item (a ZIP version): kind `engine` (shared runtime), `core` (a book, three-tier
  engines only) or `lang` (one language).
- **Two-tier / three-tier engine**: a two-tier engine (FTM) has engine and language packs; a three-tier engine (CRWP)
  adds a book (core) pack between them. A language pack of a three-tier engine names its book.
- **App**: what a learner sees on the device: one engine (and, for three-tier, one book) in one language.
  - **App key**: `<engine>` or `<engine>:<book>`, e.g. `ftm`, `crwp:the-cat` (built by spec 026 `appKey`).
  - **App id**: `<app key>::<language code>`, e.g. `ftm::es`, `crwp:the-cat::en` (spec 026 `appId`; opaque on devices).
- **Pack slot**: one pack an app needs: the engine pack; for a book app, the book's core pack; the language pack. Each
  slot can have several uploaded versions.
- **Version number**: the whole number (1, 2, 3, ...) each upload of the same slot gets, one higher than the last.
- **Live version**: the version of a slot the app list uses. Today: the highest version number (decision D4), whatever
  its status.
- **Override**: one saved row per (language, app key) with any of: state, title, order. No row means "on, default
  title, no saved order".
- **Ready pack**: a pack whose files were extracted into the public content store at upload (spec 028). Packs uploaded
  before spec 028 are not ready until the backfill (CLT-205) runs.

## Clarifications

### Facts checked in the code (2026-11-19) that correct or sharpen the ticket text

- The last migration on main is `0023_content_item_pack_stats` (the ticket says 0021). This feature adds `0024` and
  `0025`, each with its down file.
- Version numbers are whole numbers per slot, handed out by the server at upload; "highest version" is a plain number
  comparison (no semver).
- "Ready" is recorded on the pack: `packBytes` is set once its files are in the content store and is empty for packs
  uploaded before spec 028 (spec 028 data-model hand-off note: "CLT-206 AC5 relies on this").
- The icon in the result is the content-store icon written at upload: path `static/icons/<lang pack id>.png`, its size
  `iconBytes` and its `iconSha256`. Packs from before spec 028 have an icon only in the private uploads store.
- Books are the "cores" of an engine. A book has a display title only once its core ZIP was uploaded; a language pack
  can be uploaded with only the book's slug reserved.
- The repository's convention is "no foreign keys"; rows that exist only for a language are removed with it through the
  languages feature's `deleteDependents` hook (as the library does, spec 019). See Q3.

### Open questions for Miguel (recommended answer in bold; the spec is written with it)

- **Q1. Default title.** The ticket says "title (override or default)" but not what the default is. The v2 examples
  (spec 026) use the engine title for a two-tier app ("Feed The Monster") and the book title for a book app
  ("My Family"); the old manifests used "Engine — Book — Language". **Recommended: engine title for two-tier, book
  title for three-tier; the book slug when the book has no title yet (its core was never uploaded).**
- **Q2. Scope of "only `pickLiveVersion` chooses versions" (AC3).** The old v1 path already has its own chooser
  (`activeItems` in content-items, used by the v1 manifests and publishing, which reads `status`). **Recommended: the
  rule applies to all v2 code; `activeItems` stays untouched and is deleted with the v1 path at cutover (T21 or the v1
  clean-up), not in this ticket.**
- **Q3. "FK to languages with delete cascade" (AC12).** The repository has no foreign keys anywhere and the mock cannot
  enforce one. **Recommended: no database FK; the overrides are deleted with their language inside the same delete
  transaction through the existing `deleteDependents` hook. The behaviour is the same (delete language → its overrides
  go), on both the mock and Postgres.**
- **Q4. Icon of an old pack.** A language pack uploaded before spec 028 has an icon only in the private store.
  **Recommended: it counts as "missing icon" (and "pack not ready"); the backfill CLT-205 fixes both. No fallback,
  matching the TL decision "missing icon blocks the app".**
- **Q5. Newest version not ready, older one ready.** **Recommended: the newest is still chosen and the app shows "pack
  not ready" (no fallback to an older ready version), matching "newest pack wins" (D4). A later status rule can change
  this inside `pickLiveVersion` only.**

### Decisions already taken (TL, to confirm with Miguel on the ticket; the spec uses them)

- Missing icon blocks the app (no fallback icon).
- `cacheable` defaults to true for every engine, as the old manifests write today.
- A removed app keeps its title and order, so re-adding it restores them.
- Apps without a saved order go after the ordered ones, sorted by title.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Know which apps a language has and which pack versions they use (Priority: P1)

The generator, the Apps tab and the preview ask for a language's app list and get every app that has a language pack
in that language, each with the newest version of every pack it needs.

**Why this priority**: everything else in manifest v2 (publishing, the Apps tab, preview) is built on this list.

**Independent Test**: with mock repositories holding packs for two engines in one language, build the list and check
the app keys, ids and chosen pack versions.

**Acceptance Scenarios**:

1. **Given** language `en` has a language pack for FTM and one for CRWP book `the-cat`, **When** its list is built,
   **Then** it holds two apps, keys `ftm` and `crwp:the-cat`, ids `ftm::en` and `crwp:the-cat::en`. (AC1)
2. **Given** the FTM engine has versions 1, 3 and 2, and the `en` language pack versions 1 and 2, **When** the list is
   built, **Then** the FTM app's packs are engine v3 and language v2. (AC2)
3. **Given** a book app, **When** the list is built, **Then** its packs are, in this order, the engine pack, the book's
   core pack and the language pack; a two-tier app has the engine and language packs. Each chosen pack has its item
   id, kind, version and total bytes. (AC4)
4. **Given** packs whose `status` differs (one version in production, a higher one in development), **When** the list
   is built, **Then** the highest version is chosen regardless of status. (AC2, AC3)
5. **Given** a language with no language packs, **When** its list is built, **Then** the list is empty and the visible
   count is 0. (AC8)
6. **Given** two languages with the same packs, one active and one draft (or retired), **When** both lists are built,
   **Then** they are equal apart from the language code. (AC9)
7. **Given** packs of other languages, **When** the list for `en` is built, **Then** only apps with an `en` language
   pack are in it.

---

### User Story 2 - See what blocks an app from showing (Priority: P1)

Each app says whether it would be shown on devices (`visible`) and, if not, which problems block it, so the generator
leaves it out and the Apps tab can explain why.

**Why this priority**: publishing an app with no runtime, no book or no icon breaks the device; the list must catch it.

**Independent Test**: build lists from mock packs each missing one thing and check the problem codes and `visible`.

**Acceptance Scenarios**:

1. **Given** a language pack for an engine that has no engine pack, **When** the list is built, **Then** the app has
   the problem `missing-runtime` and is not visible. (AC5)
2. **Given** a language pack for CRWP book `my-family` and no core pack for that book, **Then** the app has
   `missing-book-pack` and is not visible. (AC5)
3. **Given** the chosen language pack has no content-store icon, **Then** the app has `missing-icon`, its icon is
   empty, and it is not visible. (AC5)
4. **Given** one of the chosen packs has no public files yet (uploaded before spec 028), **Then** the app has
   `pack-not-ready` naming the kinds of the packs that are not ready, and is not visible. (AC5)
5. **Given** an app with several of these problems, **Then** all of them are listed, in the order `missing-runtime`,
   `missing-book-pack`, `missing-icon`, `pack-not-ready`.
6. **Given** an app with all packs ready and an icon, and no override, **Then** it has no problems, state `on`, and is
   visible; its icon has path `static/icons/<lang pack id>.png`, size and SHA-256. (AC4)
7. **Given** a list with three apps of which two are visible, **Then** the result says 2 visible apps. (AC7)

---

### User Story 3 - Overrides change state, title and order (Priority: P1)

Editors' saved overrides (written by T12; seeded in tests) change an app's state, title and position.

**Why this priority**: the hybrid membership decision (D2) depends on them; T12 only adds the writes.

**Independent Test**: seed override rows in the mock repository and check the built list.

**Acceptance Scenarios**:

1. **Given** an override with state `off` for `ftm` in `en`, **Then** the FTM app is in the list with state `off` and
   not visible, even with no problems. Same for `removed`. (AC6)
2. **Given** an override with a title, **Then** the app's title is that title and "default title" is false; without
   one, the title is the default (Q1) and "default title" is true. (AC4)
3. **Given** a removed app with a saved title and order, **Then** the result still carries that title and order, so
   re-adding it (T12) restores them.
4. **Given** an override row for `crwp:old-book` in `en` but no `en` language pack for that book any more, **Then** the
   app is not in the list and the row is still in the repository afterwards. (AC10, AC14)
5. **Given** apps A (order 2), B (order 1), C ("Zebra", no order), D ("apple", no order), **Then** the order is B, A,
   D, C: saved orders first, ascending; then by title (locale compare, so "apple" before "Zebra"); then by app key
   when titles are equal. (AC11)
6. **Given** two apps with the same saved order, **Then** they are ordered by title, then app key.

---

### User Story 4 - Engines say whether their packs may be cached (Priority: P2)

Every engine has a `cacheable` setting (default true) that the app list carries and editors can change.

**Why this priority**: the v2 language file needs `cacheable` per app; the default keeps today's behaviour.

**Independent Test**: through HTTP, list engines, patch `cacheable` as an editor and as a contributor.

**Acceptance Scenarios**:

1. **Given** existing engines, **When** the migration runs, **Then** each has `cacheable` true, and
   `GET /api/engines` and `GET /api/engines/:slug` return `cacheable: true`. (AC13)
2. **Given** an editor (admin or user role), **When** they `PATCH /api/engines/ftm` with `{ "cacheable": false }`,
   **Then** the answer is 200 with `cacheable: false`, the orientation unchanged, and a rebuild is scheduled. (AC13)
3. **Given** a contributor, **When** they send the same request, **Then** the answer is 403 and nothing changes. (AC13)
4. **Given** a body with both `orientation` and `cacheable`, **Then** both change; a body with neither, or with
   `cacheable` not a boolean, is a 400.
5. **Given** an engine re-uploaded with new settings, **Then** its `cacheable` value is kept; a new engine starts with
   `cacheable` true.
6. **Given** an engine with `cacheable` false, **When** a language list is built, **Then** its apps carry
   `cacheable: false` in their engine settings. (AC4)

---

### User Story 5 - Overrides go with their language (Priority: P3)

**Acceptance Scenarios**:

1. **Given** a language with no content and some override rows, **When** it is deleted, **Then** its override rows are
   deleted with it (in the same transaction on Postgres), and other languages' rows stay. (AC12, Q3)
2. **Given** two override rows for the same language and app key, **Then** the second is refused (unique pair). (AC12)

### Edge Cases

- A language pack whose engine has no engine record (cannot happen through the API: engines are created by their first
  upload and never deleted): the app is listed with `missing-runtime` and no engine settings.
- A book app whose book has no title yet: default title is the book slug (Q1).
- A newer version of a pack that is not ready while an older one is: the newer is chosen; `pack-not-ready` (Q5).
- Off or removed apps still carry their problems, so the Apps tab can show them.
- An empty override title is treated as no title (T12 will validate writes).
- Language code that does not exist: the list is empty (the builder does not read languages; status is T6's job).
- Saved orders need not be consecutive or unique.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (AC1, AC8, AC10): For a language code, the builder lists one app per distinct (engine, book) among that
  language's language packs; a book app is one whose language pack names a book. Overrides without a language pack
  produce no app. No language packs → empty list.
- **FR-002** (AC2, AC3): For each pack slot the builder takes the version chosen by one exported function,
  `pickLiveVersion(versions)`, which returns the version with the highest version number (none for an empty list). No
  other v2 code compares version numbers or reads pack status to decide what is live (Q2). It has its own unit tests.
- **FR-003** (AC4): Each app carries: app key; app id; engine slug and book slug (or none); state `on` | `off` |
  `removed` (no override = `on`); title, the default title and whether the title is the default; saved order (or
  none); chosen packs (item id, kind, version, total bytes or none when not ready) in the order engine, core, language;
  icon (path, size, SHA-256) or none; engine settings (orientation, userType, cacheable, URL template) or none;
  problems; `visible`.
- **FR-004** (AC5): Problems: `missing-runtime` (no engine pack, or no engine record), `missing-book-pack` (book app
  with no core pack for its book), `missing-icon` (chosen language pack has no content-store icon: size or SHA-256
  missing), `pack-not-ready` (one or more chosen packs have no public files; lists their kinds). Listed in that order.
- **FR-005** (AC5, AC6): `visible` is true only when the state is `on` and there are no problems.
- **FR-006** (AC7): The result has the language code, the apps and the number of visible apps.
- **FR-007** (AC9): The result does not depend on the language's status (or on the language record at all).
- **FR-008** (AC11): Order: apps with a saved order first, ascending; then the rest; inside each group by title (locale
  compare), then by app key (plain compare).
- **FR-009** (AC14): Building has no side effects: it only reads packs, engines, books and overrides.
- **FR-010** (AC12): A `language_app_overrides` table: language code, app key, state (default `on`), title (none =
  default), sort order (none = not ordered), updated by, updated at; unique on (language code, app key). Its repository
  is read-only for this feature (find by language), plus the delete-with-language hook (Q3).
- **FR-011** (AC12): Deleting a language deletes its overrides in the same transaction; overrides do not stop a
  language from being deleted.
- **FR-012** (AC13): Engines gain `cacheable` (not null, default true). `GET /api/engines` and `/api/engines/:slug`
  return it; `PATCH /api/engines/:slug` accepts `orientation` and/or `cacheable` (at least one), editor roles only, and
  schedules a rebuild like an orientation change. Re-uploading an engine keeps its value.
- **FR-013**: Every schema change ships as a migration with its down file (`0024`, `0025`), expand-only: the previous
  image keeps working on the new schema.

### Key Entities

- **Language app override** (new): (language code, app key) → state, title, sort order, updated by/at.
- **Engine** (existing): gains `cacheable`.
- **Content item / pack** (existing, read): kind, engine slug, book slug, language code, version, `packBytes`,
  `iconBytes`, `iconSha256`, id.
- **Core / book** (existing, read): engine slug, slug, title.
- **Language app list** (computed, not stored): language code, apps, visible count.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every acceptance scenario above has a passing automated scenario on the mocks; the repository contract and
  migrations also pass on Postgres.
- **SC-002**: For the same data, building the same language twice gives identical results (deterministic order and
  content).
- **SC-003**: Exactly one function in the codebase's v2 path decides which version is live; a test fails if code in the
  feature folder outside it compares versions or reads status.
- **SC-004**: Existing engine API clients keep working: the only change they see is one more field.

## Assumptions

- The builder needs no HTTP route now; T6 (generator) and T12 (Apps tab) wire it into `src/app.ts`.
- Build cost is fine as three or four reads per call (language packs of one language, engine packs, core packs,
  engines, books, overrides); catalogues are small (tens of engines, hundreds of packs).
- `userType` is passed through as stored (free text today); checking it against the v2 enum is the generator's job.
- The URL template is passed through; filling `{lang}` and `{book}` is the generator's job.
- Mock fixtures have no extracted packs (all seeded packs predate spec 028), so the seeded lists show `pack-not-ready`
  and `missing-icon`; scenarios build their own data.

## Out of Scope

- Override write routes and validation (T12); the Apps tab (T13); the preview (T19).
- Writing v2 files (T6, T7); status-based version rules (later, inside `pickLiveVersion`); the one-value status
  migration (T21); backfill of old packs (CLT-205).
- Removing the v1 version chooser `activeItems` (Q2).
