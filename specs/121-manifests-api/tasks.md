# Tasks: Manifests in the API (games list, pinned versions, Publish from manifests)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/rest-api.md](contracts/rest-api.md), [contracts/mcp-tools.md](contracts/mcp-tools.md),
[quickstart.md](quickstart.md). GitHub issue #121.

**Tests**: mandatory (constitution Principle III; the Spec Kit template's "optional" does not apply). Each behaviour
task writes its Gherkin scenarios and step definitions first, sees them fail (red), then implements; the scenarios are
committed with the code that makes them pass. Tests are not split into tasks of their own.

**Commits**: one task = one commit (its code, its tests, its `[X]`). Subject
`<type>(121-manifests-api): <TaskID> <summary>`; body `Spec: specs/121-manifests-api/tasks.md#<TaskID>`.

**Gates**: fast mode, asked for by the user for this work: before each commit typecheck, lint and the tests of the
files the commit touches (`Gates (fast mode): …` in the body); a documents-only commit runs lint and the `env-docs`,
`developer-spec.service` and `architecture` tests. The full gates (typecheck, lint, `test:coverage` ≥ 80%, build,
`test:db`) run once at the end of each pull request's branch, before it is opened.

**Pull requests**: three, all into `develop`, all merged before the next `develop` into `main` (nothing is deployed
from `develop`, so the in-between states reach no server). Each pull request updates the living documents
(`docs/specs/`) for what it adds, in its last tasks, one commit per document. `UISPEC.md` (API) is unchanged by all
three: the screens are the web repository's (#123, #124).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task). Machine load allows at most
  two agents; the tasks are written to be done in order.
- **[Story]**: the spec's user story (US1 … US8).

---

## Pull request 1: Manifest foundation (plan steps 1–4)

Manifests exist, are made at start-up and when a language is created, and can be read and edited over REST and read
over MCP. Publish, the preview, the Apps tab and the `language_apps_*` tools are unchanged (they still read the app
list worked out from the uploads); pull request 2 switches them.

### Phase 1: Storage

- [X] T001 Tables and migration. `src/features/game-manifests/game-manifests.schema.ts`: `gameManifestsTable`
  (`game_manifests`: `id` text PK; `purpose` text not null, check in (`language`, `study`, `pilot`, `other`);
  `lang_code` text not null; `name` text not null; `description` text not null default `''`; `version` integer not
  null default 1; `created_at`/`updated_at` `instant()` not null; `created_by`/`updated_by` text not null; `seq`
  bigserial; unique index on `lang_code` where `purpose = 'language'`; index on `lang_code`) and
  `gameManifestEntriesTable` (`game_manifest_entries`: `manifest_id`, `app_key`, `engine_slug` text not null;
  `book_slug` text not null default `''`; `position` integer not null; `engine_item_id`, `core_item_id` text null;
  `lang_item_id` text not null; `title` text null; `enabled` boolean not null default true; `updated_at` instant
  not null; `updated_by` text not null; PK (`manifest_id`, `app_key`); indexes on `engine_item_id`, `core_item_id`,
  `lang_item_id`). `src/features/revisions/revisions.schema.ts`: nullable `manifests json`
  (`[{ langCode, manifestId, version }]`, unused until T019); the revisions mock writes `manifests: null`.
  `src/features/game-manifests/index.ts` exports the tables; `src/shared/db/schema.ts` re-exports them.
  `npm run db:generate -- --name game-manifests` → `drizzle/0036_game-manifests.sql` (0036 is the next free number;
  no other branch uses it) and the hand-written `drizzle/down/0036_game-manifests.sql` (drop the column, then the
  two tables, each with its `-- guard:`). Red first: the down check of `migrations.service.feature` fails until the
  down exists; `test:db` round-trips it (`rollback.db.feature`).

### Phase 2: Repository

- [X] T002 Repository interface, mock and contract. `game-manifests.repository.ts`: `GameManifestRecord` (the row
  without `seq`), `GameManifestEntryRecord`, `StoredGameManifest { manifest, entries }`, the shared list order
  (language code in the root collation, the language manifest first, then name in the root collation, then insertion
  order) and the interface: `findAll({ langCode?, purpose? })`, `findById`, `findLanguageManifest(langCode)`,
  `findEntries(manifestIds)` (by manifest, then position), `insert(stored)` (atomic; `'language-taken'` when the
  language already has its language manifest), `write(id, apply)` (reads the manifest and its entries under a lock,
  lets `apply` return the new state or nothing; stores the new state atomically, replacing every entry; an error
  thrown by `apply` stores nothing; undefined for an unknown id), `remove(id, check)` (deletes the manifest and its
  entries under the same lock after `check` passes) and `deleteByLanguage(langCode)`.
  `game-manifests.repository.mock.ts` (a keyed lock per manifest) and `game-manifests.fixtures.ts` (empty: language
  manifests are made by the start-up step, T008, on mocks and Postgres alike; `db:seed` loads none). Scenarios first
  in `__tests__/game-manifests.repository.feature` with `game-manifests.repository.contract.ts` and
  `game-manifests.repository.steps.ts` (mock): list order and filters; find by id and by language; insert and the one
  language manifest per language; write replaces entries and keeps positions as written; a write that returns nothing
  changes nothing; a failing write stores nothing; two concurrent writes both apply, one after the other; remove and
  its refusal; delete by language leaves other languages; returned rows are copies.
- [X] T003 Postgres repository and registration. `game-manifests.repository.postgres.ts`
  (`createPostgresGameManifestsRepository(db)`: `select … for update` on the manifest row inside one transaction per
  write; `deleteGameManifestsOfLanguage(tx, code)` for the language delete), `__tests__/game-manifests.repository.db.steps.ts`
  (the same contract on Postgres), `src/shared/data/repositories.ts` (`gameManifests` in `Repositories`, the mock and
  the Postgres one). Red first: the db steps fail until the repository exists.

### Phase 3: Rules (US3, US4, US5, US6)

- [X] T004 [US3, US5] Entry views and problems (pure, before the service that uses them).
  `src/features/language-apps/language-apps.assemble.ts`: `assembleManifestApps(inputs, langCode, entries)`, exported from the feature's `index.ts`: one app per entry in
  position order, the pinned items looked up by id, state `on`/`off` from `enabled`, `order` = position, title the
  entry's or the default, problems as `assembleLanguageApps` plus `{ code: 'pinned-version-missing', kind, itemId }`
  for a pinned id with no item (`AppProblem` gains the member). `src/features/game-manifests/game-manifests.view.ts`
  (`viewGameManifest(stored, inputs)`, pure): per entry the `GameManifestEntry` of `contracts/rest-api.md` (`packs[]` with `pinned { id, version, ready }`, `newest { id,
  version }` from `pickLiveVersion`, `newerAvailable`), `visible`; the manifest's `available[]` (games with a ready
  language pack in the manifest's language that are not entries, with the newest ready version of each part); the
  summary counts. Scenarios first in `language-apps.assemble.service.feature` (entries in position order; off entry;
  own title; a missing pinned version; a pinned pack not ready) and `__tests__/game-manifests.view.service.feature`
  (Story 5 scenarios 1 and 7: newer version shown, an upload changes no manifest; available games; Story 6 scenario 3).
- [X] T005 [US3] Manifest records. `game-manifests.service.ts` (`createGameManifestsService(deps)`; deps: repository,
  `language(code)`, `slots(langCode)` (the language-apps inputs), `findItem(id)`, `now`, `newId`),
  `game-manifests.types.ts` (`GameManifestSummary`, `GameManifest`, `GameManifestEntry`, `AvailableGame`, purposes),
  `game-manifests.validation.ts` (name trimmed, 1 to 200 characters; description up to 2000; purpose of a new
  manifest `study`, `pilot` or `other`; `expectedVersion` a positive integer). Uses the view of T004. Rules: create
  (version 1, created and updated by the editor; 404 unknown language; 409 `LANGUAGE_RETIRED`; 422 `LANGUAGE_PURPOSE` for `language`);
  rename and re-describe (version + 1, who and when; a change that changes nothing does not bump); `expectedVersion`
  that is not the current version → 409 `MANIFEST_CHANGED` `{ version }`, nothing saved; delete (409
  `LANGUAGE_MANIFEST` for the language manifest); list (filters by language and purpose) and get, by id or the
  language manifest of a code (404 unknown language). Scenarios first in `__tests__/game-manifests.service.feature`
  and `game-manifests.service.steps.ts` (fakes: mock repository, fixed clock and ids): Story 3 scenarios 1, 5 and 7.
- [X] T006 [US3, US4] Entry changes. Service: add a game (`appKey`; at the end, on, pinned to the newest ready
  version of each part; 409 `ENTRY_EXISTS`, `MANIFEST_FULL` at 500; 422 `NO_LANGUAGE_PACK`, `NO_ENGINE_PACK`,
  `NO_BOOK_PACK` when the part has no ready version), remove a game (positions closed up), switch on/off and retitle
  (title trimmed, at most 200 characters, empty or null = the default), reorder (`appKeys` naming every entry exactly
  once, else 400 `BAD_REQUEST`; off entries keep their place); every change + 1 version and records who, unchanged
  → no bump, 404 for an unknown entry. Scenarios first in `game-manifests.service.feature`: Story 3 scenarios 2, 3 and
  4; Story 4 scenarios 1 to 3; the 500 limit.
- [X] T007 [US5] Moving a pin. Service: `pin(id, appKey, kind, itemId)`: the item must exist (422
  `UNKNOWN_VERSION`), belong to the entry's slot (kind, engine, book, and for `lang` the manifest's language; else 422
  `PIN_WRONG_SLOT`) and be ready (422 `PACK_NOT_READY`); `core` on a two-part game is 400 `BAD_REQUEST`; only that
  entry changes. Scenarios first in `game-manifests.service.feature`: Story 5 scenarios 2 to 6.
