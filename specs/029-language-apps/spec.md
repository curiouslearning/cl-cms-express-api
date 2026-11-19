# Feature Specification: Build a language's app list

**Feature Branch**: `feature/029-language-apps`

**Created**: 2026-11-19 (review fixes applied 2026-11-19: TL, PM, architect)

**Status**: Approved by Miguel 2026-11-19 (Q1 to Q7 accepted as recommended; TL decisions confirmed)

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

**`visible` means "the v2 generator will publish this app".** The builder therefore checks everything the v2 language
file needs (spec 026): packs, icon, a valid user type and a fully filled, absolute game URL. T6 must not need any other
check to decide what to publish.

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
- **State**: `on` (shown when it has no problems), `off` or `removed`. On devices `off` and `removed` are the same: the
  app is not published. For editors (T13) they differ: `off` is "hidden for now" and stays in the language's main list
  with its switch; `removed` is "this app does not belong in this language" and is shown apart (a "Removed" area) with a
  way to re-add it. Neither stops packs being uploaded, and both keep the saved title and order.
- **Ready pack**: a pack whose files were extracted into the public content store at upload (spec 028). Packs uploaded
  before spec 028 are not ready until the backfill (CLT-205) runs.

## Clarifications

### Facts checked in the code (2026-11-19) that correct or sharpen the ticket text

- The last migration on main is `0023_content_item_pack_stats` (the ticket says 0021). This feature adds `0024` and
  `0025`, each with its down file. Existing database tests that name the head migration change with them.
- Version numbers are whole numbers per slot, handed out by the server at upload; "highest version" is a plain number
  comparison (no semver).
- "Ready" is recorded on the pack: `packBytes` is set once its files are in the content store and is empty for packs
  uploaded before spec 028 (spec 028 data-model hand-off note: "CLT-206 AC5 relies on this").
- The icon in the result is the content-store icon written at upload: path `static/icons/<lang pack id>.png`, its size
  `iconBytes` and its `iconSha256`. Packs from before spec 028 have an icon only in the private uploads store.
- Books are the "cores" of an engine. A book has a display title only once its core ZIP was uploaded; a language pack
  can be uploaded with only the book's slug reserved.
- Engines store `userType` as free text and the URL template as free text; the v2 file requires `child` | `parent` |
  `both` and a full URL.
- Since spec 028, an upload whose extraction fails fails as a whole (no item row is created; spec 028 user story 3).
  A new upload therefore cannot create a "not ready" pack; only packs from before spec 028 are not ready.
- The icon is optional on a language upload today (`content-items.uploads.ts` `checkFiles`).
- The repository's convention is "no foreign keys"; rows that exist only for a language are removed with it through the
  languages feature's `deleteDependents` hook (as the library does, spec 019). See Q3.
- The v1 manifests still write `cacheable: true` on every entry; the new engine setting only takes effect through v2.

### Questions answered by Miguel (2026-11-19: every recommended answer, in bold, accepted)

- **Q1. [Accepted by Miguel 2026-11-19]** **Default title.** The ticket says "title (override or default)" but not what the default is. The v2 examples
  (spec 026) use the engine title for a two-tier app ("Feed The Monster") and the book title for a book app
  ("My Family"); the old manifests used "Engine — Book — Language". **Recommended: engine title for two-tier, book
  title for three-tier; the book slug when the book has no title yet (its core was never uploaded).**
- **Q2. [Accepted by Miguel 2026-11-19]** **Scope of "only `pickLiveVersion` chooses versions" (AC3).** The old v1 path already has its own chooser
  (`activeItems` in content-items, used by the v1 manifests and publishing, which reads `status`). **Recommended: the
  rule applies to all v2 code (a test checks a list of folders that T6 and T19 extend); `activeItems` stays untouched
  and is deleted with the v1 path at cutover, not in this ticket.** If Miguel agrees, AC3's wording on the ticket is
  updated to say "v2 code".
