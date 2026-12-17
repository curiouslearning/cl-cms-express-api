# Feature Specification: Manifests in the API (games list, pinned versions, Publish from manifests)

**Feature Branch**: `121-manifests-api` (from `origin/develop` at `a9701c5`)

**Created**: 2026-12-16

**Status**: Decided; building. Written and clarified by the agent from the issues, the living documents and the code.
George (product owner, covering as lead) answered every open question on 16 Dec 2026 (section "Decided by George, 16
Dec 2026"), and on 17 Dec 2026 decided to build without waiting for Tinsley's (product designer) confirmation. The two
items that shape the Manifests page ("For Tinsley to confirm") stay listed as points to tell him; they do not hold up
the work.

**Input**: GitHub issue #121 in curiouslearning/cl-cms-express-api ("F12 · Manifests in the API: games list, pinned
versions, Publish from manifests"), part of #116. Decided on 16 Dec 2026: manifests own the games list again, with
states; manifests pin game versions; #116 is split into #121 (this API foundation), #122 (states and promote), #123
(Manifests page in the web app) and #124 (Apps tab and the language app tools become views of the manifest); both
servers stay (production holds every manifest and staff work there; test is only for trying new CMS versions with
sample data); token writes keep their MCP tools and are fixed through #116; the audit log covers publish, promote and
demote (#63). Roadmap: CMS Product Features, F12 (Manifest manager; not in the staged plan as written, see #116
consequence 3).

**Issue**: #121 in curiouslearning/cl-cms-express-api; the folder number matches it.

**Requirements touched**: rewritten **R-29** (the games list comes from the manifest, with pinned versions; a new
upload changes nothing until someone moves a pin) and **R-30** (hide, retitle, reorder now change the language's
manifest); changed **R-19** (a pinned version cannot be deleted, and the clean-up keeps it), **R-28** (the asset set
comes from the manifest's games; still informational), **R-32** and **R-33** (Publish and its preview build from the
language manifests), **R-38** (new read tools; the language app tools write the manifest), **R-40** (the parent app
contract's wording), **R-44** (the one-time step that turns app lists into manifests) and **R-50** (the content copy
moves manifests). Read and unchanged: R-05, R-09, R-21, R-34, R-36, R-51. Proposed new: **R-52** (the manifest
record) and **R-53** (its games list with pinned versions). See "Requirement ids" below.

---

## 1. What a manifest is (plain language)

A **manifest** is a saved list of games for one language, in the order the app shows them, where each game names the
**exact version** of each of its parts that phones should get.

A game is made of up to three parts, uploaded separately (the "tiers"):

- the **game** itself (its engine: the code, the same for every language),
- for book games, the **book** (its core: the same book in every language),
- the **language pack** (its text, audio and data for this one language).

Every upload of a part gets a new version number (v1, v2, v3…). A manifest **pins** one version of each part: "use
version 4 of the game, version 2 of the book, version 7 of the Swahili language pack". The pin stays where it is until
an editor moves it. Uploading a version 5 of the game does not change any manifest; the manifest only shows that a
newer version is there.

Each manifest also has a **name**, a **purpose**, a **version number of its own** (it goes up by one every time
someone saves a change), and **when it was last changed and by whom**.

Each language has exactly one **language manifest**: that is the one Publish uses to write the language's file for
the parent app. Staff can also keep **other manifests** (for a study or a pilot) with their own list of games; in this
change they are saved and edited, but not published (see section 6).

### Worked example

The Swahili language manifest, after this change:

| | |
|---|---|
| Name | Swahili |
| Purpose | Language manifest |
| Language | Swahili (`sw`) |
| Manifest version | 7 |
| Last changed | 2026-12-16 10:42 by an editor |

| Order | Game | Book | Game version | Book version | Language pack version | Shown as | On? |
|---|---|---|---|---|---|---|---|
| 1 | Feed The Monster | none | v11 (pinned; v12 is newer) | none | v3 | Feed The Monster | on |
| 2 | Curious Reader book player | The Cat | v4 | v2 | v7 | The Cat (Paka) | on |
| 3 | Curious Reader book player | The Dog | v4 | v1 | v2 | The Dog | off |

What happens at the next Publish: the Swahili file lists Feed The Monster and The Cat, in that order, with exactly
these versions; The Dog is in the list but switched off, so it is not published. Feed The Monster v12 was uploaded
last week but does not go out, because the manifest still pins v11. When an editor moves the pin to v12, the next
Publish ships v12.

### How this differs from today

Today (Manifest v2, since November) there is no stored list. Each language's app list is **worked out** every time
from whatever language packs exist: every language pack makes an app, switched on by default, and **the newest
version of every part goes out at the next Publish** (R-29). Staff can only switch an app off, retitle it, reorder it
or remove it (R-30); those choices are saved as small "overrides" on top of the worked-out list.

| | Today | With manifests |
|---|---|---|
| Where the list lives | Worked out from the uploads each time | Saved in the language's manifest |
| Which version goes out | Always the newest upload | The pinned version, until someone moves the pin |
| A new language pack for a new game | Appears at once, switched on, ships at the next Publish | Shown as "available to add"; ships only once an editor adds it (decided, Q1) |
| A new version of a game or language pack | Ships at the next Publish | Shown as "newer version available"; ships once the pin is moved |
| Name, purpose, version, last editor of the list | None | Yes (what Jira CLT-143 asked for) |
| Lists for studies or pilots | None (the old curated manifests were retired from the web app) | Other manifests, saved, not yet published |
| What the phone receives | `static/v2/languages/<code>.json` | The same files, in the same shape |

---

## User Scenarios & Testing *(mandatory)*

The actors are: **editors** (roles admin and user), who change manifests; **contributors**, who can read them; **an AI
assistant** working with a staff member's token; and **Publish**, which a signed-in editor presses.

### User Story 1 - Today's app lists become manifests, and nothing that phones get changes (Priority: P1)

When the new version of the CMS starts for the first time, each language's current app list becomes that language's
manifest: the same games, in the same order, with the same titles and the same on/off choices, each pinned to the
version that today's rule would send at the next Publish. Nobody has to do anything, and what is published does not
move.

**Why this priority**: everything else builds on the manifests existing. If this step changed what phones get, or
what the next Publish would send, staff would ship something they did not choose.

**Independent Test**: take a copy of a database with languages, uploads and Apps-tab choices; note the published
files and the Publish preview; start the new version; check that every language has a manifest matching its old app
list, that the published files were not touched, and that the preview and the files a Publish would write are
exactly the same as before.

**Acceptance Scenarios**:

1. **Given** Swahili has three apps (Feed The Monster on, The Cat retitled "The Cat (Paka)" and moved to first place,
   The Dog switched off) and a fourth language pack whose app was removed, **When** the new version starts, **Then**
   the Swahili manifest lists The Cat, Feed The Monster and The Dog in that order, The Cat keeps its title, The Dog is
   off, and the removed app is not in the manifest.
2. **Given** Feed The Monster has engine versions 10 and 11 and today's next Publish would send v11, **When** the
   manifest is made, **Then** Feed The Monster is pinned to engine v11, and the same rule applies to every book and
   language pack.
3. **Given** the live revision 12 is published, **When** the manifests are made, **Then** no published file is written,
   the live revision is still 12, and the Publish preview shows exactly the changes it showed before (none, if there
   were none).
4. **Given** a language in setup with no language packs, **When** the new version starts, **Then** it gets an empty
   language manifest.
5. **Given** the new version has already made the manifests and an editor has changed one, **When** the server
   restarts, **Then** nothing is made again and the editor's change stays.
6. **Given** an app whose newest language pack is not ready yet (its files are not stored), **When** its manifest entry
   is made, **Then** it is pinned to that version and shows the same "pack not ready" problem it shows today, so it
   still does not ship.

---

### User Story 2 - Publish sends what the language manifests say (Priority: P1)

An editor presses Publish. The CMS writes each language's file from that language's manifest: the games that are on
and have nothing missing, in the manifest's order, with the pinned versions. A newer upload that is not pinned does
not go out.

**Why this priority**: this is the decision of 16 December: pinned versions, not "newest goes live". Without it the
manifest is only a list on a screen.

**Independent Test**: pin a game to an older version, upload a newer one, publish, and read the language file: it
names the pinned version's pack. Move the pin and publish again: it names the new one.

**Acceptance Scenarios**:

1. **Given** Swahili's manifest pins Feed The Monster to engine v11 and v12 exists, **When** an editor publishes,
   **Then** the Swahili file lists Feed The Monster with the v11 engine pack.
2. **Given** that state, **When** an editor moves the pin to v12 and publishes, **Then** the file lists the v12 pack,
   and the preview before that Publish showed the engine change from v11 to v12 for every language that pins v12.
3. **Given** a manifest entry that is off, **When** an editor publishes, **Then** that game is not in the file.
4. **Given** an active language whose manifest has no game that is on and complete, **When** an editor publishes,
   **Then** the language is left out of the index, as today.
5. **Given** an entry with a problem (a missing part, a pack not ready, the game's settings incomplete, a pinned
   version that no longer exists), **When** the preview runs, **Then** the entry is listed under problems and left out
   of the file, and the Publish still goes ahead for everything else.
6. **Given** a study manifest for Swahili, **When** an editor publishes, **Then** it is not published and it does not
   change the Swahili file.
7. **Given** any Publish, **When** it writes the files, **Then** they have the same shape and `schemaVersion` 2 as
   today, and the parent app's sample files stay exactly as they are.

---

### User Story 3 - Editors create and edit a manifest (Priority: P1)

An editor opens a manifest, changes its name or purpose, adds a game, removes a game, switches one off, retitles one.
Every saved change raises the manifest's version by one and records who made it and when. Contributors and AI tokens
with read access can see every manifest.

**Why this priority**: the manifest has to be editable for staff to decide what ships; the Manifests page (#123)
needs these actions.

**Independent Test**: through the API, create a study manifest for Swahili, add two games, retitle one, remove the
other; read it back and check the games, the version (one more per save) and the last editor.

**Acceptance Scenarios**:

1. **Given** an editor, **When** they create a manifest with a name, a purpose of "study" and the language Swahili,
   **Then** it is saved empty at version 1 with them as its last editor.
2. **Given** Swahili has a language pack for The Dog and the manifest does not list it, **When** an editor adds The
   Dog, **Then** it is added at the end, switched on, pinned to the newest ready version of each of its parts, and the
   manifest's version goes up by one.
3. **Given** a game with no language pack in the manifest's language, **When** an editor tries to add it, **Then** it
   is refused and says the language pack is missing.
4. **Given** a manifest that already lists a game (same game and book), **When** an editor adds it again, **Then** it
   is refused as a duplicate.
5. **Given** an editor and another person both loaded version 7, **When** the other person saves first and the editor
   then saves a change based on version 7, **Then** the editor's change is refused with "this manifest changed since
   you loaded it", naming the current version, and nothing of theirs is saved.
6. **Given** a contributor, **When** they try any change, **Then** it is refused (forbidden); they can still read every
   manifest.
7. **Given** a language manifest, **When** an editor tries to delete it or change its language or purpose, **Then** it
   is refused: a language always has its one language manifest. Other manifests can be deleted by an editor.
8. **Given** a new language is created, **When** it is saved, **Then** it gets an empty language manifest at once;
   **and when** a language is deleted (only possible with no content), its manifests go with it.

---

### User Story 4 - Editors order the games (Priority: P2)

An editor puts the games of a manifest in the order the app should show them. The order is saved in the manifest and
Publish uses it.

**Why this priority**: order is part of what ships (the parent app shows apps in file order), but it already works
today through the Apps tab; this story keeps it working through the manifest.

**Independent Test**: reorder three games, publish, read the language file's order.

**Acceptance Scenarios**:

1. **Given** a manifest with A, B, C, **When** an editor saves the order C, A, B, **Then** the manifest lists C, A, B,
   its version goes up by one, and the next Publish writes them in that order (leaving out any that are off).
2. **Given** a manifest with A, B, C, **When** an editor sends an order that leaves one out, names one twice or names a
   game that is not in the manifest, **Then** it is refused and nothing changes.
3. **Given** an entry that is off, **When** the order is saved, **Then** the off entry keeps its place, so switching it
   on later puts it back where it was.

---

### User Story 5 - Editors pin a version and move a pin (Priority: P1)

An editor sees, for each game in a manifest, the pinned version of each part and whether a newer one exists, and
moves a pin to another version (newer or older) of the same part.

**Why this priority**: pinning is the reason for this change. Moving a pin back is also how an editor undoes a bad
game version for one language without a whole rollback.

**Independent Test**: pin Feed The Monster's engine to v11 in Swahili and v12 in English, publish, and check each
language file names its own version.

**Acceptance Scenarios**:

1. **Given** Feed The Monster is pinned to engine v11 and v12 exists, **When** anyone reads the manifest, **Then** the
   entry shows engine v11 pinned and v12 as the newest version, and says a newer version is available.
2. **Given** that state, **When** an editor moves the engine pin to v12, **Then** the entry pins v12, the manifest's
   version goes up by one, and other manifests that pin v11 do not change.
3. **Given** an entry pinned to engine v12, **When** an editor moves it back to v10, **Then** it pins v10.
4. **Given** an editor tries to pin a version that belongs to another game, another book or another language, or that
   does not exist, **Then** it is refused and nothing changes.
5. **Given** a version whose files are not stored yet (not ready), **When** an editor tries to pin it, **Then** it is
   refused and says why.
6. **Given** a two-part game (no book), **When** an editor tries to pin a book version, **Then** it is refused.
7. **Given** someone uploads Feed The Monster engine v13, **When** the upload finishes, **Then** no manifest changes;
   each manifest that lists the game shows v13 as newer.

---

### User Story 6 - A pinned version is deleted, or fails its asset check (Priority: P2)

Old versions get cleaned up, and games are checked against what they need from the language library. A pinned version
must not disappear from under a manifest without anyone noticing, and a failed check must be visible.

**Why this priority**: without a rule here, deleting an old version could silently drop a game from the next Publish.

**Independent Test**: try to delete a pinned version (refused); run the superseded clean-up (the pinned version
stays); read a manifest whose game fails its check (the entry shows it; Publish still goes ahead).

**Acceptance Scenarios**:

1. **Given** Swahili pins Feed The Monster engine v9, **When** an editor tries to delete v9, **Then** it is refused,
   naming the manifests that pin it, and the version stays. (Decided, Q6.)
2. **Given** v9 is pinned and is older than the two newest versions and not used by a recent revision, **When** an
   editor runs the clean-up of superseded versions, **Then** v9 is kept and the clean-up's preview does not list it.
3. **Given** a pinned version is gone anyway (removed before this change existed, or by an operator), **When** anyone
   reads the manifest or the Publish preview, **Then** the entry shows the problem "pinned version missing", it is left
   out of the next Publish, and the rest of the Publish goes ahead.
4. **Given** a game in the Swahili manifest whose asset check against the Swahili library is short, **When** anyone
   reads the manifest, **Then** the entry shows the check's result (complete, warnings, blocking, no requirements, or
   the check could not run), and **When** an editor publishes, **Then** the game still ships: in this change the check
   informs and does not block (R-28). Turning "Promote to QA" off while the check fails is #122.

---

### User Story 7 - Rollback (Priority: P2)

An editor rolls back to an earlier revision, as today. The phones get the earlier files back. The manifests do not
change, so the Publish preview then shows what the next Publish would bring back, and warns that publishing will send
the manifests' current pins again, which may be the very versions just rolled back from.

**Why this priority**: rollback exists today (R-34) and staff rely on it; this change must not break it and must say
what it does to manifests.

**Independent Test**: publish with v11, move the pin to v12, publish, roll back to the first revision; read the files
(v11) and the manifest (still v12) and the preview (shows v11 → v12 again, with the rollback warning naming that
app).

**Acceptance Scenarios**:

1. **Given** revision 12 shipped engine v11 and revision 13 shipped v12 after a pin move, **When** an editor rolls back
   to 12, **Then** a new revision 14 puts revision 12's files back, exactly as today.
2. **Given** that rollback, **When** anyone reads the Swahili manifest, **Then** it still pins v12, and the preview
   shows v11 → v12 as a change the next Publish would make. (Decided, Q7: rollback puts files back and leaves
   manifests alone; to keep v11, an editor moves the pin back.)
3. **Given** any publish or rollback, **When** it is recorded, **Then** the revision also records which manifest (and
   which manifest version) each language file was made from, so the history can say "Swahili, manifest v7".
4. **Given** the live revision is a rollback (revision 14 put back revision 12) and the Swahili manifest still pins
   engine v12, **When** anyone reads the Publish preview, **Then** it carries a warning that says the live files come
   from a rollback to revision 12 and that publishing now will send the manifests' current pins again, and it names
   each app whose pinned versions differ from the rolled-back files (here Feed The Monster in Swahili, engine v11 →
   v12). **And when** an editor moves the pin back to v11, **Then** the preview no longer names that app; the warning
   goes when no app differs, or after the next successful Publish.
5. **Given** the live revision is an ordinary publish, **When** anyone reads the preview, **Then** it carries no
   rollback warning. The warning informs; it never stops a Publish.

---

### User Story 8 - The Apps tab and the AI tools keep working on the same list (Priority: P1)

The web app on `main` and AI assistants still use the language's Apps tab and the five `language_apps_*` tools. Until
#124 changes them, they keep working as they do now, but they now read and write the language's manifest, so there is
one list and not two.

**Why this priority**: if Publish read the manifest while the Apps tab still wrote somewhere else, staff changes in the
Apps tab would silently stop reaching phones. (Decided, Q3.)

**Independent Test**: switch an app off, retitle it and reorder through the Apps tab routes and through the MCP tools;
read the manifest: the same changes are there, and the manifest's version went up.

**Acceptance Scenarios**:

1. **Given** the Apps tab of Swahili, **When** it is read, **Then** it lists the manifest's games in the manifest's
   order with the same fields as today (titles, state, problems, packs, visible), plus the pinned and newest versions,
   and below them the games that have a Swahili language pack but are not in the manifest, shown as "removed".
2. **Given** an app is on, **When** an editor (or an AI with an edit token) switches it off, retitles it or reorders
   the list, **Then** the manifest entry changes the same way and the manifest's version goes up.
3. **Given** an app shown as removed (a language pack, not in the manifest), **When** an editor switches it on,
   **Then** it is added to the end of the manifest, pinned to the newest ready versions.
4. **Given** an app that is on, **When** an editor sets it to removed, **Then** it leaves the manifest.
5. **Given** an AI assistant with an edit token makes any of these changes, **Then** nothing reaches phones until a
   signed-in editor publishes (R-05).

---

### Edge Cases

- **Two editors at once**: a change based on an old manifest version is refused (Story 3, scenario 5); a change with no
  version given is applied to the current one (the Apps tab and the existing AI tools send none).
- **A game's engine record or engine settings are missing or wrong**: the entry shows the same problems as today and
  does not ship; the manifest itself is still saved.
- **A book game whose book was never uploaded in this language's manifest**: it cannot be added (no book version to
  pin); a book game already in the manifest whose book version disappears shows "pinned version missing".
