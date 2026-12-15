# Research: Small API inconsistencies

Decisions behind the plan, each with what was considered. Read from the API at `develop` `a3bd5ac` (level with GitHub)
on 2026-12-14; nothing was run.

## R1. The schema fetch time follows the version in force (Q3)

- **What the code does**: the first-version write (`writeSchemaVersion` in `apps.repository.postgres.ts`, and the mock's
  `insertSchemaVersion`) sets `activeSchemaId`, `schema`, `schemaVersion`, `schemaFetchedAt` and `updatedAt` together.
  Activation (`activateSchemaVersion`, both stores) sets `activeSchemaId`, `schema`, `schemaVersion` and `updatedAt`,
  but not `schemaFetchedAt`. Only the deprecated reload passes a fetch time (`apps.service.ts`, `reloadSchema`); the
  current flow (`POST …/schema/import` with `{ "from": "app-url" }`, then `POST …/schema/versions` with
  `importedFrom`) passes none (`apps.schema-versions.service.ts`, `save`). The start-up sync passes the app's own time
  for a legacy app's first version ("its fetch time is kept").
- **What it says**: the field "The last successful fetch of the schema from the app; null when it was uploaded"
  (`docs/openapi.yaml`, `App`; `apps.types.ts`); the reload "is not activated, unless it is the app's first version
  (then `schemaFetchedAt` is set)". Tested today: "Uploading a schema clears the fetch time of a fetched one"
  (`apps.service.feature`), "Reloading uses the clock" (same file), and a reload of an app with a version leaves
  `"schemaFetchedAt": null` while `latestSchemaRevision` becomes 2 (`apps.api.feature`).
- **Decision** (Bernhard, 2026-12-14: "Use the defaults"): the fetch time describes the version in force, like
  `schema` and `schemaVersion` beside it.
  Activation sets it: a fetched version (`source: import-app-url`) gives its `createdAt`; any other source gives null.
  A first version saved as a fetched version gets its `createdAt` the same way (the reload's `now()` and the
  version's `createdAt` are the same clock read in tests). The start-up sync keeps passing the app's own time for a
  legacy first version.
- **Rationale**: the answer's three schema fields then describe the same version; the field's text and the three
  scenarios above stay true; the fix is the missing line in activation plus the current flow's first version. No new
  column: a version's source and save time already say when it was fetched.
- **Alternatives**: (a) the brief's default: the last fetch that saved any version, active or not; uploads and builder
  saves leave it. Reverses "Uploading a schema clears the fetch time" and the reload scenario's `null`, and needs the
  field's text rewritten ("null until a fetch saves a version"). Simpler code (set it in `writeSchemaVersion`
  whenever a time is passed, and pass `now()` from `save` for `import-app-url`), but the answer would then mix a
  version in force with a time from a version that isn't. (b) Store a fetch time per version (a column on
  `app_schema_versions`): exact for import then save, but a migration for a field nobody displays. Rejected.
- **Where it lands**: `ActivationOptions` gains the fetch time to write; `activate` in `apps.schema-versions.service.ts`
  works it out from the target version; `saveDefinition` passes the version's `createdAt` for a fetched version.
  `writeSchemaVersion` keeps its options as they are. #71's combined write reuses `writeSchemaVersion`, which this
  leaves alone.

## R2. The slug: cut, then strip

- **Decision**: in `slugOf` (`library.keys.ts`), cut to 60 code points, then remove one trailing `-`. The empty case
  can't arise from the cut: the leading `-` is removed before it and `--` is collapsed, so the first code point is a
  letter, mark, digit or `_`.
- **Rationale**: DEVSPEC 14.2 and the function's comment describe the order that causes it; the registry gives a key
  once and never rewrites it (`library.registry.ts`), so stored keys keep their `-`.
