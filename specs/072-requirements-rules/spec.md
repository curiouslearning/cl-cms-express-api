# Feature Specification: Requirements rules, their missing tests, and the language asset set rule

**Feature Branch**: `issue-72` (from `origin/main` at `2cc80f2`)

**Created**: 2026-12-10

**Status**: Ready (clarified: Bernhard chose the defaults on 2026-12-10; see Clarifications)

**Input**: Git Issue #72 "Requirements and the language asset set: rules and missing tests" and the work brief written
from it on 2026-12-10. No Jira ticket is known for it.

**Issue**: #72 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: R-26, R-27 (the requirements routes: scope check, tests; activation kept as it is), R-28 (the
asset set rule: wording only), R-30 (removed apps: the tool's text only). R-38 is unchanged: one of its tools is
reworded. No new requirement id.

**Scope**: the API only. The web app reads a 404 by its status, not its message (`RequirementsBuilderPage.tsx`), and
shows the asset set the API sends, so it doesn't change. Infra doesn't change. No table, column or migration.

## Overview

The requirements feature (an admin's list of what a language's library must hold for a game or a book) has routes and
a Postgres store, but not the test layers every other feature has: no repository contract that the in-memory store and
Postgres both pass, and no scenarios that call its routes through HTTP. Three of its routes (read the list, read one
version, activate a version) answer an unknown game with "No requirements for …" or "No version N for …" instead of
naming the unknown game or book, as its other six routes do. Two texts also say something the code doesn't do: the
developer note on language asset sets says only apps that Publish ships count, and the MCP tool that switches an app
off or removes it says a removed app drops out of the list.

This change adds the missing tests, makes the three routes name an unknown game or book, and makes the texts say what
the code does. It keeps two rules as they are, by decision: when a list's version activates itself, and which content
counts in a language's asset set.

## Words used in this spec

- **List**: a requirements list, either an engine's (a game's) or a book's (added on top of its engine's).
- **Scope**: whose list: an engine, or one book of an engine. Every route exists under both bases, `/:slug` and
  `/:slug/cores/:core` (9 routes × 2 = 18 operations).
- **Version**: a saved list, numbered 1, 2, … per scope, never changed. Its source is `admin`, `import` (a file an
  admin imported by hand) or `package` (the file inside an uploaded engine or book ZIP).
- **Active version**: the one in force; set by an activation. An engine with no active version uses its built-in
  draft if it has one (only `ftm`).
- **Asset set**: the language-library items a language's apps use, listed in the language's published file.
- **Content document**: a live gameplay data document of a language (the schema-builder apps).

## Clarifications

### Bernhard's decisions (2026-12-10: "Use the defaults")

- Q: The issue says a revision 1 that came from a ZIP blocks later saves from activating themselves. Should a later
  admin save activate itself when nothing is active? → A: **No, the rule stays as documented** (DEVSPEC
  20.2, spec 030 FR-007 and research R3). The rule used to be "a save activates itself when nothing is active"; it was
  changed on purpose, because then an admin's save made on top of a ZIP's unapproved list went live without anyone
  approving it, and anyone who can upload a ZIP can bring a list in. An admin activates once, and from then on lists
  work as usual. Already tested: "A save on top of a ZIP's version that nobody activated waits for an admin".
- Q: Which content counts in a language's asset set: only content of apps that Publish ships, or every live content
  document of the language? → A: **every live content document, as the code does.** The code, DEVSPEC 22,
  spec 033 (FR-004) and the published game developer spec (section 8.4) all say this. Two sentences of
  `docs/language-asset-sets.md`, the short wording of R-28 and, found in the QA review, the route's summary in
  `docs/openapi.yaml` and the opening comment of `src/features/language-assets/index.ts` say "published apps"; they
  are aligned to the code. The published language files don't change.

### Settled from the code and the living documents (2026-12-10)