- **A language moves to retired**: its manifest stays and keeps its games; it is not published, as today (only active
  languages are published).
- **A language's manifest is empty**: allowed; the language is simply not published.
- **Very long lists**: a manifest holds at most 500 games (the Apps tab's limit today).
- **The same game in two manifests of the same language** (the language manifest and a study): allowed, each with its
  own pins.
- **Older CMS version started on the new database** (the "previous image"): it ignores manifests and keeps working
  from the app-list choices it knows; see section 4 for what that means for pins.
- **A database copied from an older environment** (R-50 content copy): the manifests are made the first time the new
  version starts on it, by the same step as Story 1.

## Requirements *(mandatory)*

### Functional Requirements

Manifest record (proposed R-52)

- **FR-001**: The CMS MUST store manifests. Each has a name (1 to 200 characters), a purpose (`language`, `study`,
  `pilot` or `other`; see Q5), exactly one language, a version number that starts at 1, and when and by whom it was
  last changed and created.
- **FR-002**: Every language MUST have exactly one manifest with purpose `language`. It is made when the language is
  made (empty) and goes when the language is deleted; it cannot be deleted on its own, and its language and purpose
  cannot change. Its name starts as the language's English display name and an editor can change it.
- **FR-003**: Editors MUST be able to create, rename, re-describe and delete other manifests (study, pilot, other) for
  any language that is not retired.
- **FR-004**: Every saved change to a manifest (its fields or its games) MUST raise its version by exactly one and
  record who and when. A change that changes nothing MUST NOT raise it.
- **FR-005**: A change MAY name the version it was based on; when that is not the current version, it MUST be refused
  as a conflict naming the current version, and nothing MUST be saved.
- **FR-006**: Anyone signed in (contributors and read tokens included) MUST be able to list manifests (filter by
  language and purpose) and read one with its games. Only editors MUST be able to change them.

Games list and pins (proposed R-53)

- **FR-007**: A manifest MUST hold an ordered list of at most 500 games. Each names a game (engine, and book for book
  games), the pinned version of each of its parts (game, book when there is one, language pack in the manifest's
  language), an optional title of its own, and whether it is on or off. A game appears at most once per manifest.
- **FR-008**: Adding a game MUST require a ready language pack for it in the manifest's language (and, for a book game,
  a ready book version and a ready game version); it is added at the end, on, pinned to the newest ready version of
  each part.