- **Q3. [Accepted by Miguel 2026-11-19]** **"FK to languages with delete cascade" (AC12).** The repository has no foreign keys anywhere and the mock cannot
  enforce one. **Recommended: no database FK; the overrides are deleted with their language inside the same delete
  transaction through the existing `deleteDependents` hook. The behaviour is the same (delete language → its overrides
  go), on both the mock and Postgres.** If Miguel agrees, AC12's wording on the ticket is updated.
- **Q4. [Accepted by Miguel 2026-11-19]** **Icon of an old pack.** A language pack uploaded before spec 028 has an icon only in the private store.
  **Recommended: it counts as "missing icon" (and "pack not ready"); the backfill CLT-205 fixes both. No fallback,
  matching the TL decision "missing icon blocks the app".** Consequence: every app built only from pre-028 packs is
  invisible until CLT-205 runs, so T6 publishing must not go live before CLT-205.
- **Q5. [Accepted by Miguel 2026-11-19]** **Newest version not ready, older one ready.** **Recommended: the newest is still chosen and the app shows "pack
  not ready" (no fallback to an older ready version), matching "newest pack wins" (D4). A later status rule can change
  this inside `pickLiveVersion` only.** Since spec 028 this only happens with pre-028 packs (see facts above).
- **Q6. [Accepted by Miguel 2026-11-19]** **A new language pack without an icon hides a live app.** With "newest wins" and "missing icon blocks", uploading
  version 2 of a language pack without an icon hides an app whose version 1 was visible (the icon is optional at upload
  today). A failed extraction cannot cause this any more: spec 028 already fails the whole upload. **Recommended:
  require the icon for every language pack upload (400 "A language pack needs its icon"), as a small extra task
  (T008).** Accepted: T008 is in scope. The builder is unchanged by it.
- **Q7. [Accepted by Miguel 2026-11-19]** **Default titles are the engine or book title, usually in English.** **Recommended: accept for now; the Apps tab
  (T13) labels it "default title" so editors know to set a title in the language.** Translated default titles would
  need per-language titles on books or engines, which is not planned.

### Decisions taken by the TL (confirmed by Miguel 2026-11-19)

- Missing icon blocks the app (no fallback icon).
- `cacheable` defaults to true for every engine, as the old manifests write today.
- A removed app keeps its title and order, so re-adding it restores them.
- Apps without a saved order go after the ordered ones, sorted by title.

### Review decisions (2026-11-19)

- `visible` = "will be published": the builder fills the URL and checks the user type (problem
  `invalid-engine-settings`).
- Problems carry the detail the Apps tab needs (which pack, which book, which setting). The list of problem codes is
  open: consumers must show an unknown code generically, so later tickets can add codes.
- A whitespace-only override title counts as no title.
- `state` is limited to `on` | `off` | `removed` by a database CHECK constraint (a bad value is refused at write time
  instead of silently changing what devices get).
- Override fixtures are mock-only (not seeded into Postgres); T12 owns real writes.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Know which apps a language has and which pack versions they use (Priority: P1)

The generator, the Apps tab and the preview ask for a language's app list and get every app that has a language pack
in that language, each with the newest version of every pack it needs.

**Why this priority**: everything else in manifest v2 (publishing, the Apps tab, preview) is built on this list.

**Independent Test**: from plain inputs holding packs for two engines in one language, build the list and check the app
keys, ids and chosen pack versions.

**Acceptance Scenarios**:

1. **Given** language `en` has a language pack for FTM and one for CRWP book `the-cat`, **When** its list is built,
   **Then** it holds two apps, keys `ftm` and `crwp:the-cat`, ids `ftm::en` and `crwp:the-cat::en`. (AC1)
2. **Given** the FTM engine has versions 1, 3 and 2, and the `en` language pack versions 1 and 2, **When** the list is
   built, **Then** the FTM app's packs are engine v3 and language v2. (AC2)
