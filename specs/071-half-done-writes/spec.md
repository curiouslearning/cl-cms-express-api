# Feature Specification: Writes that finish or fail cleanly

**Feature Branch**: `issue-71` (from `origin/develop` at `a3bd5ac`)

**Created**: 2026-12-14

**Status**: Ready (clarified: Bernhard chose the defaults on 2026-12-14; see Clarifications)

**Input**: Git Issue #71 "Writes that can leave things half done" and the work brief written from it on 2026-12-14. No
Jira ticket is known for it.

**Issue**: #71 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: the issue names R-03 (removing a user), R-07, R-19 (deleting a version), R-22 and R-32
(Publish). The PRD files two of the changes under neighbouring ids, so they are named too: editing a language is R-06
(R-07 is its status), and saving a gameplay document is R-24 (R-22 is the app itself). Rollback records its revision
through the same step as Publish, so R-34 is touched as well. No new requirement id; no requirement's wording changes.

**Scope**: the API only. No table, column or migration. The web app doesn't change (research R9): it doesn't read
`publicFilesKept` or the user DELETE's body, and it shows a 5xx publish answer with a code it doesn't know as "not known
whether the publish ran", as it shows today's 500. Infra doesn't change.

## Overview

Five writes can stop half way, or answer something other than what happened:

1. **Publish and rollback** write the files, then record the revision. If recording fails, the request answers 500 and
   the revision stays `running`: for 10 minutes every Publish is refused with 409 `PUBLISH_RUNNING`, then the next one
   marks it `PUBLISH_TIMED_OUT` ("Did not finish within 10 minutes") without its files. Meanwhile the files are live on
   devices, the CMS still names the previous revision as live, and the pack versions those files use stop counting as
   used once the row no longer counts as running.
2. **`PATCH /api/apps/:id` with the deprecated `schema`** saves the schema version first, then the name, URL or engine
   change. If that second write is refused (the name or the engine taken meanwhile, the app deleted meanwhile, a
   database error), the answer is an error but the version stays.
3. **`PATCH` of a gameplay document** first adopts the previous release's last write as a version, then checks the
   request. A refused PATCH leaves the adopted version stored.
4. **`DELETE /api/users/:email`** deactivates the user, then deletes their tokens and sessions without catching a
   failure: it answers 500 though the user is removed, and the admin's retry gets 404.
5. **A forced version delete** answers `publicFilesKept: true` written into the route, not the service's value. **An
   empty language PATCH** asks for a rebuild though nothing changed.

After this change each of them finishes as a whole or is refused as a whole, and the answer says what happened.

## Words used in this spec

- **Revision**: one Publish or rollback, numbered, with its state (`running`, `published`, `failed`), its files and its
  error. The **live revision** is the `published` one with the highest number.
- **Recording**: the last step of a Publish, which marks the revision `published` with its files.
- **Previous release**: the CMS version deployed before gameplay documents had versions. A document it wrote or edited
  is **adopted**: its document is stored as a version with source `adopted`, at start-up and before this release's
  next write.
- **Clean-up**: deleting a removed user's MCP tokens and sessions.
- **Rebuild**: the old model's rebuild request that editorial changes record (`scheduleRebuild`); nothing reads it to
  publish.

## Clarifications

### Bernhard's decisions (2026-12-14: "Use the defaults")

- Q: The version delete's `publicFilesKept` can't be wrong today: should the route forward the service's value? The
  route sends its 200 body only when the live revision uses the version, and every version the live revision uses also
  counts as recent (`revisions.references.ts:54`, `recent` starts as a copy of `live`), so the service's value is
  always `true` there. → A: **Yes, forward it** (one line), so the answer stays true to the code if the rule ever
  changes, proven by a scenario where fake references make the service report `false`. The answer never differed.
  (Not taken: leaving it, with this spec and the pull request saying why.)
