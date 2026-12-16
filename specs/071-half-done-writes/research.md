# Research: Writes that finish or fail cleanly

Read on `develop` at `a3bd5ac` (level with GitHub on 2026-12-14), and the web app's `develop` at `13ee385` for what it
reads. Line numbers are `develop`'s.

## R1. Publish: recording the revision

**Today.** `run` (`src/features/revisions/revisions.service.ts:427-473`) takes the running slot (`repository.start`),
runs the attempt (generate, check, write the language files, then `index.json`, purge), then records the revision with
`repository.finish` (line 464). If `finish` throws, the error is logged ("a publish wrote its files but its revision
could not be recorded", line 466) and thrown again (line 467): the central handler answers 500 `INTERNAL_ERROR`. The
row stays `running`; `STALE_AFTER_MS` is 10 minutes (line 49); the next `start` after that fails it as
`PUBLISH_TIMED_OUT` "Did not finish within 10 minutes" (`revisions.repository.ts:43`, Postgres
`revisions.repository.postgres.ts:33`, mock `revisions.repository.mock.ts:33`) with `files` still null. A failure
*inside* the attempt is recorded best-effort by `failRevision` (lines 418-424), which catches its own error.

**Pinned today by a scenario**: `revisions.service.feature:379-388` "A database error while recording a written publish
is logged with its number" expects the unexpected error and revision 1 still `running`. Its step
`recording the outcome fails with a database error` sets `finishFails` (`revisions.service.steps.ts:303-305`). T004
turns that scenario around and adds the others.

**Decision.** On a throw from `finish`: record the revision once as `failed` (`repository.fail`, the same write
`failRevision` makes) with `{code: 'PUBLISH_NOT_RECORDED', message, details}`, its files and its summary (`record`
already holds them: `attempt` fills it, line 346-347), then:

| `fail`'s result | Answer |
|---|---|
| the head (recorded) | 503 `PUBLISH_NOT_RECORDED` |
| throws (logged) | 503 `PUBLISH_NOT_RECORDED`; the row stays `running` and times out as today |
| `undefined` (the row is no longer running) | read it with `findByNumber`: `published` → 201 with it; `failed` → 409 `PUBLISH_TAKEN_OVER` (`indexWritten: true`); the read failing → 503 `PUBLISH_NOT_RECORDED` |

The details copy `PUBLISH_TAKEN_OVER`'s after-the-files form (`revisions.errors.ts:74-86`): `revision`, `written` (the
language files, `outcome.files.slice(0, -1)` as line 470 does), `indexWritten: true`, plus `liveChanged: true`, the
flag the other 503s carry (`revisions.errors.ts:54`, `:65`).

**Why 503, not 409 or 500.** Constitution IV: "409 conflict, 500 unexpected". The other storage failures of Publish are
503 (`STORAGE_UNAVAILABLE`, `PUBLISH_WRITE_FAILED`, `PUBLISH_INTERRUPTED`): a dependency was unavailable and a later
Publish should work. 409 would make the web app show the message (R9), but nothing conflicts here.

**Why record `failed` and not retry `published`.** The brief's default, and the existing precedent: a take-over after
the files records `failed` and answers "the files are live, publish again" (`PUBLISH_TAKEN_OVER`, `indexWritten`). A
failed revision with files frees the slot and keeps its pack versions counted: `recent` takes the files of the 10
highest-numbered revisions in any state (`revisions.references.ts:6`, `:43-55`). A second `finish` would be a retry
policy the issue doesn't ask for (spec, Out of scope).

**Rollback** calls the same `run` (`revisions.service.ts:476` and the rollback route), so it gets the same.

## R2. Removing a user

**Today.** `remove` (`src/features/users/users.service.ts:120-128`): deactivate (line 126), then `await
onRemoved(email)` (line 127) with no catch. `onRemoved` deletes the user's MCP tokens, then their sessions
(`src/app.ts:436-439`). The route answers 204 only after the service returns (`users.routes.ts:30-34`). A failure
answers 500 with the user already deactivated; the retry gets 404, because `requireUser` finds active users only
(lines 64-68).

**The pattern already in the file.** `reactivate` (lines 76-85) catches the same clean-up and calls `onCleanupFailed`
("Only tidying: a 500 here would hide that the user is back"). `app.ts:440-445` logs it as a warning: "a re-added
user's old tokens and sessions were not deleted (they are refused)".

**Safe to answer 204.** A token is refused unless its owner is on the active allowlist (`mcp-tokens.principal.ts:49`,
`findAllowlisted`), and so is a session (`session.service.ts:99`). Existing scenarios: "A token for a removed user
authenticates to nothing" (`mcp.wiring.mcp.feature:22`), `session.api.feature:102`.