3. **Given** a book app, **When** the list is built, **Then** its packs are, in this order, the engine pack, the book's
   core pack and the language pack; a two-tier app has the engine and language packs. Each chosen pack has its item
   id, kind, version and size. (AC4)
4. **Given** packs whose `status` differs (one version in production, a higher one in development), **When** the list
   is built, **Then** the highest version is chosen regardless of status. (AC2, AC3)
5. **Given** a language with no language packs, **When** its list is built, **Then** the list is empty and the visible
   count is 0. (AC8)
6. **Given** two languages with the same packs, one active and one draft (or retired), **When** both lists are built,
   **Then** they are equal apart from the language code and app ids. (AC9)
7. **Given** packs of other languages, **When** the list for `en` is built, **Then** only apps with an `en` language
   pack are in it.
8. **Given** an engine with URL template `https://apps.curiouslearning.org/crwp/?book={book}&lang={lang}`, **Then** the
   `crwp:the-cat` app in `en` has URL `https://apps.curiouslearning.org/crwp/?book=the-cat&lang=en`.

---

### User Story 2 - See what blocks an app from being published (Priority: P1)

Each app says whether the generator will publish it (`visible`) and, if not, which problems block it, with enough detail
for the Apps tab to say what to fix.

**Why this priority**: publishing an app with no runtime, no book, no icon or a broken URL breaks the device.

**Independent Test**: build lists from inputs each missing one thing and check the problems and `visible`.

**Acceptance Scenarios**:

1. **Given** a language pack for an engine that has no engine pack, **Then** the app has `missing-runtime` saying the
   engine pack is missing, and is not visible. **Given** no engine record at all, **Then** `missing-runtime` says the
   engine record is missing and the app has no engine settings. (AC5)
2. **Given** an engine whose user type is not `child`, `parent` or `both`, **Then** the app has
   `invalid-engine-settings` naming `userType`, its user type is empty, and it is not visible.
3. **Given** a URL template that is still not filled after `{lang}` and `{book}` are replaced (e.g. `{book}` on a
   two-tier app, or an unknown `{x}`), or that does not give an absolute `http`/`https` URL, **Then** the app has
   `invalid-engine-settings` naming `url`, its URL is empty, and it is not visible.
4. **Given** a language pack for CRWP book `my-family` and no core pack for that book, **Then** the app has
   `missing-book-pack` with book `my-family` and is not visible. (AC5)
5. **Given** the chosen language pack has no content-store icon, **Then** the app has `missing-icon` naming that pack
   (id, kind, version), its icon is empty, and it is not visible. (AC5)
6. **Given** chosen packs with no public files yet (uploaded before spec 028), **Then** the app has one `pack-not-ready`
   per such pack, each naming the pack (id, kind, version), and is not visible. (AC5)
7. **Given** an app with several problems, **Then** all are listed, in the order `missing-runtime`,
   `invalid-engine-settings`, `missing-book-pack`, `missing-icon`, `pack-not-ready` (engine, core, lang).
8. **Given** an app with all packs ready, an icon, valid settings and no override, **Then** it has no problems, state
   `on`, and is visible; its icon has path `static/icons/<lang pack id>.png`, size and SHA-256. (AC4)
9. **Given** a list with three apps of which two are visible, **Then** the result says 2 visible apps. (AC7)
10. **Given** a visible FTM app with `en` language pack v1, **When** v2 is uploaded without an icon, **Then** the
    upload is refused (400 "A language pack needs its icon…"), no v2 exists, and the app stays visible on v1 (Q6,
    T008). The builder still reports `missing-icon` for any chosen language pack without a content-store icon (old
    packs).

---

### User Story 3 - Overrides change state, title and order (Priority: P1)

Editors' saved overrides (written by T12; given as inputs in tests) change an app's state, title and position.

**Why this priority**: the hybrid membership decision (D2) depends on them; T12 only adds the writes.

