# Feature Specification: Manifest states and promote (API)

**Feature Branch**: `122-manifest-states` (from `origin/develop` at `dcdd7c1`)

**Created**: 2026-12-19

**Status**: Decided; building. Written and clarified by the agent from the issue, its comment of 19 Dec 2026, the
living documents and the code. The clarify and analyze answers are the agent's, recorded below with their reasons
(CLAUDE.md: stop only on a real product decision the specs and the issue cannot settle; none was found).

**Input**: GitHub issue #122 in curiouslearning/cl-cms-express-api ("F13 · Manifest states and promote"), part of
#116, after #121 (manifests in the API, merged). Decided on 16 Dec 2026 (issue body) and 19 Dec 2026 (issue comment):
a manifest is in Development, QA or Production; new manifests start in Development; editors (`admin`, `user`)
promote Development → QA and can move QA → Development; Production is reached only through Publish, which stays
human-only; "Promote to QA" is refused while the manifest's cross-check fails (R-28 revised); a live app must never be
able to fetch a manifest that is in Development or QA; promoting writes the manifest's files to a separate QA location
that only a QA build of the parent app is pointed at (the reading contract is to be confirmed with the parent app
team). Each promote and move back is an event #63 will log. Roadmap: CMS Product Features, Stage 3, **F13**
(environment tags).

**Issue**: #122 in curiouslearning/cl-cms-express-api; the folder number matches it. This folder is the API part; the
Manifests page (the three steps and the promote action) is the web part, #123.

**Requirements touched**: new **R-55** (manifest states, promote and move back, the QA location); revised **R-28**
(a failing cross-check blocks "Promote to QA"; Publish is still not blocked); changed **R-32** (Publish writes only
languages whose language manifest is in QA or Production, and moves those in QA to Production), **R-33** (a new drop
reason in the preview), **R-52** (new manifests start in Development; a manifest in QA cannot be changed), **R-05**
(promote and move back of a manifest are session-only).

## How it works today, and what changes