- **Alternatives**: cut at the last whole word (rejected: a new rule the issue doesn't ask for); rewrite stored keys
  (rejected: keys are permanent, R-10).

## R3. The language status default (Q1)

- **Decision** (Bernhard, 2026-12-14: "Use the defaults"): migration `0035_language-status-draft`: `ALTER TABLE "languages" ALTER COLUMN "status" SET DEFAULT
  'draft'`, generated with drizzle-kit from `statusColumn('status', languageStatus, 'draft')` in
  `languages.schema.ts`; down file `drizzle/down/0035_language-status-draft.sql` sets `'active'` back. No guard: no
  data is dropped either way.
- **Rationale**: the only write path, the repository's insert, always writes `languageStatus.initial` (`draft`). R-44
  asks that the previous image works on the new schema; the previous image writes the status itself. The `active`
  default dates from `0021`, for the image before statuses existed.
- **Also changes**: `languages.defaults.db.feature` (a row written without a status reads `draft`); the head and the
  rolled-back lists in `rollback.db.feature` and `scripts.db.feature` (they still name `0033_ui_texts`, `develop`'s own
  failures since `0034`; naming `0035` fixes those); `docs/migrations.md`. The 0021 down file's guard still names
  `'active'`, which is right: rolling back `0035` first restores that default.
- **Alternatives**: keep `active` (DEVSPEC already explains it; no migration). Not chosen.

## R4. The sign-in answer (Q2)

- **Decision** (Bernhard, 2026-12-14: "Use the defaults"): Firebase sign-in answers `res.status(201).location('/api/me')`, as the mock does
  (`session.routes.ts`).
- **Tests that change**: `session.firebase.api.feature`, the four successful sign-ins that check 200 (an allowlisted
  user; the same `firebase` object; across origins; production cookies) and the tenant outline's `200` row; one of
  them also checks `Location`. `docs/openapi.yaml` `POST /api/session`: one 201 answer for both providers.
- **Rationale**: 19 of the 21 routes that answer 201 also send `Location` (the two that don't: the OAuth client
  registration and the requirements save); the web app reads `response.ok`; infra doesn't call the
  route.
- **Alternatives**: the mock answers 200 without `Location`: `session.api.feature` (two checks) and the shared helper
  `test/support/api-steps.ts` (`expect(last().status).toBe(201)`, twice), used by every API feature that signs in with a
  session.

## R5. The ZIP release check

- **Decision**: the scenario's steps watch the reader's own file calls: a spy on `fs.open` records the descriptor
  opened for the ZIP's path, a spy on `fs.close` records closed descriptors, and the check expects the recorded one
  among them after `close()` (waiting a few ticks, as today). yauzl 3.4.0 opens with `fs.open(path, "r")`
  (`index.js`) and closes with `fs.close(fd)` in its `fd-slicer.js`, both through the shared `fs` module.
- **Proof**: removing `zipfile.close()` from `zip-reader.ts` on purpose must make the scenario fail; then undone. On
  Linux only: nothing here runs on macOS (CI uses `ubuntu-24.04`), so portability is shown by design (no OS path), not
  by a run on a Mac.
- **Alternatives**: delete and re-create the file after closing (rejected: on Linux and macOS an open file can be
  deleted, so it passes even when the reader leaks); skip where `/proc` is missing (rejected: hides a leak on macOS).

## R6. Which feature files get which suffix

- **Rule**: by how the steps bind, without changing which run picks a file up. `jest.config.ts` runs every
  `*.steps.ts` except `*.db.steps.ts`; `jest.db.config.ts` runs `*.db.steps.ts`, `src/shared/db/**/*.steps.ts`, every
  `*.api.steps.ts` and `health.steps.ts`.
  - Fakes, in-memory repositories, fixtures or pure modules, `npm test` only → `.service` (28 files).
  - One contract bound to the in-memory store (`.steps.ts`) and Postgres (`.db.steps.ts`) → `.repository`, with
    `.repository.steps.ts` and `.repository.db.steps.ts` (4: `phonics.registry`, `batch-writes`,
    `language-references`, `reference-guard`). Their `.contract.ts` modules keep their names; their comments that name
    the feature file are updated.
  - HTTP through the whole app, already in both runs → `.api` (1: `health`); `jest.db.config.ts`'s `health.steps.ts`
    entry is removed, since `*.api.steps.ts` now picks it up.
  - Guards (TESTSPEC section 2) → unchanged (6).
- **Judgement calls**:
  - `error-handling` drives the whole app on the in-memory store in some steps and small Express apps in others, and
    runs only in `npm test`. `.api` would add it to the Postgres run; `.service` keeps it where it is and fits "one
    module" (the error handler).
  - `state-machine` and `state-machine.tools` test the shared module through a small Express app and an MCP registry
    built in the test: `.service`.
  - `developer-spec.samples` rebuilds the committed sample files through the whole app and compares them: a document
    drift check. Kept as it is (an `.api` name would run it on Postgres too).
- **Proof**: each run's suite and test counts after T006 equal those of the task commit before it; git shows every file
  as a rename.

## R7. Red for tasks that only add or move tests

- **Decision**: T005 and T006 change tests for code that already works. T005's new check is proven by breaking the
  reader on purpose (R5). T006 is proven by equal counts (R6). T001 to T004 fail first for real.

## R8. Gates and their cost

- **Facts**: a full API run took about an hour on 2026-12-14 (the Postgres tests 56 to 63 minutes). `develop` has 36
  failing Postgres tests of its own in `rollback.db` and `scripts.db`: they name `0033_ui_texts` as the head and an old
  usage line (#95).
- **Decision**: run T001 (the migration) first in piece 2, so its commit moves those two files to `0035` and
  the later commits' Postgres runs show at most the one usage-line row, proven `develop`'s own. Which arrangement of
  runs holds (one after another as on #72, or #43's parallel code runs and no re-run for document-only commits) is
  Bernhard's call before piece 2's commits.