- [X] T008 [US1] The change-over. `game-manifests.adopt.ts` (`ensureLanguageManifests`): for each language without
  a language manifest, today's app list (`assembleLanguageApps` on the loaded inputs) becomes its manifest (version 1,
  created and updated by `system`, named after the language's display name): one entry per app that is not
  `removed`, positions in list order, the override title (null when default), `enabled` = state `on`, pins = the
  chosen pack ids (a missing slot pinned null; a not-ready pack pinned as it is); logs `game manifest made` per
  language with its entry count; a failure stops the start-up; a language that has one is left alone (a second run
  makes nothing). `src/app.ts` `startCms` runs it before serving. Scenarios first in
  `__tests__/game-manifests.adopt.service.feature` and its steps: Story 1 scenarios 1, 2, 4, 5 and 6 (scenario 3,
  nothing published, by the API scenario of T010 reading revisions; the byte equality of Publish is T018).
- [X] T009 [US3] Language lifecycle. `src/features/languages/languages.service.ts`: an `onCreated(code)` port, called
  after a language is created, makes its empty language manifest (name the display name); wired in `src/app.ts`.
  `src/shared/data/repositories.ts`: the language delete's `deleteDependents` also deletes its manifests and entries
  (mock and Postgres). Scenarios first: Story 3 scenario 8 in `game-manifests.service.feature` (create) and in
  `src/features/languages/__tests__/languages.api.feature` (create, then delete: the manifest is made, then gone).
  The API scenario lands with T010, which adds the route that reads a language manifest.