Today (after #121) every language has one language manifest; Publish writes each active language's file from it, and
a change to it ships at the next Publish. Study, pilot and other manifests are saved, not published. There is no
state.

After this change every manifest has a **state**: `development`, `qa` or `production`.

| | Development | QA | Production |
|---|---|---|---|
| How a manifest gets there | Created (new language, new study); moved back from QA | Promote (editor, session) from Development, cross-check passing | Publish (editor, session) of a language manifest in QA; every manifest that existed before this change |
| Can it be changed | Yes | **No**: move it back first | Yes; the change ships at the next Publish, as today |
| Published to the live files | No | At the next Publish, which moves it to Production | Yes |
| In the QA location | No | Yes | No |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - What ships today keeps shipping (Priority: P1)

The migration gives every existing manifest the state Production. Publish goes on writing exactly what it wrote
before: every active language with a visible game.

**Why this priority**: the apps in the field depend on the live files; a state rule that dropped a language from them
would take content away from learners.

**Independent Test**: on a database with language manifests made before this change, run the migration, read every
manifest (state `production`), publish, and compare the files with a publish before the migration: identical.

**Acceptance Scenarios**:

1. **Given** manifests stored before the migration, **When** the migration runs, **Then** each has the state
   `production`.
2. **Given** the previous image still running on the new schema, **When** it makes a manifest (it does not know the
   column), **Then** the manifest is `production`, as everything that image publishes is.
3. **Given** a language without a language manifest at start-up, **When** the change-over step makes one from its app
   list, **Then** it is `production` (the change-over keeps what the language ships).
4. **Given** language manifests in Production, **When** an editor changes one, **Then** it stays in Production and the
   change ships at the next Publish, as today.

---

### User Story 2 - A live app never sees Development or QA (Priority: P1)

Publish writes a language's file only when its language manifest is in QA or Production. Promote and move back write
only under the QA location, never under `static/v2/`, and the live files never name the QA location.

**Why this priority**: the hard requirement of the issue.

**Independent Test**: make a language with games, keep its manifest in Development, publish: the language is not in
`static/v2/index.json` and has no file. Promote it: nothing under `static/v2/` changes, a file appears under the QA
location. Publish: the language appears in the live files and its manifest is in Production; the QA file is gone.

**Acceptance Scenarios**:

1. **Given** an active language with visible games whose language manifest is in Development, **When** an editor
   publishes, **Then** the language is not in the index and no file of it is written; the preview does not count it
   and, if it is live, shows it dropped with the reason `manifest-in-development`.
2. **Given** that manifest, **When** an editor promotes it, **Then** no object under `static/v2/` is written or
   removed, and its file is written under the QA location.
3. **Given** a language manifest in QA, **When** an editor publishes, **Then** the language's file is written to the
   live files, the manifest is in Production afterwards, and its QA file is removed.
4. **Given** a study manifest in QA, **When** an editor publishes, **Then** it is not published and stays in QA
   (other manifests are not published, #65).
5. **Given** the QA location configured inside `static/v2/`, **When** the CMS is built, **Then** it refuses to start.
6. **Given** any publish, **When** its files are written, **Then** none of them names the QA location.

---

### User Story 3 - Promote to QA, and move back (Priority: P1)

An editor with a session promotes a manifest from Development to QA once its cross-check passes, and can move it back.

**Independent Test**: promote a manifest whose games all pass their asset check; it is in QA with its file in the QA
location and the QA index lists it. Move it back; it is in Development, its file is gone, the index no longer lists it.

**Acceptance Scenarios**:

1. **Given** a manifest in Development whose visible games all pass their check, **When** an editor (`admin` or
   `user`) with a session promotes it, **Then** it answers 200 with the manifest in `qa`, its version unchanged, and
   `static/qa/manifests/<id>.json` and `static/qa/index.json` are written.
2. **Given** a visible game whose check is `blocking` or `check-failed`, **When** an editor promotes, **Then** 409
   `CROSS_CHECK_FAILED` naming each failing game; nothing changes.
3. **Given** a manifest with no visible game, **When** an editor promotes, **Then** 422 `NOTHING_TO_PROMOTE`.
4. **Given** a manifest in QA or Production, **When** an editor promotes, **Then** 409 `MANIFEST_NOT_IN_DEVELOPMENT`.
5. **Given** a stale `expectedVersion`, **When** an editor promotes, **Then** 409 `MANIFEST_CHANGED`.
6. **Given** a manifest in QA, **When** an editor moves it back, **Then** 200 with the manifest in `development`, its QA
   file removed and the QA index rewritten; moving back a manifest not in QA is 409 `MANIFEST_NOT_IN_QA`.
7. **Given** a bearer token (any scope), **When** it promotes or moves back, **Then** 403 `FORBIDDEN` (session only); a
   contributor gets 403.
8. **Given** a manifest in QA, **When** anyone changes it (rename, games, pins, order, the Apps tab, delete), **Then**
   409 `MANIFEST_IN_QA` and nothing changes.

---

### User Story 4 - The events #63 will log (Priority: P2)

Each promote, move back and Publish-to-Production calls a port with what happened, so the audit log (#63) can record
it without changing this feature.

**Acceptance Scenarios**:

1. **Given** the port wired, **When** an editor promotes, moves back, or a Publish moves a manifest to Production,
   **Then** it is called once with the manifest id, language, purpose, version, from, to, the action (`promote`,
   `move-back`, `publish`), the outcome `succeeded`, who and when.
2. **Given** the port wired, **When** a promote or move back of an existing manifest is refused (4xx) or fails (5xx or
   unexpected), **Then** it is called once with the outcome `refused` or `failed` and the reason: the code and message
   the caller got (`INTERNAL_ERROR`, `Internal server error` for an unexpected error, never its own text). An unknown
   manifest is not reported (review M2).

---

### User Story 5 - New manifests start in Development (Priority: P2)

**Acceptance Scenarios**:

1. **Given** an editor, **When** they create a study manifest, **Then** it is in `development`.
2. **Given** a new language, **When** it is created, **Then** its language manifest is in `development`, and it is not
   published until promoted to QA and published.

---

### User Story 6 - Reading the state (Priority: P2)

**Acceptance Scenarios**:

1. **Given** any manifest, **When** it is read over REST or MCP, **Then** its summary carries `state`.
2. **Given** `?state=qa` on the list (or `state` on `game_manifests_list`), **When** read, **Then** only manifests in
   QA are listed.

### Edge Cases

- **Publish and a move back at the same time** (review M1): the Publish read the manifest in QA and wrote it live; the
  move back committed before Publish recorded, and an editor may have changed it and promoted it again since. Publish
  moves a manifest to Production only when it is still in QA at the version Publish wrote; otherwise its state is kept
  and a warning logged (`a published manifest changed since Publish read it: its state is kept`). A version that never
  passed this Publish (or the cross-check, after a move back and an edit) is never made Production, so the next Publish
  cannot ship it unchecked. The live files hold the version written until the next Publish.
- **A Publish whose state update fails** (the files are live, the revision recorded): logged as an error; the
  manifest stays in QA, which Publish still treats as publishable, so the next Publish moves it.
- **Rollback**: puts back files of a revision; changes no state. Every language file of a published revision was
  made from a manifest in QA or Production, and no manifest leaves Production.
- **A language deleted while its manifest is in QA**: its manifests go (R-52); the QA index is rewritten at the next
  promote, move back or Publish; until then it may list the gone manifest, whose file stays. A QA build only.
- **A retired or draft language's manifest in QA**: Publish does not publish it (only active languages are
  published); it stays in QA.
- **Promote while the QA write fails**: nothing changes (the state is stored only after the file is written); 503
  `SERVICE_UNAVAILABLE`.
- **Promote whose database commit fails after the QA file was written** (review L2): the manifest stays in Development;
  its QA file stays behind, not listed in the index (rewritten only after a stored change), and is replaced by the next
  promote. Harmless: a QA build reads the index.
- **Move back whose database commit fails** (review L2): the file is removed only after the state is stored, so the
  manifest stays in QA with its file and its index entry. A file that cannot be removed after the state is stored is
  logged (`a moved back manifest could not be removed from the QA location`); the move back stands, the index rewritten
  next no longer lists the manifest, and the next promote replaces the file.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every manifest MUST have a state, `development`, `qa` or `production`, stored with it.
- **FR-002**: The migration MUST give every existing manifest `production`; the column default MUST be `production` so
  the previous image's inserts keep publishing (expand/contract).
- **FR-003**: Manifests created by an editor, and a new language's language manifest, MUST start in `development`.
  The start-up change-over MUST make missing language manifests in `production`; once its step is recorded, a
  language manifest made at a later start for a language that has none (its create failed to make it) MUST start in
  `development`, the same state a read of the language gives it first (review L3).
- **FR-004**: `POST /api/game-manifests/:id/promotion` MUST move a manifest from Development to QA: session only,
  `admin` or `user`; optional `expectedVersion`; refused while a visible game's check is `blocking` or
  `check-failed` (409 `CROSS_CHECK_FAILED`, `details.games`), when no game is visible (422 `NOTHING_TO_PROMOTE`), when
  not in Development (409 `MANIFEST_NOT_IN_DEVELOPMENT`).
- **FR-005**: `POST /api/game-manifests/:id/demotion` MUST move a manifest from QA to Development: session only,
  `admin` or `user`; optional `expectedVersion`; 409 `MANIFEST_NOT_IN_QA` otherwise.
- **FR-006**: No route MUST set `production`; Publish is the only way there.
- **FR-007**: Promote MUST write the manifest's file to the QA location before its state is stored, and rewrite the
  QA index after; move back MUST store its state first, then remove the file (a failure logged, the move back
  stands) and rewrite the index (review L2).
- **FR-008**: The QA location MUST be one configurable root (default `static/qa`), outside `static/v2/`; building the
  CMS with a root inside `static/v2/` MUST fail.
- **FR-009**: Publish MUST write a language's file only when the language is active, has a visible game, and its
  language manifest is in QA or Production (the builder without manifests keeps the previous rule).
- **FR-010**: After a Publish is recorded, every manifest it wrote a file from that is still in QA at the version it
  wrote MUST be in Production; its QA file removed, the QA index rewritten, and the event emitted. One whose state or
  version changed meanwhile keeps its state (logged). A failure there MUST be logged and MUST NOT fail the
  Publish. Rollback MUST change no state.
- **FR-011**: Any change of a manifest in QA (name, description, games, pins, order, the Apps tab and the
  `language_apps_*` tools, delete) MUST be refused with 409 `MANIFEST_IN_QA`.
- **FR-012**: A change of a manifest in Production or Development MUST keep its state.
- **FR-013**: Promote, move back and Publish-to-Production MUST call the optional state-change port once each with
  `{ manifestId, langCode, purpose, version, from, to, action, outcome, actor, reason, at }`; `actor` is the signed-in
  person's `{ userId, email }` (Publish's `{ email }`); a refused or failed promote or move back of an existing manifest
  calls it too, with `outcome` `refused` or `failed` and `reason` `{ code, message }` as the caller got them (review
  M2). The audit log's wiring (#63, in `src/app.ts`) maps `move-back` to `demote` and does not record `publish` (the
  Publish has its own entry).