**Decision.** `remove` catches the clean-up like `reactivate`. The log text in `app.ts` names both cases ("a removed or
re-added user's old tokens and sessions were not deleted (they are refused)"); the port's comment
(`users.service.ts:34`) stops saying "re-add" only.

## R3. App PATCH with a schema

**Today.** `updateApp` (`src/features/apps/apps.service.ts:643-669`): the engine link is checked (line 646) and the name
is checked against the list (lines 650-652) before `versions.saveDefinition` writes the version in its own
transaction (lines 653-655, then `insertSchemaVersion` → `writeSchemaVersion`). Then `repository.updateApp` (line 664)
writes the change and can answer `not-found`, `taken` or `engine-taken` (lines 665-667). Between the two writes nothing
holds the app: a concurrent rename, link or delete, or a database error, leaves the version saved and answers an error.

**The pattern.** `createApp` → `repository.insertApp(row, first)` (lines 617-637): in Postgres one transaction inserts
the app and calls `writeSchemaVersion(tx, …)` (`apps.repository.postgres.ts:301-313`); a unique violation (name or
engine) is caught around the transaction (`orTaken`), so the whole write rolls back. The mock does it in one tick
(`apps.repository.mock.ts:129-137`).

**Decision.** A new repository write that takes the app's change and, optionally, a schema version with its base
revision and options, and does both in one transaction: `writeSchemaVersion(tx, …)` (which locks the app row `FOR
UPDATE` and applies the save rules, line 191), then the app's update in the same `tx`, the transaction wrapped in
`orEngineTaken(orTaken(…))` like `updateApp` (lines 315-320). A refused version returns its outcome and writes nothing;
a refused change rolls the version back. The mock checks the change's refusals first, then calls its own
`insertSchemaVersion` in the same tick, then applies the change. Both implementations pass new contract scenarios in
`apps.repository.feature`.

The service keeps today's order of checks and answers; `saveDefinition`'s rule 1 (the latest again is no new version)
and its mapping of save outcomes to errors (`apps.schema-versions.service.ts:247-288`) are split out so `updateApp` and
`saveDefinition` share them.

**Git Issue #73 touches the same files** (its brief, section 8): it changes `writeSchemaVersion` and the mock's
`insertSchemaVersion` so `schemaFetchedAt` is saved for every fetched version. #71 calls both and doesn't edit them,
and its new code sits apart from theirs.

## R4. Gameplay document PATCH and the adoption

**Today.** `updateContent` (`apps.service.ts:830-893`) adopts first (line 834, `adoptBeforeWrite`, lines 556-560:
only for a versioned app, and only for a previous-release edit or a document without any live version), then checks:
the body rule (836-839), the language (840), the legacy path's revision and document (844-848), the target revision
(867-868), `basedOnVersionId` (869), then for a language change alone the live version (872-876), else the data
(879), then the references (886), then writes (891). A taken name is found only by the repository (`taken`, line 394).

**What the adoption changes.** It inserts an `adopted` version from the stored document and may put the mirror back to
the served version (`apps.startup.ts:34-82`). It never changes the document's language or name, so the body rule, the
language, the name, the target revision, `basedOnVersionId` (it can't name a version that doesn't exist yet) and, when
data is sent, the data and its references don't depend on it. A language change alone copies the live version for the
target, which the adoption may create (a document without a version) or replace (a previous-release edit): its checks
must follow it.

**Decision.** Move every check that doesn't depend on the adoption before it, and add a name check before it
(`repository.listContents(appId, resultingLanguage)`, the same 409 the repository gives today). The database still
re-checks the name, the language and the references at the write, under its locks; a change made by someone else in
that instant is refused after the adoption, as is a language change alone's own check.

**Documented behaviour kept.** DEVSPEC 19.3: "adopted as versions at start-up and before the next write"; the code
cites contract §8.3.4. Scenario "A write adopts the previous release's last edit first: its version is listed before
the editor's" (`apps.startup.api.feature:169`) keeps passing.

## R5. The forced version delete's answer (question 1)

The route sends `publicFilesKept: true` as a literal (`content-items.routes.ts:134`). The service computes
`publicFilesKept = after.publishRunning || after.recent.has(id) || references.recent.has(id)`
(`content-items.service.ts:264`). The route sends the 200 body only when `usedByLiveRevision`, which is
`references.live.has(id)` (line 248); `references.recent` starts as a copy of `live` (`revisions.references.ts:54`), so
the service's value is `true` whenever the body is sent. The answer has never differed. `docs/openapi.yaml:1077` gives
`publicFilesKept: { type: boolean, const: true }`; the web app never reads it (no use in `cl-cms-react-app/src` outside
tests and mocks). Decision (Bernhard, 2026-12-14, the default): forward `result.publicFilesKept`, and make the OpenAPI field a boolean whose description
says it is `true` whenever this answer is sent today.

## R6. An empty language PATCH

`update` (`src/features/languages/languages.service.ts:142-154`) builds a patch from the fields given (an empty
`displayName` or `displayNameNative` is skipped, lines 145-146), writes it, and calls `onChange('language updated')`
(line 152) in every case. `updateLanguageSchema` is `.partial()` (`languages.validation.ts:29-38`), so `{}` passes.
The repository returns the row unchanged for an empty patch (`languages.repository.postgres.ts:50-53`, contract
"An empty patch returns the language unchanged", `languages.repository.ts:23`). `onChange` is
`publishing.scheduleRebuild` (`src/app.ts:329`), which records a targeted rebuild by `system`
(`publishing.service.ts:131-133`).

Decision: when the patch is empty, answer `get(code)` (404 for an unknown code, lines 106-111) and ask for no rebuild.
The MCP tool `languages_update` calls `service.update` (`languages/mcp/languages.tools.ts:99`), so it follows.

## R7. Living documents and `docs/openapi.yaml`

- **DEVSPEC** (T007): 10.2 (remove: a clean-up failure is reported, the answer is 204); 12.2 (an empty update changes
  nothing and asks for no rebuild); 16.1 (the forced delete's `publicFilesKept`); 19.3 (the app PATCH writes the version
  and the change together; the document PATCH checks before adopting, and the two refusals that can follow it);
  25.1 (the new 503 for publish and rollback); 25.2 step 7 (what happens when the record fails).
- **TESTSPEC** (T008): the scenario counts of the touched features (sections 8, 11, 15, 18, 24, 31), section 1's
  totals, 39's rows if a feature is added to a requirement, and 42's pass count. Counted with
  `grep -cE '^\s*(Scenario|Scenario Outline):'`, its stated method.
- **PRD**: unchanged. R-03, R-06, R-19, R-22, R-24 and R-32 already say what this change makes true.
- **UISPEC**: unchanged; no page the API serves changes.
- **`docs/openapi.yaml`** is not a living document, and it changes with each code task: `contract.feature:45-47`
  requires every error code the revisions feature throws to be in the Error schema's list, so T004 can't pass its gates
  without it. T001 (deleteUser's description), T002 (`publicFilesKept`) and T004 (the code, publish's and rollback's
  503) change it; T003, T005 and T006 don't change any answer.

## R8. Red before green

Every task changes behaviour, so each scenario can fail first on `develop`: the publish scenarios (500 and `running`
today), the removal (500 today), the app PATCH contract scenarios (the version stays today), the document PATCH
scenarios (an adopted version appears today), the empty language PATCH (a rebuild is recorded today). T002's
pass-through scenario fails while the route still writes `true`. The publish scenario that pins today's outcome
(R1) is rewritten in T004's commit.

## R9. The web app

Read on `cl-cms-react-app` `develop` `13ee385`, without changing it:

- Publish: `readPublishError` (`src/shared/api/revisionErrors.ts:78-101`) knows eight codes (line 75). A 5xx with
  another code reads as `unknown` (line 85): "The CMS server's answer couldn't be read, so it isn't known whether the
  publish ran. Check the live revision before publishing again." (`publishOutcome.ts:89-94`). That is what today's 500
  shows. The history then lists the failed revision with the new message.
- `publicFilesKept`, the user DELETE's body, the language PATCH's rebuild, the app PATCH's `schema` (deprecated): not
  read.
- `src/test/contract/openapi-schemas.json` is a snapshot refreshed by hand from an API checkout
  (`scripts/contract/refresh-schemas.mjs`); a new code in the API's list doesn't break it.

## R10. Gates and their cost

- A full gate run took about an hour on 2026-12-14; the Postgres tests alone 56 to 63 minutes (`TESTING-NOTES.md`;
  `ISSUE-72.master.md` section 10). Eight commits (the spec and seven tasks, without QA fixes) with full gates one after
  another is eight hours or more.
- `develop` fails 36 Postgres tests of its own (`rollback.db` and `scripts.db` still expect `0033_ui_texts` as the newest
  migration and the old `db` usage line; `ISSUE-72.master.md` section 7). Every run on `issue-71` sees them. They are
  proven `develop`'s own before the first commit (those two files on `develop` alone) and Bernhard decides.
- Which arrangement holds is Bernhard's call: the constitution's (full gates at every commit, one after another, as
  #72), or #43's (code commits' gates at once, each on its own throwaway Postgres; no rerun on document-only commits).
- Git Issue #73's session may run its gates on the same machine; before a full run, `docker ps` shows its containers
  (`-i73`), and Bernhard chooses.

## R11. Where #71 and #73 meet

- `apps.repository.ts`, `.postgres.ts`, `.mock.ts`: #71 adds one write and calls `writeSchemaVersion` and the mock's
  `insertSchemaVersion` unchanged; #73 edits those two.
- `apps.service.ts`: #71 changes `updateApp` and `updateContent`; #73 `reloadSchema` (and `save` in
  `apps.schema-versions.service.ts`, where #71 splits out `saveDefinition`'s rule 1 and outcome mapping: the second to
  merge checks that seam).
- Feature files: #71 adds to `revisions.service.feature`, `users.service.feature`, `apps.repository.feature`,
  `apps.api.feature`, `apps.startup.api.feature`, `content-items.delete.api.feature`, `languages.service.feature`,
  `languages.api.feature`, `contract.feature`; none of them is on #73's rename list (files that lack `.service`, such
  as `revisions.start.feature`, `revisions.references.feature`).
- `docs/openapi.yaml`, DEVSPEC, TESTSPEC: both change them; the second to merge resolves them the team's way and
  recounts TESTSPEC.
- No migration in #71.
