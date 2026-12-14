# Feature Specification: Small API inconsistencies

**Feature Branch**: `issue-73` (from `develop` at `a3bd5ac`, level with `origin/develop`; created 2026-12-14)

**Created**: 2026-12-14

**Status**: Ready (clarified: Bernhard chose the defaults on 2026-12-14; see Clarifications)

**Input**: Git Issue #73 "Small API inconsistencies" and the work brief written from it on 2026-12-14. No Jira ticket is
known for it.

**Issue**: #73 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: R-22 and R-23 (an app's schema fetch time), R-10 (library keys), R-07 and R-44 (the
language status column's default, a migration), R-01 (the sign-in answer), R-18 (the ZIP reader's test). The feature
file names follow constitution Principle III and TESTSPEC section 2; no requirement id. No new requirement id.

**Scope**: the API only. The web app accepts any 2xx answer to sign-in (`cl-cms-react-app`
`src/shared/api/http/transport.ts`, `response.ok`) and doesn't show the schema fetch time (only its contract test
fixtures name the field), so it doesn't change. Its copy of the API's schemas (`src/test/contract/openapi-schemas.json`)
will differ in one description until its next refresh; its check reads shapes, not descriptions. Infra doesn't call
`/api/session` and doesn't change.

## Overview

Six small places where the API does one thing and says another, or where a test only works on Linux:

1. An app's `schemaFetchedAt` is set only when the app's first version is saved, and only by the deprecated reload.
   Activating a later version updates the app's schema and version string but never its fetch time, and the current
   way to fetch (import from the app's URL, then save) never sets it at all.
2. A library key's slug is cut to 60 characters after its trailing `-` is removed, so a cut that lands just after a
   space leaves the key ending in `-`, and the next candidate reads `…--2`.
3. The `languages.status` column defaults to `active`, while the API creates every language as `draft`.
4. Mock sign-in answers 201 with `Location: /api/me`; Firebase sign-in, the one production uses, answers 200 without.
5. The ZIP reader's test "Closing the reader releases the file" lists `/proc/self/fd`, which macOS doesn't have.
6. 40 test feature files have no layer suffix (`.service`, `.api`, `.mcp`, `.repository`, `.db`); most of them are
   service-level files that should end in `.service.feature`.

This change makes each one consistent, keeps everything already stored as it is, and changes no web, infra or
published file.

## Words used in this spec

- **Schema fetch time**: the App answer's `schemaFetchedAt` (column `apps.schema_fetched_at`).
- **Version in force**: the app's active schema version; the App answer's `schema` and `schemaVersion` are its.
- **Fetched version**: a version saved from the app's URL (`source: import-app-url`), through the reload or through
  import then save with `importedFrom`.
- **Slug, key**: a library asset's key is `<language>.<type>.<slug>`; the slug is built from the asset's text (a UI
  text's from its app key), at most 60 code points.
- **Layer suffix**: the part of a feature file's name that says which test layer it is (TESTSPEC section 2).

## Clarifications

### Bernhard's decisions (2026-12-14: "Use the defaults")

- Q1: The `active` default is documented as deliberate (DEVSPEC section 8: "the column default serves rows written by
  the old image"). Change it? → A: **yes, to `draft`**, with migration `0035` and its down file (back to `active`);
  existing rows keep their status. Every image since `0021` writes the status itself, and R-44 only asks that the
  previous image still works. Not chosen: keeping it, with no migration.
- Q2: Which sign-in answer wins? → A: **Firebase answers like the mock: 201 with `Location: /api/me`**, as 19 of the
  API's 21 creates do (the others: OAuth client registration and a requirements save). Not chosen: the mock answering
  200 without `Location`, which would have changed the shared sign-in helper (`test/support/api-steps.ts`) that many
  API features use.
- Q3 (found in the re-check): what does the schema fetch time describe? → A: **the version in force**, like `schema`
  and `schemaVersion` beside it: activating a fetched version sets its save time, activating an uploaded or built one
  sets none. This keeps the field's own text ("null when it was uploaded") and two scenarios that test it today
  (`apps.service.feature` "Uploading a schema clears the fetch time of a fetched one"; `apps.api.feature`, a reload
  that saves a version that isn't activated leaves it null). Not chosen: the work brief's default, the last fetch that
  saved any version, active or not, uploads and builder saves leaving it as it is; it would have reversed those two
  scenarios and rewritten the field's text (research R1).

### Settled from the code and the living documents (2026-12-14)

- Q: Do existing keys that end in `-` change? → A: No. The registry never rewrites or reuses a key (DEVSPEC 14.2); the
  rule applies to keys given from now on.
- Q: Does the slug fix touch UI text keys? → A: Yes, the same way: a UI text's slug is built from its app key with the
  same function.
- Q: A fetched version saved through import then save: which time? → A: The save's time (the version's `createdAt`).
  The import call fetched it moments before; the server trusts `importedFrom` as it already does for the version's
  `source`.
- Q: Which ZIP check? → A: One that watches the reader's own file calls: the descriptor yauzl 3.4.0 opens for the ZIP
  (`fs.open`) must be closed (`fs.close`) after `close()`. No OS path, never skipped (research R5).
- Q: Which feature files are renamed, and to what? → A: By how their steps bind, without changing which test run picks
  them up (research R6 and the table below). Seven keep their names.
- Q: Does the rename change what runs where? → A: No. `npm test` and `npm run test:db` run the same suites and tests
  before and after. `jest.db.config.ts` picks every `*.api.steps.ts`, so a file that drives HTTP but runs only in
  `npm test` today is not renamed `.api`.
- Q: Folder and commit scope? → A: `specs/073-api-inconsistencies/`, scope `api-inconsistencies`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The app's schema fetch time is right on every path (Priority: P1)

Staff and Claude read an app's `schemaFetchedAt` to know whether the schema in force came from the app and when. Today
it is only right for an app's first version saved through the deprecated reload.

**Why this priority**: the issue's first point; the field is wrong on the current flow.

**Independent Test**: the apps service and API scenarios, on the in-memory store and on Postgres.

**Acceptance Scenarios**:

1. **Given** an app without a version, **When** an admin imports its schema from the app's URL and saves it with
   `importedFrom` `import-app-url`, **Then** version 1 is in force and the app's fetch time is that save's time (today:
   null).
2. **Given** an app whose version in force was uploaded, **When** a fetched version is saved, **Then** it isn't active
   and the fetch time stays null; **When** an admin activates it, **Then** the fetch time is that version's save time.
3. **Given** a fetched version in force, **When** an admin activates an uploaded or built version, **Then** the fetch
   time is null.
4. **Given** two fetched versions, **When** an admin activates the older one again, **Then** the fetch time is the
   older one's save time.
5. **Given** an app without a version, **When** it is reloaded, **Then** version 1 is in force and the fetch time is set
   (unchanged); **Given** an app with a version, **When** it is reloaded, **Then** the new version isn't active and the
   fetch time is unchanged (unchanged).
6. **Given** a fetched app from before schema versions, **When** an admin uploads a schema, **Then** the fetch time is
   null (unchanged); **When** the start-up sync saves its first version instead, **Then** its fetch time is kept
   (unchanged).

---

### User Story 2 - A library key never ends in "-" (Priority: P2)

Editors and games read keys like `en.sentence.the-quick-brown-fox-…`. A key that ends in `-`, or a second one that
reads `…--2`, looks broken and breaks the documented key rule.

**Why this priority**: every long text whose cut lands after a space gets one; small and contained.

**Independent Test**: `library.keys.service.feature` (renamed from `library.keys.feature` in User Story 6) and the
registry scenarios.

**Acceptance Scenarios**:

1. **Given** a text whose slug, cut at 60 code points, would end in `-`, **When** its key is made, **Then** the slug is
   59 code points and ends in a letter or digit.
2. **Given** that key is taken, **When** the next candidate is made, **Then** it ends `…-2`, not `…--2`.
3. **Given** a text whose slug is 60 code points or fewer, **Then** its key is as today.
4. **Given** a key already stored that ends in `-`, **Then** it stays as it is.

---

### User Story 3 - A language row written without a status is a draft (Priority: P3)

The database and the API agree on what a new language is.

**Why this priority**: no path in the current code writes a language without its status; the default only matters to
an older image or a hand-written row.

**Independent Test**: `languages.defaults.db.feature`, `rollback.db.feature` and `scripts.db.feature` on Postgres.

**Acceptance Scenarios**:

1. **Given** a database at `0035`, **When** a language row is written without a status, **Then** it reads `draft`
   (script `Latin`, direction `ltr`, as today).
2. **Given** languages that exist before `0035`, **When** the database is migrated, **Then** each keeps its status.
3. **When** `0035` is rolled back, **Then** the default is `active` again, without `--allow-data-loss`; **When** it is
   applied again, **Then** the default is `draft`.
4. **When** a language is created through the API, **Then** it is `draft` (unchanged).

---

### User Story 4 - Both sign-ins answer the same way (Priority: P2)

A client that signs in gets the same answer whether the CMS uses Firebase or the mock.

**Why this priority**: the documented contract has two answers for one operation.

**Independent Test**: `session.firebase.api.feature` and `session.api.feature`.

**Acceptance Scenarios**:

1. **Given** Firebase sign-in, **When** an allowlisted Google user signs in, **Then** 201 with `Location: /api/me`, the
   session cookie and the `Session` body.
2. **Given** mock sign-in, **When** an allowlisted user signs in, **Then** 201 with `Location: /api/me` (unchanged).
3. **Given** either provider, **When** a sign-in is refused, **Then** the same errors as today (400, 401, 403, 429,
   503).

---

### User Story 5 - The ZIP reader's release check runs on any system (Priority: P2)

A developer on macOS runs the tests and sees the same result as CI.

**Why this priority**: PR #95 hit it and left it as "known (#73)".

**Independent Test**: `zip-reader.service.feature`, "Closing the reader releases the file".

**Acceptance Scenarios**:

1. **Given** a ZIP, **When** the reader lists its entries, streams one to the end and is closed, **Then** the
   descriptor it opened on the ZIP has been closed; the check uses no path of the operating system.
2. **Given** a reader whose `close()` is broken on purpose, **Then** the scenario fails.
3. **Then** the scenario is never skipped on any system.

---

### User Story 6 - Every test file's name says its layer (Priority: P3)

A developer finds a feature's service-level scenarios by name, as the constitution and `CLAUDE.md` describe.

**Why this priority**: names only; nothing a user sees.

**Independent Test**: the two full test runs count the same suites and tests before and after; git shows each file as
a rename.

**Acceptance Scenarios**:

1. **Given** the 28 service-level files in the table below, **Then** each ends `.service.feature` and its steps file
   `.service.steps.ts`.
2. **Given** the four files that one contract binds to both the in-memory store and Postgres, **Then** each ends
   `.repository.feature`, with `.repository.steps.ts` and `.repository.db.steps.ts`.
3. **Given** `health.feature`, **Then** it is `health.api.feature` with `health.api.steps.ts`, and still runs in both
   test runs.
4. **Given** the six guards TESTSPEC names and the developer spec's sample check, **Then** their names stay.
5. **When** `npm test` and `npm run test:db` run before and after, **Then** each counts the same suites and tests.

#### The renames

Folder `__tests__/` of each path. The steps files follow their feature file.

| Today | After | Why |
|---|---|---|
| `src/config/app-options.feature` | `app-options.service.feature` | pure module |
| `src/config/env.feature` | `env.service.feature` | pure module |
| `src/features/language-apps/language-apps.assemble.feature` | `language-apps.assemble.service.feature` | fakes |
| `src/features/language-apps/language-apps.live-version.feature` | `language-apps.live-version.service.feature` | pure module |
| `src/features/language-apps/language-apps.load.feature` | `language-apps.load.service.feature` | in-memory repository |
| `src/features/library/library.keys.feature` | `library.keys.service.feature` | pure module |
| `src/features/mcp-tokens/mcp-tokens.delegated.feature` | `mcp-tokens.delegated.service.feature` | in-memory repository |
| `src/features/mcp-tokens/mcp-tokens.principal.feature` | `mcp-tokens.principal.service.feature` | in-memory repository |
| `src/features/phonics/phonics.seed-ftm.feature` | `phonics.seed-ftm.service.feature` | in-memory repository |
| `src/features/requirements/requirements.check.feature` | `requirements.check.service.feature` | pure module |
| `src/features/requirements/requirements.lists.feature` | `requirements.lists.service.feature` | in-memory repository |
| `src/features/requirements/requirements.package.feature` | `requirements.package.service.feature` | pure module |
| `src/features/revisions/revisions.diff.feature` | `revisions.diff.service.feature` | pure module |
| `src/features/revisions/revisions.references.feature` | `revisions.references.service.feature` | in-memory repository |
| `src/features/revisions/revisions.snapshot.feature` | `revisions.snapshot.service.feature` | fakes |
| `src/features/revisions/revisions.start.feature` | `revisions.start.service.feature` | fakes |
| `src/features/v2-format/v2-format.order.feature` | `v2-format.order.service.feature` | pure module |
| `src/features/v2-format/v2-format.paths.feature` | `v2-format.paths.service.feature` | pure module |
| `src/features/v2-format/v2-format.schema.feature` | `v2-format.schema.service.feature` | pure module |
| `src/features/v2-format/v2-format.writer.feature` | `v2-format.writer.service.feature` | pure module |
| `src/features/v2-publish/v2-publish.determinism.feature` | `v2-publish.determinism.service.feature` | fixtures |
| `src/features/v2-publish/v2-publish.errors.feature` | `v2-publish.errors.service.feature` | fixtures |
| `src/features/v2-publish/v2-publish.generate.feature` | `v2-publish.generate.service.feature` | fixtures |
| `src/shared/http/error-handling.feature` | `error-handling.service.feature` | the error handler, on small Express apps and the whole app on the in-memory store, `npm test` only (research R6) |
| `src/shared/state-machine/state-machine.feature` | `state-machine.service.feature` | the module, on a small Express app |
| `src/shared/state-machine/state-machine.tools.feature` | `state-machine.tools.service.feature` | an MCP registry built in the test |
| `src/shared/storage/gcs-object-store.client.feature` | `gcs-object-store.client.service.feature` | a fake GCS transport |
| `src/workflows/seed-language-from-template.feature` | `seed-language-from-template.service.feature` | fakes |
| `src/features/phonics/phonics.registry.feature` | `phonics.registry.repository.feature` | one contract, in-memory and Postgres |
| `src/shared/data/batch-writes.feature` | `batch-writes.repository.feature` | one contract, in-memory and Postgres |
| `src/shared/data/language-references.feature` | `language-references.repository.feature` | one contract, in-memory and Postgres |
| `src/shared/data/reference-guard.feature` | `reference-guard.repository.feature` | one contract, in-memory and Postgres |
| `src/features/health/health.feature` | `health.api.feature` | HTTP through the whole app, already in both runs |

**Kept as they are (7)**: the guards `src/features/architecture.feature`, `src/shared/http/contract.feature`,
`src/features/mcp/mcp.contract.feature`, `src/config/env-docs.feature`, `src/features/mcp/mcp.dependencies.feature`,
`src/features/v2-format/v2-format.drift.feature` (TESTSPEC section 2), and
`src/features/developer-spec/developer-spec.samples.feature`: it compares the developer spec's committed sample files
with what the CMS publishes through the whole app, a document drift check like `v2-format.drift`, and an `.api` name
would also run it on Postgres.

### Edge Cases

- A text whose slug is exactly 61 code points with `-` as the 60th: the slug is the first 59.
- A text with nothing left after the clean-up: still `h` plus 8 hex characters (unchanged).
- A legacy version (start-up sync) activated again after another version: no fetch time, since its old time lived
  only on the app row (research R1).
- Reloading an unchanged schema saves nothing and leaves the fetch time as it is (unchanged).
- A failed fetch changes nothing (unchanged).
- Rolling back `0035` on a database where the API wrote `draft` languages: no data is lost; only the default changes.

## Requirements *(mandatory)*

### Functional Requirements

**Schema fetch time (R-22, R-23)**
- **FR-001**: The App answer's `schemaFetchedAt` MUST describe the version in force, as `schema` and `schemaVersion`
  do: the time that version was fetched from the app's URL, or null when it was uploaded or built.
- **FR-002**: Activating a version MUST set the fetch time with the schema: a fetched version gives its save time; an
  uploaded or built version, and a legacy version activated again, give null.
- **FR-003**: Saving an app's first version as a fetched version MUST set its fetch time, through the reload and through
  `POST /api/apps/{id}/schema/versions` with `importedFrom` `import-app-url`.
- **FR-004**: Saving a version that isn't activated MUST NOT change the fetch time; the start-up sync MUST keep a legacy
  app's earlier fetch time for its first version.
- **FR-005**: The field's and the reload's descriptions in `docs/openapi.yaml`, and the repository's comments, MUST say
  FR-001 to FR-004.

**Library keys (R-10)**

- **FR-006**: A slug MUST be cut to 60 code points before a trailing `-` is removed, so no slug ends in `-` and no
  candidate key holds `--` before its number.
- **FR-007**: Keys already stored MUST NOT change.

**Language status default (R-07, R-44)**
- **FR-008**: The `languages.status` column MUST default to `draft`, through migration `0035` with a down file that
  sets `active` back; no stored status changes.
- **FR-009**: The migration scenarios MUST name `0035` as the head.

**Sign-in (R-01)**
- **FR-010**: Firebase sign-in MUST answer 201 with `Location: /api/me`, the session cookie and the `Session` body, as
  mock sign-in does; its errors, cookie and rate limit stay as they are.

**ZIP reader test (R-18)**

- **FR-011**: "Closing the reader releases the file" MUST check, without any path of the operating system, that the
  descriptor the reader opened on the ZIP is closed after `close()`; it MUST fail when the reader leaves it open, and
  MUST NOT be skipped anywhere.

**Feature file names (constitution Principle III)**

- **FR-012**: The 33 files in the renames table MUST carry the suffix the table gives; their steps files follow.
- **FR-013**: The seven files kept MUST keep their names.
- **FR-014**: The renames MUST NOT change which test run picks up a file, and MUST carry no change besides the names and
  the lines that name the files (each steps file's feature reference, three contract comments, one code comment, and
  `jest.db.config.ts`'s `health.steps.ts` entry).

### Key Entities

- **App** (`apps`): `schema_fetched_at` keeps its column; what writes it changes (FR-001 to FR-004).
- **Language** (`languages`): the `status` column's default changes from `active` to `draft` (data-model.md).
- **Library asset key**: new keys follow FR-006; stored keys stay.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On every path that puts a fetched version in force (reload, import then save, activation) the app shows
  when it was fetched; with an uploaded or built version in force it shows none.
- **SC-002**: No key made after this change ends in `-` or holds `--` before its number.
- **SC-003**: A language row written without a status reads `draft`; every existing language keeps its status;
  `0035` rolls back and applies again cleanly.
- **SC-004**: Both providers answer a sign-in with 201 and `Location: /api/me`.
- **SC-005**: The ZIP test names no path of the operating system and fails when the reader leaks the file.
- **SC-006**: Only the seven named files lack a layer suffix; both test runs count the same suites and tests as before.
- **SC-007**: typecheck, lint, `test:coverage` and `test:db` pass at every task commit, or fail only in failures proven
  to be `develop`'s own and accepted by Bernhard (plan, Gates).

## Assumptions

- No client relies on Firebase sign-in answering 200: the web app accepts any 2xx, infra doesn't call it, and MCP
  clients use tokens.
- No client reads `schemaFetchedAt` to tell a fetched app from an uploaded one beyond what its text says.
- No running image older than `0021`'s writes languages (R-44 asks only that the previous image works).
- The dev database (shared with #71's session) is migrated to `0035` only on Bernhard's yes.

## Out of scope

- Any change to the web app, infra or the published file format.
- Anything in #71's list.
- Rewriting stored keys or language rows.
- Renaming files other than feature files and their steps (contract modules keep their names), and other naming or
  style clean-ups.
- `develop`'s own failing Postgres tests that aren't about the migration head (`scripts.db.feature`'s old usage line
  from #95), unless Bernhard asks.
- Editing merged spec folders (`specs/0NN-…`): the living documents are the record.

## Decisions

- Each fix applies to what is written from now on; nothing stored is rewritten.
- The renames keep every file in the test run it runs in today.
- Test-only tasks prove their scenarios by breaking the code on purpose and undoing it, since they can't fail first.