- **FR-009**: Moving a pin MUST accept only an existing, ready version of the same part (same game; same book; same
  language), and MUST NOT change any other entry or manifest.
- **FR-010**: Uploading a new version MUST NOT change any manifest. Reading a manifest MUST show, for each part, the
  pinned version, the newest version and whether a newer one exists; and the games that have a language pack in the
  manifest's language but are not in it ("available to add").
- **FR-011**: Reordering MUST name every game of the manifest exactly once; anything else is refused with no change.
- **FR-012**: Reading a manifest MUST show each entry's problems with the same codes as today's app list
  (missing game record or pack, invalid game settings, missing book pack, missing icon, pack not ready) plus "pinned
  version missing", and whether the entry would ship ("visible": on and no problems).
- **FR-013**: Reading a manifest MUST show each entry's asset check result against the manifest's language library
  (the existing per-game check, R-27/R-28). It MUST NOT block anything in this change.

Versions and clean-up (R-19)

- **FR-014**: Deleting a version that any manifest pins MUST be refused, naming those manifests (Q6). The superseded
  clean-up MUST keep every pinned version.

Publish, preview, rollback (R-29, R-32, R-33, R-34)

- **FR-015**: Publish MUST build each language's file from that language's language manifest: the entries that are on
  and have no problem, in manifest order, with the pinned versions. A language is included when it is active and has
  at least one such entry, as today.