**Independent Test**: build lists from inputs with override rows.

**Acceptance Scenarios**:

1. **Given** an override with state `off` for `ftm` in `en`, **Then** the FTM app is in the list with state `off` and
   not visible, even with no problems. Same for `removed`. Off and removed apps still carry their problems. (AC6)
2. **Given** an override with a title, **Then** the app's title is that title (trimmed) and "default title" is false;
   without one, or with an empty or whitespace-only one, the title is the default (Q1) and "default title" is true.
   (AC4)
3. **Given** a removed app with a saved title and order, **Then** the result still carries that title and order, so
   re-adding it (T12) restores them.
4. **Given** an override row for `crwp:old-book` in `en` but no `en` language pack for that book any more, **Then** the
   app is not in the list, and building did not change the stored rows. (AC10, AC14)
5. **Given** an `off` override for `ftm` in `en` and the `en` FTM language packs are deleted, **Then** FTM is not in the
   list; **When** an `en` FTM language pack is uploaded again, **Then** FTM is back with state `off` and its saved
   title and order.
6. **Given** apps A (order 2), B (order 1), C ("Zebra", no order), D ("apple", no order), **Then** the order is B, A,
   D, C: saved orders first, ascending; then by title (fixed collation, so "apple" before "Zebra"); then by app key.
   (AC11)
7. **Given** two apps with the same saved order, **Then** they are ordered by title, then app key.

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
   `cacheable: false`. (AC4)

---

### User Story 5 - Overrides go with their language (Priority: P3)

**Acceptance Scenarios**:

1. **Given** a language with no content and some override rows, **When** it is deleted, **Then** its override rows are
   deleted with it (in the same transaction on Postgres), and other languages' rows stay. (AC12, Q3)
2. **Given** two override rows for the same language and app key, **Then** the second is refused (unique pair). (AC12)
3. **Given** a state other than `on`, `off` or `removed`, **Then** the database refuses the row.

### Edge Cases

- A language pack whose engine has no engine record (cannot happen through the API: engines are created by their first
  upload and never deleted): `missing-runtime` (engine record), no engine settings, no URL.
- A book app whose book has no title yet: default title is the book slug (Q1).
- A newer version of a pack that is not ready while an older one is: the newer is chosen; `pack-not-ready` (Q5).
- Two packs of a slot with the same version (cannot happen: versions are allocated atomically): the one with the
  greater item id (plain string order) is chosen, so the result is still deterministic.