- Q: A refused gameplay document PATCH can still store an adopted version: which checks come before the adoption? The
  adoption is documented (DEVSPEC 19.3: "adopted as versions at start-up and before the next write"), and a language
  change alone needs it: it copies the live version, which the adoption may create or replace. → A: **Every check the
  CMS can make before writing runs before the adoption**, a name check included; the adoption stays right before the
  write. What can still refuse after it: a change someone else makes in the same instant (the database finds it at
  the write), and a language change alone's own checks (that live version exists, and its references hold in the new
  language). Then the adopted version stays, and this spec and DEVSPEC say why. (Not taken: the adoption and the write
  in one transaction, a bigger task with a repository write holding both.)

### Raised before code (constitution, Development Workflow step 0; `CLAUDE.md`: "surface the conflict before coding")

DEVSPEC records today's behaviour for three of the five, and this change reverses it:

- 10.2: "A cleanup failure on remove is not caught: the DELETE fails with 500 and the row stays deactivated."
- 16.1: the forced delete's 200 body is `{item, publicFilesKept: true, message}` (and `docs/openapi.yaml` gives
  `publicFilesKept` as `const: true`).
- 25.2: step 7 says any error *during the attempt* records `failed`; the record step itself has no rule, so today's
  outcome is step 1's `PUBLISH_TIMED_OUT` ten minutes later.

