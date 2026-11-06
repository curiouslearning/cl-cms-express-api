# Tasks: Per-language asset repository (language library)

**Jira**: [CLT-121](https://curiouslearning.atlassian.net/browse/CLT-121)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-library-contract.md](contracts/language-library-contract.md), [quickstart.md](quickstart.md)

One commit per task (constitution VIII), subject `<type>(library): <TaskID> <summary>`, body `Spec:
specs/019-language-library/tasks.md#<TaskID>` and the trailer `Refs: CLT-121`. `npm run typecheck`, `npm run lint`,
`npm run test:coverage` (>= 80 %), `npm run test:db` and `npm run build` pass before each commit (run in Docker, see
CLAUDE.md). Scenarios are written first and seen to fail (Red) inside each task. Every migration is generated with
`npm run db:generate -- --name <change>`, ships with its `drizzle/down/<tag>.sql` in the same commit, and
`docs/openapi.yaml` is updated in the task that adds or changes an operation (the contract test enforces it).
Migration numbers follow task order: 0015 (T001), 0016 (T002), 0017 (T006), 0018 (T008), 0019 (T011), 0020 (T013).

## Phase 1: Foundation

- [ ] T001 [US2] Words gain `gloss` and `tags` (migration 0015, FR-002, FR-006).
  - **Red first**: `phonics.api.feature`: a word created with `gloss` and `tags` reads them back on list, get, post,
    patch and audio upload; omitted gives `null` / `[]`; `PATCH tags` replaces the list; `gloss: ""` clears to null;
    bad tags (over 20, over 40 characters, blank, duplicate) and a gloss over 500 are 400; existing exact-shape
    scenarios gain `"gloss": null, "tags": []`. `phonics.repository.feature` (mock and Postgres): both fields persist;
    an empty tag list is stored as null. `phonics.service.feature`: normalisation (trim, dedupe check).
  - **Add**: `words.gloss`, `words.tags` (`phonics.schema.ts`), generated `0015_words_gloss_tags.sql` + down
    (`-- guard: column words.gloss`, `-- guard: column words.tags`); `WordRecord`/`WordPatch`, fixtures, mock and
    Postgres repositories, `createWordSchema`/`updateWordSchema`, `Word` type and `presentWords`, openapi `Word`
    schema and the word write bodies.

- [ ] T002 [US1] Registry of library assets with backfill (migration 0016, FR-003, FR-004, FR-021).
  - **Red first**: `library.keys.feature` (pure): slug rule (trim, lower-case, whitespace to `-`, Unicode kept, empty to
    `h<hash8>`, 60-code-point cut), `-2`/`-3` suffixes on collision, "A" and "a" give `a` and `a-2`.
    `library.repository.feature` (mock and Postgres): `registerAssets` assigns unique keys per language, is
    idempotent (same id twice keeps the first key), retries a key unique-violation, `retire` sets `retiredAt` and keeps
    the key reserved, `listAssets(language, type?)`, `findAsset(id)`. `library.registry.backfill.db.steps` (Postgres
    only): after `db:seed`, re-running the migration's backfill statements leaves exactly one registry row per
    seeded grapheme, phoneme and word with the same ids and unique keys, and a second run changes nothing; the existing
    up -> down -> up round-trip passes.
  - **Add**: `src/features/library/` skeleton (`index.ts`, `library.schema.ts` `libraryAssetsTable`,
    `library.keys.ts`, `library.repository.ts` registry part, mock, Postgres, fixtures, `libraryModule` stub with no
    routes); generated `0016_library_registry.sql` plus the hand-appended backfill (data-model.md) and
    `drizzle/down/0016_library_registry.sql` (`-- guard: table library_assets`); `Repositories.library` in
    `src/shared/data/repositories.ts`; table in `src/shared/db/schema.ts`; `seedLibrary` in `seed.ts`
    (registers the seeded phonics assets); a `docs/migrations.md` note that rolling back 0016 discards registry rows
    the next migrate rebuilds.

## Phase 2: Browse the library (US1, P1)

- [ ] T003 [US1] Reconcile registry with phonics (FR-011, R2, R3).
  - **Red first**: `library.service.feature` with fakes: reconcile registers missing assets with keys, retires rows
    whose asset is gone, never rewrites a key, resolves a key collision by retrying with the next suffix; the phonics
    `assetEvents` hook registers a new word, grapheme and phoneme and retires a deleted one, and a throwing hook
    does not fail the phonics write (the request still answers 201/204). `phonics.api.feature`: creating and deleting
    through the HTTP routes calls the hook once; an edit calls none.
  - **Add**: `phonics.library-source.ts` (`phonicsLibrarySource(repository)` returns `SourceAsset[]`: type, id, text,
    gloss, tags, audio state, sounds with/total audio, audio object keys, reference targets, content fingerprint
    input, timestamps, per R5/R6/R8), exported from `phonics/index.ts`; `assetEvents` optional dep in
    `PhonicsServiceDeps`, called after create/delete of grapheme, phoneme, word; `library.source.ts`;
    `createLibraryService` with `reconcile(language)` and `registerAsset`/`retireAsset`; `app.ts` builds
    `libraryModule` and passes the lazy hook to phonics.

- [ ] T004 [US1] Library summary and asset list (FR-007, FR-008, R4, R10).
  - **Red first**: `library.read.api.feature`: counts per type with `missingAudio` for the spec's US1 scenarios;
    `type`, `audio=missing|linked`, `q` (case-insensitive), `tag`, `sort`, `limit`/`offset` and `total`; grapheme and
    phoneme audio-state rules (R5); keys present; a word created through `/api/words` appears (reconcile);
    400 for missing `language`/`type`, unknown `type`/`audio`/`sort`, `limit` 0 or 201, negative `offset`; contributors
    can read; unknown language gives zeros. `library.service.feature`: the filter and paging logic with fakes.
  - **Add**: `library.read.service.ts`, `library.validation.ts`, `library.routes.ts` (`GET /summary`, `GET /assets`),
    `library.types.ts`; mount `/api/library` (signed-in) in `app.ts`; openapi tag `library`, schemas and both
    operations. `usedByApps` is `[]`, `latestSnapshotId` is `null` and `usedBy` is not yet accepted (T010, T012).

- [ ] T005 [US1] Asset detail (FR-009 without usedBy).
  - **Red first**: `library.read.api.feature`: detail of a grapheme (notes, image flag, sounds with audio paths), a
    phoneme (sounds using it), a word (ordered segments), a sentence and a syllable; 404 for an unknown, malformed
    (400) and a retired id; the id is the same one `/api/words/{id}` accepts.
  - **Add**: `GET /api/library/assets/{id}`, the discriminated `detail`, `SoundView`/`SegmentView` mapping;
    openapi operation and schemas. `usedBy` is `[]` until T010.

## Phase 3: Syllables and sentences (US2, P1)

- [ ] T006 [US2] Syllables: table, repository, CRUD without audio (migration 0017, FR-001, FR-012 part, FR-013, FR-015, FR-021).
  - **Red first**: `library.repository.feature` (mock and Postgres) for syllables: insert registers the registry row
    atomically (rolled back on a unique violation), `taken` on a duplicate text in a language, `no-language`, update
    (`taken` on rename clash, `updatedAt`), delete retires the registry row; `library.syllables.api.feature`: create
    201 + `Location` + key, list by text, get, patch, delete 204, 409 duplicate, same text allowed in another
    language, 400 for unknown language / blank text / malformed id / unknown field, 403 for a contributor, library list
    `type=syllable` shows it; `library.service.feature`: clock and id fakes.
  - **Add**: `syllablesTable`; generated `0017_syllables.sql` + down (`-- guard: table syllables`); records,
    repository methods, mock/Postgres (language lock for share like phonics), fixtures;
    `createSyllablesRouter` mounted at `/api/syllables` (signed-in); `countForLanguage` wired into the languages delete
    guard (`app.ts`) and `countLibraryRows` into the Postgres language lock count (`repositories.ts`), scenarios in
    `languages` for "a language with syllables cannot be deleted"; `src/shared/http/media-types.ts` created by moving
    `mediaType`/extension tables/`DEFAULT_MEDIA_LIMIT` and the multipart `withFile`/`sendFile` helpers out of
    `phonics.media.ts`/`phonics.routes.ts` (phonics re-imports them; its scenarios unchanged); openapi operations and
    `Syllable` schema.

- [ ] T007 [US2] Syllable audio, usages, referenced-delete guard (FR-012, FR-014).
  - **Red first**: `library.syllables.api.feature`: `PUT .../audio` (200 `hasAudio` true), replace in place,
    `GET` bytes + type + `Cache-Control: private, no-cache`, `DELETE` 204 (idempotent), 404 without audio, 415 / 400
    empty / 413 / 404, deleting the syllable removes the stored object, library `audio=linked` lists it;
    `GET /:id/usages` returns `[]` (and the usages of a seeded reference row when one targets it); a delete is 409
    `REFERENCED` when the references port reports a live reference. `library.service.feature` with fakes.
  - **Add**: `library.media.ts` (syllable part), routes, `LIBRARY_OBJECT_PREFIXES` (`syllables`) exported and used by
    `db:reset` (`src/shared/db/cli.ts`), openapi operations.

- [ ] T008 [US2] Sentences: table, repository, CRUD without audio (migration 0018, FR-001, FR-012 part).
  - **Red first**: as T006 for sentences, plus `gloss` round-trip (`null`, `""` clears, over 500 is 400), text up to
    500 characters, key slug cut at 60 code points, a sentence and a syllable with the same text coexist.
  - **Add**: `sentencesTable`, generated `0018_sentences.sql` + down (`-- guard: table sentences`), repository
    methods, mock/Postgres, fixtures, `createSentencesRouter` at `/api/sentences`, `countLibraryRows` includes
    sentences, language-delete scenario, openapi `Sentence`.

- [ ] T009 [US2] Sentence audio, usages, referenced-delete guard (FR-012, FR-014).
  - **Red first**: as T007 for sentences.
  - **Add**: sentence part of `library.media.ts`, routes, `sentences` in `LIBRARY_OBJECT_PREFIXES`, openapi operations.

## Phase 4: Used by (US3, P2)

- [ ] T010 [US3] "Used by": apps port, list filter, detail, usages endpoint (FR-009, FR-010, R6).
  - **Red first**: `apps.repository.feature` (mock and Postgres): `targetApps()` returns the distinct
    `(refType, targetId, appId, appName)` of live references only. `library.read.api.feature` with a seeded FTM
    content referencing a word and a grapheme: list items carry `usedByApps`; `usedBy=<appId>`, `any`, `none` return the
    exact sets; a malformed `usedBy` is 400; detail `usedBy` groups app -> contents -> paths with `active`; a phoneme is
    used through its sounds; a grapheme through itself or its sounds; syllables and sentences give `[]`;
    `GET /api/library/assets/{id}/usages` equals `GET /api/words/{id}/usages` for a word.
  - **Add**: `references.targetApps` in `apps/index.ts`, the repository port, mock and Postgres (one join
    query); wiring in `app.ts`; `usedBy` and `usages` in the library read service and routes; openapi.

## Phase 5: Snapshots (US4, P2)

- [ ] T011 [US4] Snapshot tables and repository (migration 0019, FR-016, FR-020).
  - **Red first**: `library.repository.feature` (mock and Postgres): `insertSnapshot` assigns `n` = max + 1 per
    (language, day), a racing insert retries and both succeed with distinct `n`, items persist and read back in order,
    `latest(language)`, `list(language, page)` newest first, `get(id)`; no update or delete method exists (type-level
    check in the service scenario).
  - **Add**: `librarySnapshotsTable`, `librarySnapshotItemsTable`, generated `0019_library_snapshots.sql` + down
    (guards for both tables), records, repository methods, mock/Postgres, fixtures (none seeded), schema export.

- [ ] T012 [US4] Snapshot service and endpoints (FR-016 to FR-018, R8).
  - **Red first**: `library.snapshots.api.feature`: create 201 `<lang>-<today>.1` with one item per asset (every type,
    including a syllable and a sentence), fingerprints present, audio fingerprint null without audio and the SHA-256
    of the bytes with it; unchanged library gives 200 and the same snapshot; replacing audio or editing a text gives
    `.2`; a snapshot read after edits and deletes is unchanged; `latest`, by id, list paged newest first; 404 unknown
    id and no snapshot; 400 unknown/blank language; 403 contributor; summary `latestSnapshotId` set. `library.service.feature`:
    fixed clock (UTC day rollover), id format with a hyphenated language code (`pt-BR-2026-11-06.1`), digest
    determinism, reconcile runs first, audio hashing reads through the object store with bounded concurrency.
  - **Add**: `library.fingerprint.ts`, `library.snapshots.service.ts`, routes (`POST /snapshots`, `GET
    /snapshots/latest`, `GET /snapshots/{id}`, `GET /snapshots`), `latestSnapshotId` in the summary, snapshots counted
    by `countLibraryRows`, language-delete scenario, openapi.

## Phase 6: Syllable composition (US5, P3)

- [ ] T013 [US5] Syllable segments and the sound guard (migration 0020, FR-005, R7).
  - **Red first**: `library.syllables.api.feature`: create/patch with `segments` returns ordered segments with grapheme
    text and phoneme; omitted is `[]`; a foreign or unknown sound is 400 at `segments.<i>`; the library detail of a
    syllable lists them; `phonics.api.feature`: deleting a sound, grapheme or phoneme used by a syllable is 409; the
    fingerprint of a syllable includes its segments (`library.service.feature`).
    `library.repository.feature` (mock and Postgres): segments persist with the syllable atomically and replace on
    patch, deleting a syllable removes them.
  - **Add**: `syllableSegmentsTable`, generated `0020_syllable_segments.sql` + down (`-- guard: table
    syllable_segments`), repository, service, `soundInUse` dep in phonics (`deleteSound`, `deleteGrapheme`) wired in
    `app.ts`, `languageSounds` port from phonics, validation and openapi `segments`.

## Phase 7: Polish

- [ ] T014 [Polish] End-to-end scenario, docs sweep, gates.
  - **Red first**: `library.api.feature` end to end (quickstart steps 2 to 8 on mocks); `scripts.db.steps` /
    `db:seed` twice is idempotent for the registry, syllables and sentences; `db:reset` clears the library object
    prefixes; the openapi contract test lists every library, syllable, sentence and snapshot operation.
  - **Add**: `docs/openapi.yaml` review (every operation: `operationId`, `security`, `x-roles`, 400s, 404s, 413/415
    on uploads), `env.README.md` and `README.md` mention of the library (if they list endpoints), tick the checklist,
    final coverage and `test:db` run recorded in the commit body.

## Dependencies

T001 -> T002 -> T003 -> T004 -> T005; T006 needs T002/T003 (registry, reconcile) and T004 for the list scenarios;
T007 -> T006; T008 -> T006 (media-types move); T009 -> T008, T007; T010 -> T005; T011 -> T006, T008; T012 -> T010,
T011; T013 -> T007, T011; T014 last. T006-T009 and T010 are independent of each other after T005 (run in order of
the migration numbers, which are fixed).