### Phase 4: REST and MCP (US1, US3, US4, US5)

- [X] T010 [US1, US3] Read routes. `game-manifests.routes.ts`, `index.ts` (`gameManifestsModule(deps)`), mount
  `{ path: '/api/game-manifests', access: 'signed-in' }` in `src/app.ts`; `GET /`, `GET /:id`, `GET /language/:code`
  (`?include=checks` accepted, see T013); `docs/openapi.yaml` (tag `game-manifests`, the operations, 400s, schemas
  `GameManifestSummary`, `GameManifest`, `GameManifestEntry`, `AvailableGame`, `AppProblem`'s new member). Scenarios
  first in `__tests__/game-manifests.api.feature` (+ `game-manifests.api.steps.ts`): every language has its manifest
  after start-up with today's apps; a contributor and a read token read them; filters; 404; 400 bad id; signed out
  401; the start-up published nothing (no revision). The contract test (`contract.feature`) passes.
- [X] T011 [US3] Manifest writes over REST. `POST /`, `PATCH /:id`, `DELETE /:id` (`?expectedVersion=`), editors only
  (`requireRole(EDITOR_ROLES)`); 201 with `Location`; the error codes in OpenAPI's `Error` enum. Scenarios first in
  `game-manifests.api.feature`: create, rename with and without a stale version, delete a study, refuse the language
  manifest's delete, a contributor and an upload token refused (403).
- [X] T012 [US3, US4, US5] Entry writes over REST. `POST /:id/entries` (201, `Location: …/entries/<appKey>`),
  `PATCH /:id/entries/:appKey`, `PUT /:id/entries/:appKey/pins/:kind`, `DELETE /:id/entries/:appKey` (200 with the
  manifest), `PUT /:id/order`; OpenAPI. Scenarios first in `game-manifests.api.feature`: add, retitle, switch off, move
  a pin back and forward, remove, reorder, each with its version; the refusals of `contracts/rest-api.md`; 403 for a
  contributor.
- [X] T013 [US6] Asset checks in the view. `?include=checks` adds each entry's `check { status, message }`
  (`complete`, `warnings`, `blocking`, `no-requirements`, `check-failed`) from the requirements check against the
  manifest's language library (a `checkApp` port wired in `src/app.ts`, the language assets' check); it blocks
  nothing. Scenarios first: Story 6 scenario 4 in `game-manifests.service.feature` (each status; a failing check is
  `check-failed`) and one API scenario.
- [X] T014 [US3] MCP read tools. `mcp/game-manifests.tools.ts` and `mcp/game-manifests.tool-schemas.ts`:
  `game_manifests_list` (`language?`, `purpose?`, `maxItems?` 1–200, default 50 → `{ items, total, truncated }`) and
  `game_manifests_get` (exactly one of `id` or `language`; `includeChecks?`; `maxItems?` caps `entries` and
  `available` with their totals), `read`; people as `{ userId, role, active } | null` through `personOf`; registered
  after `language-apps` in `src/app.ts`. `docs/mcp-tools.md`: the two catalogue entries (the contract check needs
  them; the rest of the document is T033). Scenarios first in `__tests__/game-manifests.mcp.feature` (tagged
  `@tool:game_manifests_list`, `@tool:game_manifests_get`): an upload token lists and reads; by language; unknown id
  `NOT_FOUND`; both `id` and `language` `VALIDATION`; no email in the output. The MCP authorization counts move by two.

### Phase 5: Living documents (pull request 1)