- **FR-016**: Other manifests MUST NOT be published in this change.
- **FR-017**: The published files MUST keep today's shape and `schemaVersion` 2 (Q0). The asset set in each language
  file MUST be worked out from the language manifest's games.
- **FR-018**: The Publish preview MUST compare what the manifests would publish with the live revision, as today; a
  moved pin MUST show as a pack change of that app.
- **FR-019**: Each revision MUST record, for each language file, the manifest and the manifest version it was built
  from. Rollback MUST put earlier files back as today and MUST NOT change any manifest (Q7).
- **FR-026**: When the live revision is a rollback, the Publish preview MUST carry a warning that publishing will send
  the manifests' current pins again, naming the rollback's target revision and each app (language, app, and each pack
  whose version differs) whose pinned versions differ from the live files. With no such app, or when the live revision
  is not a rollback, there is no warning. The warning MUST NOT block a Publish. (George's addition to Q7.)

Existing clients (R-30, R-38)

- **FR-020**: The language Apps tab routes and the five `language_apps_*` tools MUST keep their inputs and outputs
  (new fields may be added) and MUST read and write the language's manifest (Story 8; Q3).
- **FR-021**: Two read-only MCP tools MUST list manifests and read one manifest, with the same rules as the REST
  reads; any token (`upload` or `edit`) may call them, and they show the last editor by user id and role, never by
  email. No tool moves a pin or creates a manifest in this change (Q9).
- **FR-022**: Every other reader of a language's app list (the language asset set, the activity library, the Home
  summary, the requirements tools' "app entry for the game", `revisions_get_status`) MUST see the manifest's list.

Migration (R-44)

- **FR-023**: The first time the new version starts, every language without a language manifest MUST get one built
  from its current app list (Story 1): entries for the apps that are not removed, in today's order, today's titles and
  on/off, pinned to the version today's rule would send (the newest). It MUST write no published file, and MUST be
  safe to run again (it makes nothing for a language that has a manifest). It MUST log, per language, that a manifest
  was made and how many games it holds, and a failure for one language MUST stop the start-up rather than leave a
  language without a manifest.
- **FR-024**: While the older app-list choices are still stored, changes to on/off, titles and order MUST also be kept
  there, so that the previous CMS version, if started again, publishes the same games, titles and order (with the
  newest versions, since it knows no pins).
- **FR-025**: The content copy (R-50) MUST move manifests with the rest of a language's content.

### Key Entities

- **Manifest**: a named, versioned list of games for one language, with a purpose. One per language has purpose
  `language` and drives Publish. Attributes: name, purpose, language, version, created and last-changed (when, who).
- **Manifest entry** ("game in a manifest"): one game (engine, optional book) in a manifest, at a position, with the
  pinned version of each of its parts, an optional title, and on/off.
- **Pin**: the link from an entry's part to one uploaded version of that part. Many entries may pin the same version.
- **Revision** (existing): now also records the manifest and manifest version behind each language file.
- **App-list choices** (existing "overrides"): kept in step during the change-over (FR-024), removed later (#124/#45).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a copy of real data, after the first start of the new version, the files a Publish would write and the
  Publish preview are identical, byte for byte, to what they were before; zero published files are written by the
  change-over.
- **SC-002**: 100% of languages have exactly one language manifest after the first start, and after any later language
  is created.
- **SC-003**: After an editor moves a pin and publishes, the language file names the newly pinned version in 100% of
  cases, and an unpinned newer upload is shipped in 0% of cases.
- **SC-004**: Every change to a manifest raises its version by exactly one and records its author; a change based on a
  stale version is refused 100% of the time.
- **SC-005**: The parent app's sample files and the v2 schema checks pass unchanged.
- **SC-006**: The web app on `main` (Apps tab, Publish page, Home) keeps working with no change to it.
- **SC-007**: With today's amount of data (tens of languages, hundreds of games), a Publish and its preview take no
  more than about one and a half times as long as they do today, and reading one manifest answers within a second.

## Assumptions

Marked **(check)** where a reader should confirm it.

- **A1 (decided, Q2)**: "Pinned to the versions that are live" (issue #121) means the version today's rule picks for
  the next Publish (the newest upload, what the code calls the "live version"), not the version in the current live
  revision. The next Publish is exactly what it would have been.
- **A2 (decided, Q11)**: Apps switched **off** today become entries that are off (kept, not shipped); apps **removed**
  today are left out of the manifest and show as "available to add".
- **A3 (decided, Q4)**: Every manifest belongs to exactly one language. A study across several languages is several
  manifests.
- **A4**: Who may edit: editors (admin and user); everyone signed in may read (#116: "every role; changes for
  editors").
- **A5 (decided, Q8)**: A manifest's version counts saved changes; the earlier contents of each version are not stored
  in this change. The published files of every revision are still kept, as today.
- **A6 (check)**: "Reset to automatic" on the Apps tab now means: switch on and drop the title of its own; the game
  keeps its place (an order is always saved in a manifest).
- **A7**: The test server and the production server each make their own manifests from their own data at their first
  start. Nothing is copied between them (#122: no copying after cutover).
- **A8 (check)**: The web app on `main` shows an unknown problem code ("pinned version missing") in a generic way, as
  the API's types say consumers do. Not checked in the web repository.
- **A9**: The language Apps tab keeps listing games with a language pack that are not in the manifest as "removed";
  that is how the web app on `main` already shows them.
- **A10**: Library check results are worked out when read, as today; they are not stored with the manifest.

## Requirement ids

| Id | Change |
|---|---|
| R-19 | Changed: a version a manifest pins cannot be deleted; the superseded clean-up keeps it |
| R-28 | Changed: the asset set comes from the language manifest's games; still informational (#122 changes the blocking) |
| R-29 | Rewritten: each language's games list is its language manifest, each game pinned to a version of each part; a new upload changes nothing until an editor moves a pin; the list shows newer versions and the games available to add; problems as before plus "pinned version missing" |
| R-30 | Rewritten: switching off, retitling, reordering and removing change the language manifest and record who and when |
| R-32 | Changed: Publish builds the language files from the language manifests; each revision records the manifest version behind each file |
| R-33 | Changed: the preview compares what the manifests would publish with the live revision, and after a rollback warns that publishing sends the manifests' current pins again |
| R-38 | Changed: two read tools for manifests; the `language_apps_*` tools read and write the language manifest |
| R-40 | Changed: the parent app contract says each language file is made from that language's manifest (contract 1.2; no format change) |
| R-44 | Changed: the one-time start-up step that turns each language's app list into its manifest |
| R-50 | Changed: the content copy moves manifests |
| R-52 | New: the manifest record (name, purpose, language, version, last change and editor; one language manifest per language; other manifests; read for all, change for editors; stale changes refused) |
| R-53 | New: a manifest's ordered games list with pinned versions (add, remove, on/off, retitle, reorder, move a pin; newer versions and available games shown; problems and asset checks shown) |
| R-36 | Unchanged: the old curated manifests stay as they are until #45 removes them. The name "manifest" is now used by both; see the plan |

## Effect on existing clients

| Client | Effect |
|---|---|
| Published v2 files (`static/v2/index.json`, `static/v2/languages/<code>.json`) | **No shape change**; `schemaVersion` stays 2 (Q0). Only what goes in them changes: pinned instead of newest versions. The parent app does not read v2 yet (#87, #51), so no device is affected. The contract `parent-app-contract.md` moves to 1.2: "a language is the manifest" becomes "each language file is made from that language's manifest"; "no other manifests" becomes "other manifests are not published in this version". The samples do not change. |
| Games | No change (they read gameplay documents and library media, not manifests). |
| REST: `/api/languages/{code}/apps` (5 routes) | Same inputs and outputs; reads and writes the manifest; adds optional fields (pinned and newest versions per pack, manifest id and version). New apps no longer appear "on" by themselves (Q1). |
| REST: new manifest routes | New (list, read, create, edit, delete, add/remove game, order, on/off and title, move a pin). See `contracts/`. |
| REST: content items | `DELETE /api/content-items/{id}` gains a refusal for a pinned version; `GET`/`DELETE /api/content-items/superseded` keep pinned versions. |
| REST: revisions | Same shapes; preview and Publish read manifests; a revision gains a per-language manifest record (new optional field); the preview gains an optional rollback warning (FR-026), also in `revisions_get_status`. |
| REST: `/api/manifests` (old model) | Unchanged; still retiring (#45). |
| MCP | 2 new read tools (58 tools). `language_apps_*` unchanged in shape. `content_items_list`: `newest` keeps its value but no longer means "what the next Publish ships"; a new `pinnedBy` field says which manifests pin a version. |
| Web app on `main` | No change needed: the Apps tab, Publish page and Home keep working. New problem code shown generically (A8). The Manifests page is #123. |
| Game developer spec | Must be revised: "the newest upload ships on the next Publish" and "every language pack makes an app, on by default" are no longer true (sections 11.1, 11.7, 11.8 and the checklist). |

## Out of scope (and which issue owns it)

| Item | Owner |
|---|---|
| Development, QA and Production states; promote and demote; "Promote to QA" off while the check fails; R-28's blocking rule | #122 |
| A token's edit landing in Development and waiting for a person; uploads and live public URLs (R-05) | #122 / #83 |
| The Manifests page, its route and menu item | #123 |
| Whether the Apps tab and `language_apps_*` tools stay editable or become read-only views; removing the old app-list choices table | #124 |
| Removing the old `manifests` and `publishing` features and tables, channels, `/api/manifests` | #45 (rewritten from this spec) |
| Publishing other manifests and how a device asks for them (groups, studies, pilots) | #65 (and #66 for A/B) |
| Logging publish, promote and demote | #63 |
| Logging pin moves (who moved which pin, from which version to which, when), with the other per-change logging (George, Q8) | #118 |
| "Not native reviewed", "Open worklist", "Preview on device" | #40, #41, none |
| The Home page's "manifest failing its cross-check" row | #111 follow-up after #123 |
| Downloading library items to devices ("only these are downloaded") | not planned (contract section 11) |
| Checking that pinned versions of different parts work together | not planned |

## Risks

- **Silent drift between two lists** if the Apps tab or the language app tools kept writing the old choices only.
  Answered by Story 8 / FR-020 (decided, Q3: the work sits here, not in #124).
- **New uploads stop shipping by themselves.** Game teams and staff used to "upload and Publish". After this change an
  upload needs a pin move (or an "add game") first. The game developer spec and the Publish preview must say so, or
  people will think a Publish failed.
- **Rolling back the CMS version** after editors have moved pins: the older version publishes the newest uploads again
  (it knows no pins). The deploy runbook must say so; FR-024 keeps everything else the same.
- **Two things called "manifest"** in the API until #45 removes the old one: names must keep them apart.
- **Concurrent work**: #113 (in progress) changes the MCP tools and their count; this change adds two tools and edits
  `docs/mcp-tools.md` and the developer spec. Merge one at a time (CLAUDE.md, "Merging several branches").
- **Performance of Publish and reads**: Publish today loads every pack once; with manifests it also loads every
  manifest. Expected small (tens of languages, hundreds of games).

## Rough size

About 34 to 40 tasks (two more than before George's decisions: the rollback warning in the preview, its service and
API scenarios, and its line in the documents; the #118 note adds none). Suggested split into three pull requests into
`develop`, all merged before the next `develop` into `main` (nothing is deployed from `develop`, so the in-between
states never reach a server):

1. **Manifest foundation**: tables and their down, repository (mock and Postgres, contract scenarios), the start-up
   step that makes manifests, the service and REST routes, the two MCP read tools, OpenAPI. Publish unchanged.
   About 14 to 16 tasks.
2. **Publish from manifests**: app lists, Publish, preview (with the rollback warning), asset set, Home and the
   requirements tools read manifests; the Apps tab routes and `language_apps_*` tools write the manifest and keep the
   old choices in step; pinned versions protected from delete and clean-up; revisions record the manifest versions;
   content copy. About 14 to 16 tasks.
3. **Documents**: the parent app contract 1.2, the game developer spec, `docs/mcp-tools.md`, then PRD, DEVSPEC and
   TESTSPEC. About 6 to 8 tasks. (Each of 1 and 2 also updates the living documents for what it adds, as the
   constitution requires; 3 holds the developer-facing documents.)

## Decided by George, 16 Dec 2026

George (product owner, covering as lead) took every recommendation, with two additions (Q7 and Q8).

- **Q0. Does the published file format change?** No: the same files, `schemaVersion` 2, built from the language
  manifests; the parent app contract goes to 1.2 (wording only). A version 3 waits for #65.
- **Q1. Is a game's first language pack added to the language manifest by itself?** No: the game shows as "available
  to add" and ships only once an editor adds it (replaces today's "on by default").
- **Q2. What does the change-over pin each game to?** The newest upload (what today's next Publish would send), not
  the version in the live revision.
- **Q3. Where do the Apps tab and the five `language_apps_*` tools write?** The language manifest, in this change.
  This moves #124's "API and MCP" part into #121; #124's body needs an edit to say so (not done here).
- **Q4. Can one manifest hold several languages?** No: one language per manifest.
- **Q5. Which purposes exist?** `language`, `study`, `pilot`, `other`. QA is a state (#122), not a purpose.
- **Q6. What happens when someone deletes a pinned version?** Refused, naming the manifests that pin it; the existing
  "force" does not skip it. Move the pin first.
- **Q7. What does a rollback do to manifests?** Nothing: files come back, manifests stay. **Addition:** after a
  rollback, the Publish preview warns that publishing will send the manifests' current pins again (which may be the
  versions just rolled back from), naming the apps that differ (FR-026, Story 7 scenarios 4 and 5).
- **Q8. Is every manifest version stored?** No: the counter, the last editor, and the manifest version recorded with
  each Publish. **Addition:** pin moves (who moved which pin, when) go into the later audit-log issue #118 (Out of
  scope).
- **Q9. Should tokens get manifest write tools now?** No: two read tools only; write tools come with #122, where a
  token's edit lands in Development.
- **Q10. Where do the new routes live?** A new path, `/api/game-manifests`; #45 may move them to `/api/manifests` once
  the old routes are gone.
- **Q11. Keep "off" as well as "removed"?** Yes: an entry can be off (kept in place, not shipped); today's off apps
  stay off.

### For Tinsley to confirm

To tell Tinsley; George decided on 17 Dec 2026 not to wait for his confirmation before building. Only the two decisions
that shape the Manifests page (#123) and the Apps tab (#124):

1. **"Available to add" replaces "on by default" (Q1).** A new game's language pack no longer appears switched on: the
   page needs a place that lists the games available to add, and an "Add game" action for editors. Today's Apps tab
   on `main` shows such games as "Removed" until #124 changes it.
2. **The rollback warning (Q7 addition).** After a rollback, the Publish page (and later the Manifests page) shows a
   warning that publishing will send the manifests' current pins again, with the apps whose versions differ. Where it
   sits and its wording are the designer's; the API gives the rollback's revision and the list of apps (plan,
   `contracts/rest-api.md`).

## Clarifications

### Session 2026-12-16 (clarify, answered by the agent from the issues, the living documents and the code)

- Q: Who may change a manifest, and who may read it? → A: Editors (admin and user) change; every signed-in role reads,
  tokens included by their permission. Source: #116 ("every role; changes for editors"), R-02, R-38.
- Q: Does an entry pin one version for the whole game or one per part? → A: One per part (engine, core, lang). Source:
  #121 ("the version of each tier (engine, core, lang) it pins").
- Q: Does a new upload change any manifest? → A: No; only moving a pin does. Source: #121 ("A new upload or build does
  not change a manifest until someone moves the pin").
- Q: Does a failed asset check block anything in this change? → A: No. R-28 stays informational here; #122 turns
  "Promote to QA" off while the check fails and revises R-28. Source: #116 decisions, #122.
- Q: Do manifests have Development, QA and Production states in this change? → A: No. #121 is the foundation; the
  state, promote and demote are #122. The seam: Publish here publishes every language manifest (of an active language);
  #122 adds the state and narrows which manifests Publish writes, and adds the promote/demote endpoints. Nothing in
  this change's data model has to be reshaped for that. Source: the brief, #121, #122.
- Q: Does Publish stay human-only? → A: Yes, unchanged (session only; tokens refused). Source: R-05, R-32, #122.
- Q: What happens to the old curated manifests (`/api/manifests`, the old table)? → A: Nothing in this change; they are
  not reused, because their entries track channels and "all-development" and pin only the language pack. #45 is
  rewritten from this spec to remove them. Source: DEVSPEC 27, #45, #121 ("what of the old manifests feature is
  reused").
- Q: Are manifests copied between the test and production servers? → A: No; each server makes its own at its first
  start; after the one-time cutover copy (#84) content is not copied. Source: #122 decisions.
- Q: Does the change-over write published files or start a revision? → A: No. Source: #121 ("no change to what is
  currently published"), FR-023.
- Q: Which tokens may read manifests through MCP, and how is the editor shown there? → A: Any token, like the other
  read tools; the last editor is shown by user id and role, never by email. Source: R-38, DEVSPEC 25.5
  (`revisions_get_status` shows people as id and role).
- Q: Who is stored as "last changed by"? → A: The editor's email, like every other "who" column; REST shows it to
  signed-in staff as other REST reads do. Source: DEVSPEC 8.1.
- Q: What does the start-up step do when it cannot make one language's manifest? → A: It logs and stops the start-up,
  so no server runs with a language that has no manifest (Publish would otherwise leave it out). It logs each manifest
  it makes. Source: DEVSPEC 5.1 (start-up work that must finish before serving), R-45 (JSON logs).
- Q: Is there a speed target? → A: No target exists in the living documents; the spec sets "no more than about one
  and a half times today's Publish and preview time, one manifest read within a second" (SC-007), checked by hand on
  the test server's data. Source: none; agent's default, recorded as such.
- Q: Is `schemaVersion` raised? → A: No (Q0, decided by George), because no field is added, removed or given a new meaning.
  Source: contract section 10, DEVSPEC 23.4.

### Session 2026-12-17 (analyze, answered by the agent from the spec, the plan, the contracts and the code)

`/speckit-analyze` over spec, plan and tasks found no CRITICAL issue (no constitution conflict; every functional
requirement has a task). Its questions and their answers:

- Q: Which error codes do the 400s of the contract use (an order that does not name every entry once; a book pin on a
  two-part game)? → A: The existing `BAD_REQUEST` (`BadRequestError`); no new 400 code. A create with purpose
  `language` is 422 `LANGUAGE_PURPOSE`. Source: contracts/rest-api.md (status only), `src/shared/http/errors.ts`.
- Q: Does `db:seed` or the mock seed hold manifests? → A: No. Every language manifest is made by the start-up step
  (T008), on the mocks and on Postgres alike, so a seeded database and the mock data get the same manifests from the
  same rule. The fixtures file is empty. Source: research R7; plan step 1's "seed" is the registration only.
- Q: What is `newerAvailable` when the pinned version is missing, or no version was pinned (change-over with a missing
  part)? → A: False: there is nothing to move from; the entry shows its problem instead. When the pin is present it is
  true when the newest version (the one rule, `pickLiveVersion`) is another, higher version. Source: FR-010, FR-012.
- Q: Which version does "add a game" pin when the newest upload is not ready? → A: The newest ready version of each
  part (FR-008); `newest` in the view is still the newest of all, so the view then shows a newer version that cannot
  be pinned yet. Source: FR-008, FR-009.
- Q: Who is recorded for a change through an edit token over REST? → A: The token owner's email, as every other write
  through a token. Source: DEVSPEC 8.1, the existing editor routes.
- Q: What if making the empty language manifest fails after a language is created? → A: The create answers the error;
  the language row exists without a manifest until the next start, when the start-up step makes it. Nothing is
  published from a new language before then (it starts in setup). Source: FR-002, FR-023, research R7.
- Q: Where is SC-007 (speed) checked? → A: By hand on a copy of real data before the pull request from `develop` into
  `main` (quickstart section 2, step 5); no task builds load tooling. Source: quickstart, plan "Performance Goals".
- Q: Pull request 1 makes manifests but does not switch Publish; is that state safe? → A: Yes, because nothing is
  deployed from `develop` and pull request 2 merges before the next `develop` into `main` (tasks, "Pull requests").
  In between, Apps tab changes are not reflected in the manifests; the manifests are only read. Source: plan, spec
  "Rough size".
- Q: The plan put the `revisions.manifests` column in the one migration; is it in pull request 1? → A: Yes, as
  data-model.md says (one migration `0036_game-manifests`); the column stays null until T019 fills it.