- Language code that does not exist: the list is empty (the builder does not read languages; status is T6's job).
- Saved orders need not be consecutive or unique.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (AC1, AC8, AC10): For a language code, the builder lists one app per distinct (engine, book) among that
  language's language packs; a book app is one whose language pack names a book. Overrides without a language pack
  produce no app and are left as they are. No language packs → empty list.
- **FR-002** (AC2, AC3): For each pack slot the builder takes the version chosen by one exported function,
  `pickLiveVersion(versions)`: the highest version number; on equal versions the greater item id; none for an empty
  list. No other v2 code compares version numbers or reads pack status to decide what is live (Q2); a test checks every
  folder in an exported list, which later v2 tickets extend. It has its own unit tests.
- **FR-003** (AC4): Each app carries: app key; app id; engine slug and book slug (or none); state `on` | `off` |
  `removed` (no override = `on`); title, the default title and whether the title is the default; saved order (or
  none); chosen packs (kind, item id, version, size or none when not ready) in the order engine, core, language;
  icon (path, size, SHA-256) or none; engine settings (orientation, user type or none when invalid, cacheable, URL
  template, filled URL or none when invalid) or none when the engine record is missing; problems; `visible`.
- **FR-004** (AC5): Problems, in this order: `missing-runtime` (says engine pack or engine record),
  `invalid-engine-settings` (one per bad field: `userType`, `url`, with the reason), `missing-book-pack` (book slug),
  `missing-icon` (the chosen language pack: id, kind, version; size or SHA-256 missing), `pack-not-ready` (one per
  chosen pack with no public files: id, kind, version; engine, core, lang order). The set of codes is open: consumers
  show unknown codes generically.
- **FR-005** (AC5, AC6): `visible` is true only when the state is `on` and there are no problems. A visible app has
  everything the v2 language file needs (spec 026).
- **FR-006** (AC7): The result has the language code, the apps and the number of visible apps.
- **FR-007** (AC9): The result does not depend on the language's status (or on the language record at all).
- **FR-008** (AC11): Order: apps with a saved order first, ascending; then the rest; inside each group by title (the
  repository's fixed text collation), then by app key (plain string order).
- **FR-009** (AC14): Building has no side effects. Data loading and assembling are separate: assembling is a pure
  function of loaded inputs, and one load can serve many languages (an all-languages run reads once).
- **FR-010** (AC12): A `language_app_overrides` table: language code, app key, state (default `on`, limited to the
  three values), title (none = default), sort order (none = not ordered), updated by, updated at; unique on (language
  code, app key). Its repository is read-only for this feature (find by one, several or all languages), plus the
  delete-with-language hook (Q3).
- **FR-011** (AC12): Deleting a language deletes its overrides in the same transaction; overrides do not stop a
  language from being deleted.
- **FR-012** (AC13): Engines gain `cacheable` (not null, default true). `GET /api/engines` and `/api/engines/:slug`
  return it; `PATCH /api/engines/:slug` accepts `orientation` and/or `cacheable` (at least one), editor roles only, and
  schedules a rebuild like an orientation change. Re-uploading an engine keeps its value.
- **FR-013**: Every schema change ships as a migration with its down file (`0024`, `0025`), expand-only: the previous
  image keeps working on the new schema.
- **FR-014** (Q6): a language pack upload without an icon is refused (400 "A language pack needs its icon…"), with
  nothing stored; engine and book uploads need no icon.

### Key Entities

- **Language app override** (new): (language code, app key) → state, title, sort order, updated by/at.
- **Engine** (existing): gains `cacheable`.
- **Content item / pack** (existing, read): kind, engine slug, book slug, language code, version, `packBytes`,
  `iconBytes`, `iconSha256`, id.
- **Core / book** (existing, read): engine slug, slug, title.
- **Language app list** (computed, not stored): language code, apps, visible count.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every acceptance scenario above has a passing automated scenario on the mocks or plain inputs; the
  repository contract and migrations also pass on Postgres.
- **SC-002**: For the same data, building the same language twice gives identical results (deterministic order and
  content, independent of the machine's locale).
- **SC-003**: Exactly one function in the v2 code decides which version is live; a test fails if code in a listed v2
  folder outside it compares versions or reads status.
- **SC-004**: Existing engine API clients keep working: the only change they see is one more field.
- **SC-005**: Every visible app can be written into a v2 language file that passes the spec 026 validator without
  further checks.

## Assumptions

- The builder needs no HTTP route now; T6 (generator) and T12 (Apps tab) wire it into `src/app.ts`.
- Catalogues are small (tens of engines, hundreds of packs); a load is six parallel reads.
- Seeded mock packs predate spec 028, so the seeded lists show `pack-not-ready` and `missing-icon`; scenarios use their
  own data.
- Dependency for T6: until CLT-205 backfills pre-028 packs, apps built from them are invisible; v2 publishing must not
  go live before CLT-205 (Q4).

## Out of Scope

- Override write routes and validation (T12); the Apps tab (T13); the preview (T19).
- Writing v2 files (T6, T7); status-based version rules (later, inside `pickLiveVersion`); the one-value status
  migration (T21); backfill of old packs (CLT-205).
- Removing the v1 version chooser `activeItems` (Q2); making v1 manifests honour `cacheable`.