- [X] T015 `docs/specs/PRD.md`: new R-52 (the manifest record) and R-53 (its games list with pinned versions), each
  marked **Partly built** until pull request 2 makes Publish read them; R-44 gains the change-over step; R-38 the two
  read tools; traceability rows; version v0.20 (v0.19 is claimed by #129), date, change-log line.
- [X] T016 `docs/specs/DEVSPEC.md`: a new section for `game-manifests` (tables, rules, routes, errors, the start-up
  step, the MCP tools), the data model and migration lists, the MCP tool count, `AppProblem`'s new code; version
  v0.28, date, change-log line.
- [X] T017 `docs/specs/TESTSPEC.md`: a new section for the game-manifests scenarios, the counts and totals, the full
  gates of this pull request; version v0.30, date, change-log line.

### Phase 5b: Review fixes (pull request 1)

The independent review of pull request #130 (head `a994cb6`). Each finding is a task with its own commit on this
branch; ids continue after T036.

- [X] T037 [US6] One library read per manifest read (review finding 1). `language-assets.service.ts`
  `checkMany(apps, langCode)` opens the language's library once (not at all for no apps) and checks each app against
  it, as `forList` does; exported from the feature's `index.ts`. `game-manifests.service.ts`: the `checkApp` port
  becomes `checkApps(apps, langCode)`, called once per read with the checked games; a call that fails marks each of
  them `check-failed`; `ReadOptions.checkLimit` checks only the first games. MCP `game_manifests_get` passes
  `checkLimit: maxItems`, so entries `maxItems` drops are not checked. Wired in `src/app.ts`. Scenarios first in
  `game-manifests.service.feature` (one call for every game; the whole check failing; the limit) and
  `language-assets.service.feature` (several apps, one open; no apps, no open; other errors thrown).
- [X] T038 Duplicate games and the insert's unique keys (review finding 3). `game-manifests.repository.ts`
  `assertDistinctEntries`: a manifest listing a game twice throws, naming it, before anything is stored, on `insert`
  and `write`, in the mock and Postgres alike. `game-manifests.repository.postgres.ts`: a unique violation on insert
  is told apart by its constraint (`game_manifests_pkey` → `'id-taken'`, `game_manifests_one_language_manifest` →
  `'language-taken'`); any other is thrown, never answered `'language-taken'`. Scenario first in
  `game-manifests.repository.feature` (insert of a study and of a language manifest, and a write, each with a game
  twice: refused, nothing stored), on both implementations.
- [X] T039 The change-over reads the language manifests in one query (review finding 5). `game-manifests.adopt.ts`:
  one `findAll({ purpose: 'language' })` at every start instead of one `findLanguageManifest` per language. Scenario
  first: Story 1 scenario 5 in `game-manifests.adopt.service.feature` counts the start's reads.
- [X] T040 Missing scenarios (review finding 4), tests only. `game-manifests.adopt.service.feature`: a language
  manifest another instance made between the read and the insert (`'language-taken'`) is kept, nothing logged for it,
  the start goes on; two starts at once make exactly one language manifest per language without an error.
  `game-manifests.api.feature`: an `edit` token owned by an editor may create, rename, delete a manifest and add,
  change, pin, reorder and remove its games, as the editor would. This records today's rule (`signed-in` mount,
  `requireRole(EDITOR_ROLES)`); whether these REST writes should be session-only is a product question for the owner.