- Q: Syllables, sentences and phonemes that content uses: should they join the set? → A: There are none to add. A
  content document can point only at letters, words and sounds (`REFERENCE_KINDS` in the apps feature); a sound adds
  its letter (CLT-130's rule). Syllables, phonemes and sentences join the set only through a requirements rule. The
  library asks for syllable and sentence uses, but no content can make one. The documents say so.
- Q: Which messages for an unknown game or book? → A: The ones the other routes already give: 404
  `Unknown engine "<slug>"`, and 404 `Unknown book "<book>" for engine "<slug>"`. The status stays 404.
- Q: In which order are the checks made on reading a version or activating one? → A: The game and book first, then the
  version. "No version N for …" stays for a known game or book.
- Q: `ftm`'s built-in draft when the CMS has no `ftm` engine record? → A: 404 `Unknown engine "ftm"`, as its check
  already answers. Every CMS has the record (fixtures, seed, test VM).
- Q: The MCP tool `requirements_get` for an unknown game? → A: Still `NOT_FOUND` with its next step; only the message
  inside changes.
- Q: Two saves at the same moment? → A: Not in the repository contract: the in-memory store can't race, so the two
  can't be held to the same outcome. Postgres keeps refusing the second (409); nothing changes there.
- Q: What does a removed app do? → A: It stays in the language's app list (not visible, not published), keeps its
  title and saved order, is left out of a reorder, and comes back with "on". DEVSPEC 21 already says so; only the
  tool's texts change.
- Q: Folder and commit scope? → A: `specs/072-requirements-rules/`, scope `requirements-rules`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The requirements store behaves the same in memory and on Postgres (Priority: P1)

Developers rely on the in-memory store in the quick tests and on Postgres everywhere else. A contract both must pass
shows they number, list and find versions and activations the same way.

**Why this priority**: the constitution requires it for every feature (Principle III), and the TESTSPEC lists its
absence as a gap.

**Independent Test**: `requirements.repository.feature` on the in-memory store (`npm test`) and on Postgres
(`npm run test:db`).

**Acceptance Scenarios**:

1. **Given** no versions, **When** an engine's list, one of its books' lists and another engine's list are saved,
   **Then** each starts at revision 1, and the next save of the engine's list is revision 2.
2. **Given** three versions of a list, **When** they are listed, **Then** they come newest first; **When** revision 2
   is looked up, **Then** it is found; **When** revision 9 is looked up, **Then** nothing is found.
3. **Given** a saved version with a note, rules (a filter, validations, "all must pass"), a source, a time and an
   author, **When** it is read back, **Then** every field is as saved.
4. **Given** three activations of a list, **When** they are listed, **Then** they come newest first, each with its
   revision and the revision it replaced.
5. **Given** an engine's list and its book's list, **Then** neither sees the other's versions or activations.
6. **Given** a version read back, **When** the copy is changed, **Then** the stored version is not.

---

### User Story 2 - An unknown game or book is named on every route (Priority: P1)

Staff and Claude get the same answer for a mistyped game or book whichever route they call.

**Why this priority**: the documented contract (spec 030) says so, and today three routes say "No requirements" or
"No version" for a game that doesn't exist.

**Independent Test**: the service scenarios in `requirements.lists.feature`, then the same through HTTP in User
Story 3.

**Acceptance Scenarios**:

1. **Given** no engine "nope", **When** its list is read, one of its versions is read, or an admin activates one of
   its versions, **Then** each answers 404 `Unknown engine "nope"`.
2. **Given** the engine "crwp" without a book "nope", **When** that book's list is read, one of its versions is read,
   or an admin activates one, **Then** each answers 404 `Unknown book "nope" for engine "crwp"`.
3. **Given** a known engine with no list in use, **When** its list is read, **Then** it is still 404
   "No requirements for …"; **When** a version it doesn't have is read or activated, **Then** it is still 404
   "No version N for …".
4. **Given** an MCP token, **When** `requirements_get` names an unknown engine, **Then** it is `NOT_FOUND` with the
   same next step as before.

---

### User Story 3 - Every requirements route is tried through HTTP (Priority: P1)

The routes the web app's Asset requirements pages call (save, versions, activate, log, check, dry run, import) are
tried as a client calls them, on the in-memory stores and on Postgres.

**Why this priority**: today only the MCP feature calls two of them over HTTP; activate, import, dry run, the version
list and the log never are.

**Independent Test**: `requirements.api.feature`, in `npm test` and in `npm run test:db`.

**Acceptance Scenarios** (each under the engine base and the book base unless it says otherwise):

1. **Given** someone signed in with any role, **When** they read the list, the versions, one version, the log or a
   check, **Then** they get the answer; **When** an editor who isn't an admin, or a contributor, saves, activates,
   dry-runs or imports, **Then** 403; **Given** nobody signed in, **Then** 401.
2. **Given** no list, **When** an admin saves one, **Then** 201 with revision 1, active, and reading the list gives it.
3. **Given** version 1, **When** an admin saves again, **Then** 201 with revision 2, not active; **When** the admin
   activates it, **Then** 200, and the list and the check use it; **When** the admin activates it again, **Then** the
   log gains nothing.
4. **Given** versions 1 and 2, **When** the versions are read, **Then** newest first, each with its rule count;
   **When** version 1 is read, **Then** its rules.
5. **Given** versions 1 and 2, **When** an admin saves starting from version 1, **Then** 409
   `REQUIREMENTS_REVISION_CONFLICT` with `latestRevision` 2.
6. **Given** a list with two rules sharing a key, or an engine list with no rule, **When** it is saved, **Then** 400
   and nothing is stored.
7. **Given** any list, **When** an admin dry-runs rules in a language, **Then** 200 with the check and no version is
   stored.
8. **Given** no list, **When** an admin imports a file, **Then** 201 `created: true`, source `import`, active; **When**
   the same rules are imported again, **Then** 200 `created: false` and no new version.
9. **When** any of the 18 operations names an unknown engine, or a known engine with an unknown book (with a valid
   body where it takes one), **Then** 404 with User Story 2's message.
10. **Given** a revision that isn't a whole number from 1, **When** a version is read or activated, **Then** 400.

---

### User Story 4 - The app-state tool says what a removed app does (Priority: P2)

Claude reads the tool's description before switching an app. It must not tell a person that a removed app has left
the list when it is still there.

**Why this priority**: a wrong description misleads Claude and, through it, staff; the behaviour is right.

**Independent Test**: `language-apps.write.mcp.feature` checks the listed tool's description.

**Acceptance Scenarios**:

1. **Given** an edit token, **When** the tools are listed, **Then** `language_apps_set_state`'s description and its
   `state` field say a removed app stays in the list, isn't published, keeps its title and order, is left out of a
   reorder, and comes back with "on".
2. **Given** the catalogue `docs/mcp-tools.md`, **Then** its `language_apps_set_state` entry says the same.

---

### User Story 5 - The asset set's rule reads the same everywhere (Priority: P3)

A game developer reading `docs/language-asset-sets.md`, and anyone reading the PRD, learns the rule the CMS applies.

**Why this priority**: texts only; the files games read don't change.

**Independent Test**: read the two texts against DEVSPEC 22 and the developer spec's section 8.4; the existing
language-assets scenarios pass unchanged.

**Acceptance Scenarios**:

1. **Given** `docs/language-asset-sets.md`, **When** a developer reads how the set is filled, **Then** it says: a
   requirements rule counts for the apps Publish ships; every letter and word a live content document of the language
   points at counts, whichever app the document belongs to; a sound adds its letter; syllables, phonemes and sentences
   come only from rules, because content can't point at them.
2. **Given** R-28 in the PRD, **Then** its wording says the same in short.
3. **Given** the same library and apps, **When** the set is worked out before and after this change, **Then** it is
   the same.

### Edge Cases

- An unknown engine with a book: the engine is named (`Unknown engine`), since it is checked first.
- An unknown engine and a revision it can't have: `Unknown engine` wins over "No version".
- `ftm`'s built-in draft without an `ftm` engine record: 404 `Unknown engine "ftm"`, like its check.
- A slug or book over 64 characters, or a revision of 0 or "x": 400, as today.
- Revision 1 from a ZIP, then an admin's save: revision 2 waits (kept by decision).
- After a reorder, a removed app keeps its old order number, which another app may now share; the list then sorts the
  two by title. Unchanged, and not part of this issue.

## Requirements *(mandatory)*

### Functional Requirements

**Requirements lists (R-26, R-27)**

- **FR-001**: Reading a list, reading one version and activating a version MUST check the game and book first, as the
  other routes do: an unknown engine is 404 `Unknown engine "<slug>"`, an unknown book 404
  `Unknown book "<book>" for engine "<slug>"`.
- **FR-002**: For a known game or book, the other 404s MUST stay: "No requirements for …" when no list is in use, and
  "No version N for …" for a version it doesn't have.
- **FR-003**: `requirements_get` MUST still answer an unknown engine or book with `NOT_FOUND` and its next step.
- **FR-004**: Activation MUST stay as documented: revision 1 activates itself when saved by an admin or imported by
  hand; a ZIP's version never does; any later version waits for an admin, even when nothing is active. *(Kept by
  decision; see Clarifications.)*