- **FR-014**: Summaries (REST and MCP) MUST carry `state`; the REST list and `game_manifests_list` MUST filter by it.
- **FR-015**: The preview MUST give the drop reason `manifest-in-development` for a live language whose language
  manifest is in Development (active language).

### Key Entities

- **Manifest state**: `development` | `qa` | `production`, a column of `game_manifests`.
- **QA location**: `<root>/manifests/<manifest id>.json` (a v2 language file made from the manifest, `revision` = the
  manifest's version, no `assets`) and `<root>/index.json` (the manifests in QA).
- **State change event**: what the port receives (FR-013).

## Success Criteria *(mandatory)*

- **SC-001**: After the migration, a Publish writes byte-identical files to one before it (same data).
- **SC-002**: In every scenario, no object under `static/v2/` is written by promote or move back, and no Publish writes
  a language whose manifest is in Development.
- **SC-003**: A bearer token cannot promote or move back (403 in 100% of the scenarios).

## Assumptions

- **A1**: The cross-check is the asset check `include=checks` already gives each game (`blocking` = a needed library
  asset is missing). A game that is off, or has a problem, does not ship and is not checked for the gate.
- **A2**: The QA location is in the same content bucket as the live files, under its own root; a QA build of the parent
  app is pointed at `<root>/index.json`. The bucket is public like the live files: "never given" means no live file
  names it. Whether the parent app team wants another shape is open (contract document, section QA).
- **A3**: QA files are written with `Cache-Control: no-cache`, so no CDN purge is needed.

## Clarifications

### Session 2026-12-19 (answered by the agent; reasons given)

- Q: What state are the existing language manifests in after the migration? → A: **Production**. They are what
  ships today; anything else would drop every language from the next Publish.
- Q: What does Publish do to a manifest's state? → A: It writes the language manifests in QA or Production (active
  languages with a visible game) and then moves those in QA to **Production**. Development manifests are not
  published. Other manifests are never published (#65), so they stay where they are.
- Q: Can a manifest in Production still be edited, and what does that do to its state? → A: **Yes, and it stays in
  Production**; the change ships at the next Publish, which stays human-only. This is today's behaviour exactly
  (an Apps tab change ships at the next Publish). Moving it to Development on edit would drop the language from the
  next Publish (Development is never published) or need Publish to carry the last live file forward, which is new
  behaviour nobody decided. Noted for the product owner as a possible later step.
- Q: Can a manifest in QA be edited? → A: **No** (409 `MANIFEST_IN_QA`); move it back first. QA then always holds
  exactly what was promoted and passed the cross-check, and the QA files never go stale. Nothing ships from QA
  without a Publish, so this changes nothing live.
- Q: Who may promote and move back: tokens too? → A: **Editors with a session only**. The decision names editors
  (people); #83's rule is that a token's edit waits for a person, and moving a manifest on is that person's act.
  The old model's promote and demote are session-only too (DEVSPEC 6.3).
- Q: Which games does the cross-check gate look at, and what about a check that cannot run? → A: The visible games
  (on, no problem): only they ship. `blocking` refuses; `check-failed` refuses too (it cannot be shown to pass);
  `warnings` and `no-requirements` pass.
- Q: May an empty manifest (no visible game) be promoted? → A: No, 422 `NOTHING_TO_PROMOTE`: a QA build would have
  nothing to load (Publish leaves out a language with no visible game for the same reason).
- Q: Does promote raise the manifest's version or its "last change"? → A: No. The version counts changes of the
  list; the state is not one (Publish records manifest versions, the QA file carries the version). Who promoted, and
  when, is the event's (#63).
- Q: Where is the QA location, and what is in it? → A: One root in the content bucket, default `static/qa`, passed
  to `buildCms` (`qaRoot`) and checked to be outside `static/v2/`: `manifests/<id>.json` (the language file format,
  made the way Publish makes one, `revision` = manifest version) and `index.json`. The parent app team confirms or
  changes this; the contract document says so.
- Q: Should the promote check that every pack and icon exists in the bucket, as Publish does? → A: No: a QA build
  shows a missing file, and Publish still checks before anything goes live.

### Decisions of the project owner (2026-12-19)

Four questions the agent left open were decided by the project owner on 19 December 2026:

1. **A manifest in Production stays editable and stays in Production**; the edit ships at the next Publish (today's
   behaviour, FR-012). Sending every edit of a live manifest back through QA is left for a later issue.
2. **New languages and editor-made manifests start in Development** (FR-003). There is no screen to promote them yet,
   so this API part is **not released to `main` on its own**: it may merge into `develop`, and it is released together
   with its web part (#123: the state chips, Promote and Move back).
3. **Publish ships every language manifest in QA at once**, including ones another editor promoted (FR-009, FR-010).
   Accepted for now; choosing the languages of one Publish is a later issue.
4. **The QA files are in the public bucket and the QA index lists every manifest in QA.** This is settled with the
   parent app team together with the QA location (`parent-app-contract` section 17, still "to be confirmed") before
   the release; it does not block building. The public visibility of the QA index is part of that question.

### Analyze (2026-12-19)

- Coverage: every FR maps to a task with scenarios (tasks.md); FR-009 and FR-010 are covered at the service level
  (revisions, v2-publish) and the API level (the hard requirement feature).
- Terminology: "move back" (issue) = REST `demotion` (the route name the old model used); the event action is
  `move-back`.
- No constitution conflict: session-only routes use `requireSession()` like Publish; the migration is expand only
  (a column with a default and a check), with its guarded down.

## Out of scope

- The Manifests page, its three steps and the promote action (#123).
- The audit log itself (#63): only the port.
- Publishing other manifests and how a device asks for them (#65).
- A token's edit landing in Development and waiting for a person (#83): edits keep their state (FR-012).
- Copying between servers (#84): the content copy carries the column like any other.