- [X] T041 The release gate between pull requests 1 and 2 (review finding 2), documents only, no behaviour change.
  The PR 2 task T042 (before T018: rebuild the language manifests nobody has edited at pull request 2's first start);
  `docs/migrations.md` (the 0036 row) and DEVSPEC section 39 say `develop` must not be released to `main` between
  the two pull requests, and why.
- [X] T043 The previous image's language delete (review finding 6), documents only. The 0036 row of
  `docs/migrations.md` says the previous image's language delete leaves that language's manifests behind, so a
  language re-created with the same code would take over the old manifest and its stale pins, and how to clear them.
- [X] T044 `docs/mcp-tools.md`: `game_manifests_get`'s `includeChecks` checks only the entries the answer keeps,
  reading the library once (T037). `docs/openapi.yaml` is unchanged: no route, field or error code moved.
- [X] T045 `docs/specs/DEVSPEC.md` for the review fixes: section 22 (`checkOne`, `checkMany`), section 39 (the
  release gate, one batched check per read and `checkLimit`, duplicate games and the insert's unique keys, the
  start-up's one query and the `language-taken` skip, the MCP checks, the edit-token question); still v0.28, one
  change-log line.
- [X] T046 `docs/specs/TESTSPEC.md` for the review fixes: section 46 (73 scenarios and what the new ones check),
  section 20 (29, `checkMany`), section 1 (3131 scenario lines), section 42 (the full gates after the fixes); still
  v0.30, one change-log line.

---

## Pull request 2: Publish from manifests (plan steps 5–8)

The language apps builder reads the language manifests, so Publish, the preview, the asset set, the activity
library, Home and the requirements tools ship the pinned versions; the Apps tab routes and `language_apps_*` tools
write the manifest and keep the old choices in step; pinned versions are protected; revisions record the manifest
versions; the content copy moves manifests.

### Phase 6: Publish and preview (US1, US2, US7)

- [X] T042 [US1] Refresh the untouched language manifests (review finding 2 of pull request #130; before T018's
  switch). Pull request 1 makes the manifests once, at the first start, and nothing keeps them in step until this pull
  request (Apps tab edits, uploads, a new language's packs and version deletes do not touch them), so `develop` is not
  released to `main` in between. `game-manifests.adopt.ts`: at this pull request's first start, before Publish reads
  the manifests, every language manifest nobody has edited (`version` = 1 and `createdBy` = `system`) is rebuilt from
  the app list of that moment, as the change-over makes it (same id, version 1, by `system`); an edited one is left
  alone; it runs once (a marker, or the rebuild sets something the next start sees). Scenarios first in
  `game-manifests.adopt.service.feature`: the app list changed after the first build (an app added, one removed from
  the Apps tab, a newer pack uploaded) and the rebuilt manifest lists the new list with the new pins; an edited
  manifest is kept; a second start rebuilds nothing.
  *Built:* the "once" is a marker: a new table `game_manifest_steps` (`name` PK, `done_at`; migration
  `0037_game-manifest-steps` with its guarded down) records the step `121-refresh-untouched-language-manifests` after
  the rebuild; `ensureLanguageManifests` rebuilds only while it is absent, and records it at every database's first
  start of this version, so manifests made later (a new language's empty one, this start's own) are never rebuilt. The
  repository gains `stepDone` and `recordStep` (contract on mock and Postgres); the content copy leaves the table
  behind.
- [X] T018 [US1, US2] Builder from manifests. `src/features/game-manifests` `publishedManifestOf(langCode)` (the seam
  for #122: the language manifest); `src/features/language-apps/language-apps.builder.ts` and `.inputs.ts`: lists
  come from `assembleManifestApps` over the published manifest's entries (a port wired in `src/app.ts`), then the
  games available to add as `state: 'removed'`; `LanguageApp` lists gain optional `manifest { id, version }` and per
  pack `newest`. Scenarios first: the change-over equality (`game-manifests.adopt.service.feature`: for the fixtures
  and generated sets of packs and overrides, the preview and the generated v2 files after the start-up step equal
  those of the old builder byte for byte); Story 2 scenarios 1 to 7 in `revisions.api.feature`; the asset set and
  the requirements tool's app entry come from the manifest (one scenario each).
  *Built* (code on `develop` as the base): the seam is `publishedManifests(langCodes)` (a batch, two reads for any
  number of languages, so Home's `include=checks` and the snapshot stay one load), not `publishedManifestOf`; the
  builder's optional port `manifests` is wired in `src/app.ts`, and `assemblePublishedApps` (pure, exported) builds
  each list. The Apps tab's previous-image builder stays on the automatic rule. The equality scenarios compare
  `generateV2Files` over 300 seeded random sets; the preview compares exactly those files, so it is covered by them.
  Story 8 scenario 1 is in `language-apps.api.feature` and `language-apps.mcp.feature`. Existing scenarios that
  uploaded a version and expected it to ship now move the pin first (preview AC2, `revisions_get_status`, delete
  AC11); scenarios that deleted a pinned version now expect `pinned-version-missing` on the app list (delete AC11
  force, AC12, clean-up AC13) until T025 refuses that delete and keeps pinned versions.
- [X] T019 [US7] Revisions record their manifests. `revisions.service.ts` fills `manifests` (one
  `{ langCode, manifestId, version }` per language file, in file order) on Publish and copies the target's on a
  rollback; `Revision`/`RevisionDetail` gain optional `manifests`; OpenAPI. Scenarios first: Story 7 scenarios 1 to 3
  in `revisions.api.feature` (and the service feature).
  *Built:* one API scenario covers Story 7 scenarios 1 to 3 (publish, pin move, publish, rollback: files back, the
  target's manifests recorded, the manifest still pinning the new version, the preview showing it again); the
  repository contract records `manifests` on finish. A publish whose lists were not built from manifests (the builder
  without its port, as in the service scenarios' fakes) records null, so `manifests` is left out.
- [X] T020 [US7] The preview's rollback warning, rules. `RevisionPreview.rollbackWarning` (`REPUBLISHES_CURRENT_PINS`,
  `liveRevision`, `rollbackOf`, `message`, `apps[]` by language then file order, capped at 200 with `appsTotal`) from
  the preview's own comparison. Scenarios first in the revisions service feature: rollback live and pins equal → none;
  pins differ → the app and its pack; ordinary publish live → none; pin moved back → the app gone.
  *Built:* `rollbackWarningOf` in `revisions.service.ts` over the preview's explained `changes` (no extra read); a
  pack whose pinned side is gone is not listed (the app's other changes are in `changes`). "Pin moved back" is the
  scenario with two languages, one pinning the live pack again; a fifth scenario checks the cap of 200.
- [X] T021 [US7] The rollback warning over HTTP and MCP. `GET /api/revisions/preview` and `revisions_get_status.pending`
  carry it (apps capped at `maxItems`); OpenAPI. Scenarios first: Story 7 scenarios 4 and 5 in `revisions.api.feature`
  and the revisions MCP feature.
  *Built:* the REST scenario (in `revisions.rollback.api.feature`, after its Background's two publishes) passed as
  soon as T020 put the warning in the preview; `revisions_get_status.pending.rollbackWarning` filters its apps by
  `language` like the other lists, caps them at `maxItems` with `appsTotal`/`appsTruncated`, and is left out when no
  app is left. OpenAPI documents `RevisionPreview.rollbackWarning`.

### Phase 7: Apps tab and tools on the manifest (US8)

- [X] T022 [US8] Apps tab adapters. `src/features/language-apps/language-apps.overrides.ts` becomes an adapter over the
  language manifest (ports wired in `src/app.ts`): state `on`/`off` sets `enabled` (a removed app is added at the end,
  pinned to the newest ready versions), `removed` deletes the entry, title sets the entry's title (404 when not an
  entry), order reorders the entries, reset switches on and drops the title; each change + 1 version; and in the same
  write the equivalent `language_app_overrides` rows (research R8). Scenarios first: Story 8 scenarios 1 to 4 in
  `language-apps.api.feature` and `language-apps.overrides.service.feature`.
  *Built* (code on `develop` as the base): the manifest side is `game-manifests` `changeLanguageEntries(code, by,
  edit)` (no version check, the language manifest made when missing as T047), reached through the port
  `LanguageAppOverridesDeps.manifest { change, previousList }`. Decided while building: an app switched on (or reset)
  that is not in the manifest comes back at the end with the title its old choice kept, pinned as the change-over pins
  (newest ready version, else the newest, which then shows its problem), so the Apps tab refuses nothing it accepted
  before; an app with no language pack changes only its old choice; a title for an app that is not a game of the
  manifest is 404. The old choices are written right after the manifest (two features, so not one transaction), and
  when the previous image's list would order the games differently every game gets its position as saved order.
  Reset keeps the app's place (spec A6): the REST AC5 and MCP AC6 reset scenarios now expect the saved order kept, and
  `reset` takes who (the manifest records it). Story 8 scenario 1 (the list from the manifest) moves to T018, which
  switches the reads.
- [X] T023 [US8] The language app tools. `language_apps_*` through the adapters, descriptions updated; Story 8 scenarios
  2 and 5 in `language-apps.write.mcp.feature` and `language-apps.mcp.feature`.
  *Built:* both scenarios are in `language-apps.write.mcp.feature` (the writes and what they publish: nothing); the
  descriptions now say the list is the language manifest, that `removed` takes an app out of it (its saved title kept,
  its order not: it comes back at the end) and that reset keeps the place. The list tool's own scenario of the manifest
  read lands with T018.
- [X] T024 [US8] The previous image. `__tests__/game-manifests.expand.db.feature`: after manifest edits through the
  Apps tab, the old builder on the overrides alone gives the same apps, titles and order (versions aside).
  *Built* right after T018 (it only adds a scenario): through the whole app on Postgres, Apps tab changes to two
  languages (off, retitle, reorder, removed and back on, reset); the automatic builder over the stored choices lists
  the same apps, states, titles and visibility, in the same order. Without the order write of T022 it fails.

### Phase 8: Pinned versions, copy (US6)

- [X] T025 [US6] Pinned versions are kept. `game-manifests` `pinnedBy(itemIds)`; `content-items` port: `DELETE
  /api/content-items/:id` refuses with 409 `VERSION_IS_PINNED` `{ manifests }` before `VERSION_IS_LIVE`, `force`
  does not skip it; the superseded rule keeps pinned versions; OpenAPI. Scenarios first: Story 6 scenarios 1 and 2 in
  the content-items service and API features.
  *Built:* the port is `ContentItemsServiceDeps.pinnedBy(itemIds)` (a map of the pinned ones; game-manifests
  `pinnedBy`, any purpose, two reads), also read by T026. The scenarios T018 left on `pinned-version-missing` (delete
  AC11 force, AC12, clean-up AC13) now move the pin first or expect the version kept; the old AC11 scenario became the
  pinned refusal, and a new AC11 scenario deletes a live version whose pin was moved.
  The full gates at the end found one more: the old-model rebuild outline in `publishing.api.feature` deleted the pinned
  ...006; its row now deletes the unpinned ...005 (a follow-up commit under this task id; fast mode had not run that file).
- [X] T026 [US6] `pinnedBy` on content items. `GET /api/content-items`, `/{id}`, `content_items_list`,
  `content_items_get`: optional `pinnedBy [{ id, name, langCode }]`; `newest`'s description no longer says "what the
  next Publish ships". Scenarios first in the content-items API and MCP features.
  *Built:* the service adds `pinnedBy` in `list`, `get` and `update` (the notes change answers as `get` does, so
  `content_items_update_notes` keeps REST parity), from the T025 port in one read per call. The `status` and
  `newest` descriptions of the tools now say a version ships once a manifest pins it.
- [X] T027 Content copy. `src/shared/db/copy/copy-plan.ts`: `game_manifests` (language column `lang_code`) and
  `game_manifest_entries` (parent row) moved after `content_items` and `language_app_overrides`. Scenarios first in
  the copy-plan scenarios.
  *Built:* both tables move (every purpose), `game_manifest_steps` stays behind; the Postgres copy scenarios get a
  French language manifest pinning the two copied content items; `docs/content-copy.md` and the cut-over runbook's
  table count (29) follow.

### Phase 8b: Added while building pull request 2

Appended while building (ids continue after T046). **Order of work**: T042, T047, T022, T023, T018, then the rest in
the listed order (T024, a scenario only, went in right after T018), then T048 and T049 before T028–T030. T022 and T023 come before T018 because the Apps tab's list reads the builder: had T018 switched the
builder to the manifests first, every Apps tab and `language_apps_*` change would have been invisible until T022, and
the commits in between red. With T022 first the adapters write the manifest and the old choices together while the
list still reads the old choices, so both agree at every commit; T018 then switches the reads, and Story 8 scenario 1
(the Apps tab lists the manifest's games) lands with it.

- [X] T047 [US3] A missing language manifest is made when it is needed (open point of the review of pull request
  #130). `game-manifests.service.ts`: `getLanguage` (REST `GET /language/:code`, MCP `game_manifests_get` with
  `language`) makes the language's empty language manifest by `system` when it has none, as `createLanguageManifest`
  does, so a language whose create failed to make it recovers without a restart; T022's Apps tab adapters use the same
  step. Scenario first in `game-manifests.service.feature` (the step that expected a NotFoundError for it is removed).
- [X] T048 `docs/openapi.yaml`: what the tasks above did not already document: the app list's `manifest` and each
  pack's `newest`, the Apps tab routes on the manifest (state, title, order, reset), Publish and the preview built from
  the manifests. (`Revision.manifests`, `rollbackWarning`, `VERSION_IS_PINNED` and `pinnedBy` went in with T019,
  T021, T025 and T026.) Added because the brief of pull request 2 asks for it before the four documents.
- [X] T049 `docs/mcp-tools.md`: the entries this pull request changed (`language_apps_*`, `content_items_*`,
  `requirements_list_missing`, `revisions_get_status`). Pulled forward from T033 at the brief's request; T033 keeps the
  overview and the tool count after #113 merges.

### Phase 9: Living documents (pull request 2)

- [X] T028 `docs/specs/PRD.md`: R-19, R-28, R-29, R-30, R-32, R-33, R-38, R-44, R-50 changed; R-52 and R-53 no
  longer partly built; traceability; version, date, change-log line.
  *Built:* v0.22, the version the brief of pull request 2 sets; R-38 needed no change (no tool was
  added or removed); the traceability rows name `revisions`, `content-items` and `assemblePublishedApps`, and the web
  screen for manifests as #123 (the Manifests page), not #121.
- [X] T029 `docs/specs/DEVSPEC.md`: sections 8.2, 16, 21, 22, 24, 25, 28.5, 30, 32, 33, 33.1, 35 and the
  game-manifests section; version, date, change-log line.
  *Built:* v0.31, then v0.34 at the merge of `develop` with #114 (DEVSPEC v0.33). Sections 30, 32 and 35 needed no change (the v2 files keep their format; the developer spec
  documents are pull request 3). The release gate between the two pull requests is lifted in section 39 and in the
  0036 row of `docs/migrations.md` (same commit): Publish now reads the manifests, the untouched ones are rebuilt
  first (T042), pins are protected (T025) and the previous image's list stays equal (T024).
- [X] T030 `docs/specs/TESTSPEC.md`: the new and changed scenarios, counts, full gates; version, date, change-log
  line.
  *Built:* v0.36 (develop reached v0.35 with #114 before this pull request; v0.33 was taken meanwhile). The counts
  and the full gates are of `3a65a58`, the merge of `develop` at `63df276`.

### Phase 9b: Review of pull request 2

The independent review of `535ee80` (APPROVE WITH NITS). Ids continue after T049; one commit per finding.

- [X] T050 The pin check and the delete are one step (review finding 1, important). `ContentItemsRepository`
  gets `deleteUnpinned(ids)`: it deletes the given ids no manifest pins and answers `{ deleted, pinned }`, with the pin
  check inside the delete (Postgres: one transaction that locks the rows `for update`, reads the pins through
  game-manifests' `pinnedItemIdsIn(tx, ids)` and deletes the rest; the mock: game-manifests' `pinnedItemIds` with no
  await between the check and the delete; wired in `src/shared/data/repositories.ts`). `deleteVersion` uses it and
  answers 409 `VERSION_IS_PINNED` when a pin landed after its own check (the pending deletion is taken back);
  `removeSuperseded` keeps such versions, takes back their pending deletions and leaves them out of its answer.
  Scenarios first: the repository contract (mock and Postgres), `content-items.delete.service.feature` and
  `content-items.cleanup.service.feature`.
- [X] T051 Rolling forward after the previous image (review finding 2, important), documents only. The 0036 and
  0037 rows of `docs/migrations.md` and DEVSPEC 39.4: the Apps-tab edits made on the previous image (written only to
  `language_app_overrides`) are lost when this image runs again; re-apply them by hand, and deleting the
  `game_manifest_steps` row helps only the manifests nobody edited.
- [X] T052 A pin and the delete of its version wait for each other (automated security check of T050). T050 locked
  the rows on the delete's side only; a manifest write took no lock on what it pins, so a pin not yet committed when
  the delete read the pins could still leave a manifest pinning a deleted row. `game-manifests.repository.postgres.ts`:
  `insert` and `write` lock the versions they newly pin through the `lockPins` port (content items'
  `lockContentItemsIn`, `select … for key share` in id order, wired in `src/shared/data/repositories.ts`) in their own
  transaction, and a version already gone is 422 `UNKNOWN_VERSION` with nothing stored; a pin the manifest already held
  is not checked. This covers every manifest write (adding a game, moving a pin, the Apps tab, the start-up step and
  its refresh); the content copy loads into an empty database in one transaction with its content items, so it needs
  none. `deleteUnpinned` locks its rows in id order too. No foreign keys; the mock is unchanged. Scenarios first in
  `game-manifests.pin-lock.db.feature` (Postgres only), each holding the other side's transaction open by hand, so
  they fail on every run without the lock.
- [X] T053 Which edits the previous image publishes (review finding 3, important), documents only. The 0036 row of
  `docs/migrations.md` and the opening of DEVSPEC section 39: the same lists only for the Apps tab's and the
  `language_apps_*` tools' edits; the manifest REST writes (`/entries`, entry `PATCH` and `DELETE`, `/pins`,
  `/order`) change only the manifest.
- [X] T054 The Apps tab's two writes (review finding 4, nit), documents only. DEVSPEC 21.2: the manifest, the override
  and `keepOrder` are separate writes; what a failure after the manifest's write leaves, and that sending the same
  request again is safe.
- [X] T055 Retitling an app that is not in the manifest (review finding 5, nit), documents only. It is 404 now where
  the title used to be saved on the override. The web app (`origin/main` and `origin/develop`, read only) shows
  "Edit title" only on apps that are not removed (`LanguageAppRow.tsx`), so no screen sends it: the change is
  documented in DEVSPEC 21.2 and `docs/openapi.yaml` (`setLanguageAppTitle`) instead of restored.
- [X] T056 `docs/specs/DEVSPEC.md` for T050 and T052: section 16.3 (pins and deletes are atomic, the clean-up keeps
  a version pinned after its scan) and 39.2 (the pin writes' locks); still v0.34, one change-log line for T050 to
  T056 (T051, T053 to T055 edited their sections in their own commits).
- [X] T057 `docs/specs/TESTSPEC.md` for the review: sections 1 (283 feature files, 3213 scenario lines, 310 step
  files), 15, 39 and 46 (`game-manifests.pin-lock.db.feature`), 42 (the full gates on `bbee0d1`); still v0.36, one
  change-log line. The PRD is unchanged (no requirement moved).

---

## Pull request 3: Documents for developers (plan step 9)

- [X] T031 `docs/game-developer-spec/parent-app-contract.md` 1.1 → 1.2: sections 1 and 14 ("each language file is made
  from that language's manifest; other manifests are not published in this version"), 9.3 (a new pack id appears when
  staff move a pin); samples unchanged (`developer-spec.samples.feature` passes without `UPDATE_PARENT_APP_SAMPLES`).
- [X] T032 `docs/game-developer-spec/game-developer-spec.md`: sections 11.1, 11.7, 11.8 and checklist item 13 (an
  upload ships once staff add the game or move the pin; `newest`; `pinnedBy`).
- [X] T033 `docs/mcp-tools.md`: the changed `language_apps_*`, `content_items_*`, `requirements_list_missing` and
  `revisions_get_status` entries and the overview; the tool count after #113 merges.
- [X] T034 `docs/specs/PRD.md`: R-40 (contract 1.2); version, date, change-log line.
- [X] T035 `docs/specs/DEVSPEC.md`: the contract version and the developer spec references; version, date,
  change-log line.
- [X] T036 `docs/specs/TESTSPEC.md`: counts and gates; version, date, change-log line.

### Review of pull request 3

The independent review of `7bfbb04` (CHANGES REQUESTED, wording only). Ids continue after T057; one commit per
finding; documents only, the document versions stay as they are.

- [X] T058 The overview of `game-developer-spec` (review finding 1, high): "How it reaches children" said a new app is
  on by default, against 11.1 and 11.8. Staff add the game or move its pins, then press Publish; the 2.3 change-log
  entry names the overview.
- [X] T059 A game added before its core (review finding 2, medium). Only REST `POST …/entries` refuses it (422
  `NO_BOOK_PACK`, `PACK_NOT_READY`); the Apps tab's re-add and `language_apps_set_state` add it with a null core pin
  (`changeLanguageEntries`), and no upload fills it. `game-developer-spec` 11.6, DEVSPEC 21.2 and the 422 row of 39,
  `docs/mcp-tools.md` (language apps): it stays out of Publish until staff pin the core; DEVSPEC change-log line.
- [X] T060 Which version a re-add pins (review finding 3, low). The Apps tab and `language_apps_set_state` pin
  `newestReady ?? newest` per part: `game-developer-spec` 11.8 (adding a game, and moving a pin by re-adding) and the
  language apps and Manifests overviews of `docs/mcp-tools.md` add "the newest if none is ready yet, which then shows
  as a problem". The REST add pins ready versions only, so 11.8's adding sentence scopes it to the Apps tab. DEVSPEC
  21.2 already says so.
- [X] T061 What `available` lists (review finding 4, low): `game-developer-spec` 11.7 says the games with a ready
  (fully stored) language pack, as `availableOf` in `game-manifests.view.ts` and DEVSPEC 39 do.
- [X] T062 The pull request description (review finding 5, low), outside the repository: Release says staff add a game
  with Re-add on the Apps tab (or the REST route), the rollback bullet points to `docs/migrations.md` 0036 for language
  deletes; a Review section and a plain list of what to tell staff and game teams before the release.

---

## Dependencies

- T001 → T002 → T003 → T004 → T005 → T006 → T007 → T008 → T009 → T010 → T011 → T012 → T013 → T014 → T015–T017.
- Pull request 2 starts from pull request 1 merged into `develop`: T042, then T018 (everything else reads the builder),
  then T019–T021, T022–T024, T025–T027 in that order, then T028–T030.
- Pull request 3 after pull request 2 (it describes the switched behaviour); T033 after #113 merges.

## Implementation strategy

Pull request 1 is the MVP of the data: manifests exist and match today's lists, with no effect on phones. Pull
request 2 is the behaviour change (pinned versions ship); it must merge before the next `develop` into `main`, or
editors' pin moves would not reach Publish. Pull request 3 carries the documents game teams read.