**Tests (R-26, constitution Principle III)**

- **FR-005**: The requirements store MUST have a repository contract that the in-memory store and Postgres both pass:
  numbering per scope from 1, versions and activations newest first and per scope, lookup by revision, every field
  read back as saved, and copies that can't change what is stored.
- **FR-006**: The 18 requirements operations MUST be called through HTTP in an API feature that runs on the in-memory
  stores and on Postgres: who may call each, success, the 404s, the revision conflict, a refused list, a dry run that
  stores nothing, an import equal to a version that creates nothing, and activation.

**Language apps (R-30)**

- **FR-007**: The description of `language_apps_set_state`, the text of its `state` field and its entry in
  `docs/mcp-tools.md` MUST say that a removed app stays in the list, isn't published, keeps its title and order, is
  left out of a reorder, and comes back with "on". The behaviour doesn't change.

**Language asset set (R-28)**

- **FR-008**: The set MUST stay as built: every item a visible app's rules match, plus every letter and word a live
  content document of the language points at, whichever app it belongs to; a sound adds its letter. *(Kept by
  decision; see Clarifications.)*
- **FR-009**: `docs/language-asset-sets.md` and R-28 MUST say FR-008's rule, and the developer doc MUST say that
  syllables, phonemes and sentences join the set only through rules.