The DEVSPEC was written by reading the code, and the issue was found while writing it (#36, #37), so the issue is the
task: T007 rewrites those lines. 19.3's adoption sentence stays true (the adoption still comes before the write).

### Settled from the code and the living documents (2026-12-14)

- Q: Which answer when recording a written publish fails? → A: **503 `PUBLISH_NOT_RECORDED`**, details
  `{revision, written, indexWritten: true, liveChanged: true}`, message "The files were published, but the revision
  could not be recorded. Publish again to record it." 503 because the database was unavailable, as for the other
  storage failures (`STORAGE_UNAVAILABLE`, `PUBLISH_WRITE_FAILED`; constitution IV keeps 409 for conflicts). The
  fields are those of `PUBLISH_TAKEN_OVER` with `indexWritten`, the existing answer for "files live, revision not
  recorded as published".
- Q: How is the revision recorded? → A: once, as `failed`, with that code, its files and its summary, the way a failed
  attempt is recorded today (`failRevision`). It then frees the running slot, and its files keep their pack versions
  counted among the recent revisions' (`revisions.references.ts`, any state).
- Q: And when that record fails too? → A: the answer is still `PUBLISH_NOT_RECORDED`, since the files are live either
  way. The row stays `running` and the 10-minute rule fails it later, as today. Both failures are logged with the
  revision's number.
- Q: And when the record finds the revision no longer running? → A: the first write went through after all, or a
  take-over failed it. The CMS reads the revision and answers what it is: `published` → 201 with the revision;
  `failed` → 409 `PUBLISH_TAKEN_OVER` with `indexWritten: true`, as a take-over after the files answers today.
- Q: Rollback? → A: it shares the record step, so it answers and records the same way.
- Q: What does the web app show for the new code? → A: what it shows for today's 500: "The CMS server's answer couldn't
  be read, so it isn't known whether the publish ran. Check the live revision before publishing again."
  (`cl-cms-react-app` `revisionErrors.ts:85`: a 5xx with a code it doesn't know). The history then shows the failed
  revision with the new message. Teaching the web app the code is a web change, not part of #71.
- Q: Which answer when removing a user and the clean-up fails? → A: 204, with the failure reported through
  `onCleanupFailed` (a warning in the log naming the email), as a re-add already does. The leftovers are refused: a
  token's owner and a session's user must be on the active allowlist (`mcp-tokens.principal.ts:49`,
  `session.service.ts:99`), and a later re-add deletes them.
- Q: What is an "empty" language PATCH? → A: one that leaves nothing to change: `{}`, or only an empty `displayName`
  or `displayNameNative` (those are ignored, DEVSPEC 12.2). It answers 200 with the language as it is and asks for no
  rebuild; an unknown code is still 404. The MCP tool `languages_update` calls the same service and behaves the same.
  A PATCH that repeats the current values still asks for a rebuild (not in the issue; left as it is).
- Q: How does the app PATCH become atomic? → A: one repository write that stores the schema version and the app's
  change in one transaction under the app's row lock, like `insertApp` does for a new app and its first version. A
  schema equal to the latest version saves no version (as today) and only the app's change is written.
- Q: Folder and commit scope? → A: `specs/071-half-done-writes/`, scope `half-done-writes`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Publish says what happened when its revision can't be recorded (Priority: P1)

An editor publishes; the files go live, then the database fails. The editor (and the history) must learn that the files
are live and that the revision wasn't recorded, and the next Publish must not wait 10 minutes.

**Why this priority**: today the CMS's record disagrees with what devices get, blocks Publish for 10 minutes and then
calls the revision timed out.

**Independent Test**: scenarios in `revisions.service.feature` with a repository whose `published` write fails.

**Acceptance Scenarios**:

1. **Given** a publish whose files are written, **When** recording it as published fails and recording it as failed
   works, **Then** the answer is 503 `PUBLISH_NOT_RECORDED` with `{revision, written, indexWritten: true,
   liveChanged: true}`; the revision is `failed` with that code, its files and its summary; the live revision is the
   previous one; and a new Publish can start at once.
2. **Given** the same, **When** both records fail, **Then** the answer is still 503 `PUBLISH_NOT_RECORDED`, the
   revision stays `running`, and the log has one error line for each failure, naming the revision.
3. **Given** the same, **When** recording it as published reports a failure but the revision is `published`
   afterwards, **Then** the answer is 201 with the revision.
4. **Given** the same, **When** the revision was failed by a take-over meanwhile, **Then** the answer is 409
   `PUBLISH_TAKEN_OVER` with `indexWritten: true`.
5. **Given** a rollback whose files are written, **When** recording it fails, **Then** it answers and records as in
   scenario 1.

---

### User Story 2 - Removing a user answers that they are removed (Priority: P1)

An admin removes a user. If deleting the user's tokens and sessions fails afterwards, the admin must still be told the
user is removed, not shown an error for something that worked.

**Why this priority**: today the admin sees 500, retries, and gets 404 for a user already gone.

**Independent Test**: a scenario in `users.service.feature`; the route's 204 through `users.api.feature`.

**Acceptance Scenarios**:

1. **Given** the clean-up of tokens and sessions fails, **When** the admin removes "editor@curiouslearning.org",
   **Then** the removal succeeds (204), the user is not found afterwards, and the clean-up failure is reported once
   for that email.
2. **Given** the clean-up works, **When** the admin removes a user, **Then** tokens and sessions are removed once,
   after the deactivation (unchanged).

---

### User Story 3 - An app PATCH with a schema saves all or nothing (Priority: P1)

An admin changes an app's name, URL or engine together with a schema (the deprecated way). Either both are saved, or
neither is and the answer says why.

**Why this priority**: today a refused PATCH can still leave a new schema version behind.

**Independent Test**: the repository contract `apps.repository.feature` (mock and Postgres) for the combined write;
`apps.api.feature` through HTTP.

**Acceptance Scenarios**:

1. **Given** an app and a schema version to save, **When** the app's new name is taken by another app at the moment of
   writing, **Then** 409 (name taken) and the app has no new version.
2. **Given** the same, **When** another app takes the engine at the moment of writing, **Then** 409
   `ENGINE_ALREADY_LINKED` and no new version.
3. **Given** the same, **When** the app is deleted at the moment of writing, **Then** 404 and no version is stored.
4. **Given** a schema version the save rules refuse (not on the latest revision, version string taken or not greater),
   **When** the PATCH also renames the app, **Then** the save code's 409 and the name is unchanged.
5. **Given** both are fine, **When** the PATCH is sent, **Then** 200 with the new name and the new version (not
   activated, as today); an app without a version gets its first version activated, as today.
6. **Given** a schema equal to the latest version, **When** the PATCH also renames, **Then** 200, the new name, and no
   new version.

---

### User Story 4 - A refused gameplay document PATCH stores nothing (Priority: P2)

An editor (or Claude through MCP) saves a gameplay document the previous release last wrote. If the save is refused,
nothing is stored: no adopted version either.

**Why this priority**: an adopted version only records what the previous release already wrote, so the harm is a
version appearing in the history after a refused save; it is still a write the answer doesn't mention.

**Independent Test**: scenarios in `apps.startup.api.feature` (where the previous release's writes are set up) on the
in-memory stores and on Postgres.

**Acceptance Scenarios**:

1. **Given** a document the previous release edited, **When** a PATCH is refused because `schemaRevision` comes
   without data, the language is unknown, the schema revision is unknown, `basedOnVersionId` isn't one of its
   versions, the data doesn't match the schema, a referenced item doesn't exist, or the name is taken in that
   language, **Then** the refusal is as today and its version list is unchanged.
2. **Given** the same document, **When** a PATCH passes, **Then** its versions are the editor's, then the adopted one
   (unchanged: "A write adopts the previous release's last edit first").
3. **Given** a document the previous release created without a version, **When** its language alone is changed,
   **Then** the adoption happens first, as today, because the change copies the live version the adoption creates;
   if the copy is then refused (a reference missing in the new language), the adopted version stays.

---

### User Story 5 - A forced version delete answers the service's value (Priority: P3)

**Why this priority**: the answer can't be wrong today; this keeps it tied to the rule.

**Independent Test**: `content-items.delete.api.feature` (unchanged answer) and a route scenario with a fake service.

**Acceptance Scenarios**:

1. **Given** the live revision uses a version, **When** an editor deletes it with `force=true`, **Then** 200 with
   `publicFilesKept: true` and its public files kept (unchanged).
2. **Given** a service that reports the public files as not kept, **When** the route answers a forced delete, **Then**
   `publicFilesKept` is `false`.

---

### User Story 6 - An empty language change asks for no rebuild (Priority: P3)

**Why this priority**: an empty change records a rebuild request nobody needs; nothing is published from it.

**Independent Test**: `languages.service.feature`; `languages.api.feature` through HTTP.

**Acceptance Scenarios**:

1. **Given** the language "en", **When** an editor sends `{}`, or only `{"displayName": ""}`, **Then** 200 with the
   language unchanged, and no rebuild is asked for.
2. **Given** no language "zz", **When** an editor sends `{}`, **Then** 404.
3. **Given** the language "en", **When** an editor changes its description, **Then** it changes and one rebuild is
   asked for (unchanged).

### Edge Cases

- A publish whose index write failed never reaches the record step: still 503 `PUBLISH_WRITE_FAILED` (unchanged).
- The take-over rule after a failed fallback: the next Publish more than 10 minutes later fails the row as
  `PUBLISH_TIMED_OUT` without files (unchanged); the logs name the revision.
- A user removal whose deactivation fails: 500, nothing changed (unchanged). A user removed by someone else meanwhile:
  404 (unchanged).
- An app PATCH without `schema`: one write already (unchanged). A refused engine link is still refused before any
  write (unchanged).
- A gameplay document PATCH on an app without schema versions: no adoption happens (unchanged).
- A rename alone of a document the previous release edited: the adoption still comes first, so the rename doesn't
  mark the previous release's edit as seen without a version (unchanged order; only a taken name is now refused
  before it).
- `{"displayName": "  "}` trims to empty and is ignored like `""`.

## Requirements *(mandatory)*

### Functional Requirements

**Publish and rollback (R-32, R-34)**

- **FR-001**: When the files are written and recording the revision as published fails, the CMS MUST record it once
  as `failed` with code `PUBLISH_NOT_RECORDED`, its files and its summary, and answer 503 `PUBLISH_NOT_RECORDED` with
  details `{revision, written, indexWritten: true, liveChanged: true}` and a message that the files were published and
  to publish again.
- **FR-002**: When that record fails too, the answer MUST still be FR-001's; the revision stays `running` and the
  10-minute rule fails it later. Both failures MUST be logged with the revision's number.
- **FR-003**: When the record finds the revision no longer running, the CMS MUST read it and answer what it is:
  `published` → 201 with the revision; `failed` → 409 `PUBLISH_TAKEN_OVER` with `indexWritten: true`.
- **FR-004**: Rollback MUST behave as FR-001 to FR-003.
- **FR-005**: `PUBLISH_NOT_RECORDED` MUST be in `docs/openapi.yaml` (the Error schema's code list, and the 503 of
  publish and rollback).

**Users (R-03)**

- **FR-006**: Removing a user MUST answer 204 once the user is deactivated, even when deleting their tokens and
  sessions fails; that failure MUST be reported through `onCleanupFailed`.
- **FR-007**: A removed user's leftover tokens and sessions MUST stay refused, and a re-add MUST still delete them
  (unchanged).

**App PATCH (R-22)**

- **FR-008**: A PATCH with `schema` MUST store the new schema version and the app's change together, or neither.
- **FR-009**: Its answers MUST stay as they are: 404; 409 name taken; 409 `ENGINE_ALREADY_LINKED`; 422 import and
  definition errors; 409 schema save codes; 200 with no new version when the schema equals the latest; the
  `Deprecation` and `Link` headers; an app's first version activated.

**Gameplay document PATCH (R-22, R-24)**

- **FR-010**: Every check the CMS can make before writing MUST run before the adoption: the body rule, the language,
  the schema revision, `basedOnVersionId`, the name in the resulting language and, when data is sent, the data
  against the schema and its references in the resulting language. A refusal by any of them MUST store nothing.
- **FR-011**: The adoption MUST stay before the write. Two kinds of refusal can still come after it, and the adopted
  version then stays (DEVSPEC says so): one found only at the write (a change made by someone else in the same
  instant), and a language change alone's own checks (the live version it copies exists; its references hold in the
  new language), because the adoption may create or replace that live version.

**Version delete (R-19)**

- **FR-012**: The forced delete's 200 answer MUST carry the service's `publicFilesKept`, and `docs/openapi.yaml` MUST
  describe it as a boolean.

**Languages (R-06, R-07)**

- **FR-013**: A language PATCH that leaves nothing to change MUST answer 200 with the language as it is and MUST NOT
  ask for a rebuild; an unknown code MUST stay 404. This holds for `languages_update` too.
- **FR-014**: A PATCH with at least one field to change MUST change it and ask for one rebuild (unchanged).

### Key Entities

No new or changed table. A `failed` revision can now carry files, with the code `PUBLISH_NOT_RECORDED`; failed rows
already could (a part-way write records what it wrote). One new error code in the Error schema.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Each of the five behaviours has a scenario that fails on `develop` and passes after its task (User Story
  5's: a scenario proving the route forwards the service's value).
- **SC-002**: No refused app PATCH or gameplay document PATCH in the scenarios leaves a version behind, except the two
  cases FR-011 names.
- **SC-003**: After a record failure whose fallback works, the next Publish starts at once instead of 10 minutes
  later.
- **SC-004**: typecheck, lint, `test:coverage` and `test:db` pass at every task commit (or an exception Bernhard
  chooses).

## Assumptions

- The web app reads publish refusals by code and status (`cl-cms-react-app` `src/shared/api/revisionErrors.ts`, read
  on its `develop` at `13ee385`), and doesn't read `publicFilesKept` or the user DELETE's body.
- A database failure while recording usually means the fallback record fails too; FR-002 covers that case.
- Removed users' tokens and sessions are refused by the allowlist check (existing scenarios: "A token for a removed
  user authenticates to nothing", `mcp.wiring.mcp.feature`; `session.api.feature`).

## Out of scope

- Any change to the web app (including teaching it `PUBLISH_NOT_RECORDED`), infra or the published file format.
- A language PATCH that repeats the current values (it still asks for a rebuild).
- Retrying the published record, or holding the adoption and the document write in one transaction (not taken; Clarifications).
- The adoption in `POST .../resolve` (its adoption is its whole answer) and at start-up.
- Other writes not named in the issue, and anything in Git Issue #73.
- Editing merged spec folders: the living documents are the record.

## Decisions

- Every fix reuses a pattern the code already has: `failRevision` and `PUBLISH_TAKEN_OVER`'s fields (publish),
  `reactivate`'s caught clean-up (users), `insertApp`'s one transaction (app PATCH), the apps feature's "an empty
  patch changes nothing" (languages).
- Bernhard chose the defaults for both questions on 2026-12-14 (Clarifications).
- Each code task carries its own `docs/openapi.yaml` change, since a contract test ties the revisions feature's codes
  to the Error schema's list (`contract.feature`, "Every error code the revisions feature answers is in the Error
  schema's code enum").