- **FR-010**: The published language files MUST NOT change.

### Key Entities

No new or changed data. The requirements store keeps its two tables (versions and activations); the language app
overrides and the asset set are as built.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All 18 requirements operations are called through HTTP at least once, on the in-memory stores and on
  Postgres.
- **SC-002**: An unknown engine, and an unknown book, get the same 404 message from all 18 operations.
- **SC-003**: The TESTSPEC's list of gaps no longer names the requirements routes or the requirements store.
- **SC-004**: The language-assets scenarios pass unchanged, so the Language assets page and the published files show
  the same set as before.
- **SC-005**: typecheck, lint, `test:coverage` and `test:db` pass at every task commit.

## Assumptions

- The web app tells "no list yet" from a 404's status, not its message, so the new messages need no web change.
- The `ftm` engine record exists wherever its built-in draft is used (fixtures, seed, the test VM).
- No client parses the text "No requirements for engine …" to detect an unknown engine.

## Out of scope

- Any change to the web app, infra or the published file format.
- Changing the activation rule or the asset set's content rule (kept by decision; either can be its own issue).
- Restricting content to apps Publish ships. Since CLT-133 a gameplay app can be linked to one engine, so this is now
  possible for linked apps, but unlinked apps and books would need rules of their own.
- Missing test layers in other features.
- Renaming the requirements service features to `requirements.service.feature`.
- Editing merged spec folders (`specs/030-…`, `specs/033-…`): the living documents are the record.

## Decisions

- The two rules the issue questions stay as built and documented; the texts that disagree are aligned to them.
- The scope check reuses the routes' existing check, so all 18 operations answer an unknown game or book alike.
- Test-only tasks prove their scenarios by breaking the code on purpose and undoing it, since they can't fail first.
