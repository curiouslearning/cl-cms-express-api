# Tasks: Per-language asset repository (language library)

**Jira**: [CLT-121](https://curiouslearning.atlassian.net/browse/CLT-121)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/language-library-contract.md](contracts/language-library-contract.md), [quickstart.md](quickstart.md)

One commit per task (constitution VIII), subject `<type>(library): <TaskID> <summary>`, body `Spec:
specs/019-language-library/tasks.md#<TaskID>` and the trailer `Refs: CLT-121`. `npm run typecheck`, `npm run lint`,
`npm run test:coverage` (>= 80 %), `npm run test:db` and `npm run build` pass before each commit (run in Docker, see
CLAUDE.md). Scenarios are written first and seen to fail (Red) inside each task. Every migration is generated with
`npm run db:generate -- --name <change>` and ships with its `drizzle/down/<tag>.sql` in the same commit;
`docs/openapi.yaml` is updated in the task that adds or changes an operation (the contract test enforces it).
Migration numbers follow task order: 0015 (T002), 0016 (T003), 0017 (T004), 0018 (T009), 0019 (T011), 0020 (T014).
There is no backfill and no reconcile anywhere (research RD1); syllable composition is not built (RD3).

## Phase 1: Foundation

- [X] T001 [Foundation] Object-store checksums and shared fingerprint helpers (no migration, R8).
  - **Red first**: `object-store` scenarios for the memory, local and GCS (fake bucket) drivers: `putFile`/`putBytes`
    return `{ size, checksum }`; memory/local `sha256:<hex>` of the stored bytes, GCS `md5:<hex>` from the upload
    response metadata with no extra read (the fake bucket counts reads); a replaced identical file gives the same
    checksum. `fingerprint.feature` (pure): canonical JSON with sorted keys, content/audio/image formulas of
    data-model.md, the `legacy|` fallback.
  - **Add**: `ObjectStore` return type, the three drivers and every caller (callers ignore the new field),
    `src/shared/data/fingerprint.ts`.

- [X] T002 [US2] Words gain `gloss` and `tags` (migration 0015, FR-002, FR-006).
  - **Red first**: `phonics.api.feature`: a word created with `gloss` and `tags` reads them back on list, get, post,
    patch and audio upload; omitted gives `null` / `[]`; `PATCH tags` replaces the list; `gloss: ""` clears to null; bad
    tags (over 20, over 40 characters, blank, duplicate) and a gloss over 500 are 400; existing exact-shape scenarios
    gain `"gloss": null, "tags": []`. `phonics.repository.feature` (mock and Postgres): both persist; an empty tag list
    is stored as null.
  - **Add**: `words.gloss`, `words.tags`, generated `0015_words_gloss_tags.sql` + down (guards for both columns),
    records/patches, fixtures, mock and Postgres repositories, Zod schemas, `Word` type and presentation, openapi.

- [X] T003 [Foundation] Stored fingerprints on phonics rows (migration 0016, R8, data-model Fingerprints).
  - **Red first**: `phonics.api.feature` + repository contract: uploading word audio, sound audio and a grapheme image
    stores `audio_fingerprint` / `image_fingerprint` with the key in the same statement; removing the file clears
    both; replacing changes the fingerprint when size or checksum change and keeps it when identical; fixtures without
    files have null.
  - **Add**: `words.audio_fingerprint`, `grapheme_sounds.audio_fingerprint`, `graphemes.image_fingerprint` (generated
    `0016_phonics_fingerprints.sql` + down with three guards), media layer passes `{size, checksum}` through to the
    fingerprint formula (`phonics.media.ts`), repository patches, mock/Postgres.

- [X] T004 [US1] Registry table, writer port, key rules (migration 0017, FR-003, FR-004, FR-005 part, R3).
  - **Red first**: `library.keys.feature` (pure): slug rule, empty slug hash, 60-code-point cut, `-2`/`-3`, "A" and "a"
    give `a` and `a-2`. `library.repository.feature` (mock and Postgres): `register` assigns unique keys per language and
    is idempotent on id (the first key stays), a racing register for the same text takes the next suffix and neither
    fails, `touch` updates text and fingerprints and bumps `updatedAt` and fails on a missing or retired row, `retire`
    keeps the key reserved, `deleteByLanguage`; **rollback on failure**: inside a unit that later throws, registrations
    are undone on both implementations (Postgres: real transaction; mock: `MockUnit`).
  - **Add**: `src/shared/data/asset-registry.ts` (`AssetRegistryWriter<Tx>`, `MockUnit`, `atomic`), `src/features/library/`
    skeleton (`index.ts`, `library.schema.ts` `libraryAssetsTable`, `library.keys.ts`, registry writers for Postgres and
    mock), generated `0017_library_registry.sql` (table only, no data) + down (`-- guard: table library_assets`),
    schema export, `Repositories.library`. No routes yet.

## Phase 2: Transactional registration and atomic guards (US1)

- [X] T005 [US1] Phonics writes register in the same transaction; seed registers through it (FR-004, FR-005, R3).
  - **Red first**: `phonics.repository.feature` (mock and Postgres), with a registry wrapper that performs the real write
    then throws (`failAfter: register | touch | retire`): create, update, delete of grapheme, phoneme and word, and
    sound insert/update/delete and audio/image link (touching the grapheme), word segment changes (touching the word),
    leave the asset tables **and** the registry unchanged; a `taken` text leaves no registry row; after every
    successful write the registry row's text and fingerprints equal the recomputed ones (a "no live asset without a live
    registry row" invariant scenario, db and mock); delete retires. `scripts.db.steps`: `db:seed` registers every seeded
    asset and a second `db:seed` changes nothing.
  - **Add**: registry writer calls inside each phonics repository write (asset write first, registry second), content
    fingerprints via `fingerprint.ts`, factory option `registry` on `createPostgresPhonicsRepository` /
    `createMockPhonicsRepository`, `seedPhonics(db, registry)`, wiring in `repositories.ts` and `seed.ts`, mock fixtures
    registered at creation.

- [X] T006 [US1] Atomic reference guard for deletes (FR-014, R6a, R6b).
  - **Red first**: `phonics.repository.feature`: `deleteWord`/`deleteGrapheme` return outcome `{ referenced: n }` when the
    tx-scoped counter reports references, leaving the asset and registry row intact; `apps.repository.feature`: storing a
    content version with references locks the targets and fails with the `REFERENCE_NOT_FOUND` issue when a target is
    gone; `phonics.api.feature`: 409 `REFERENCED` unchanged for grapheme, sound, word; phoneme delete is 409 while a
    sound uses it (G8); a Postgres `test:db` scenario with two connections: a content save holding its `FOR SHARE` lock
    makes a concurrent delete wait and then be refused, and a delete holding `FOR UPDATE` makes the save fail with
    not-found, never both succeed; the same pair serialised under the keyed lock on mocks.
  - **Add**: apps tx-scoped `countIn(tx, targets)` (export, repository), phonics `lockReferenceTargets(tx, refs)`
    (export), factory options wired in `repositories.ts`, repository delete flow lock -> count -> in-use -> delete ->
    retire, service drops its check-then-act `guard` for deletes (usages unchanged).

## Phase 3: Browse the library (US1, P1)

- [X] T007 [US1] Library summary and asset list (FR-007, FR-008, FR-011, FR-022, FR-023, R4, R5, R7, R10).
  - **Red first**: `library.read.api.feature`: counts per type with `missingAudio`; `type`, `audio`, `q`, `tag`, `sort`,
    `limit`/`offset`, `total`; grapheme/phoneme audio rules; keys present; **a word created through `/api/words` is in
    the very next summary and list** (G4); `pronunciation` for a word with and without IPA/segments and for a phoneme
    (G1); 400s (missing `language`/`type`, bad enums, `limit` 0 or 201, negative `offset`); contributors read; unknown
    language gives zeros; a read never writes (registry `updatedAt` and row count unchanged); an asset lacking a registry
    row makes the list fail loudly (500). `library.service.feature` with fakes.
  - **Add**: `phonics.library-source.ts` (`phonicsLibrarySource`: type, id, text, gloss, tags, audio state, sounds
    with/total audio, pronunciation, reference targets, timestamps), `library.source.ts`, `library.read.service.ts`,
    validation, routes (`GET /summary`, `GET /assets`), mount `/api/library` in `app.ts`, openapi tag `library`.
    `usedByApps` is `[]`, `latestSnapshotId` null, `usedBy` not yet accepted (T013, T015).

- [X] T008 [US1] Asset detail (FR-009 without usedBy).
  - **Red first**: detail of a grapheme (notes, image flag, sounds with audio paths), phoneme (sounds using it), word
    (ordered segments), syllable and sentence (no segments); 404 unknown/retired, 400 malformed; same id as
    `/api/words/{id}`.
  - **Add**: `GET /api/library/assets/{id}`, discriminated `detail`, `SoundView`/`SegmentView`, openapi. `usedBy` is
    `[]` until T013.

## Phase 4: Syllables and sentences (US2, P1)

- [X] T009 [US2] Syllables: table, repository, CRUD without audio (migration 0018, FR-001, FR-005, FR-012 part, FR-013, FR-015, FR-021).
  - **Red first**: `library.repository.feature` (mock and Postgres): insert writes the registry row in the same
    transaction (a registry failure after the insert rolls both back; `taken` leaves no row), `no-language`, update
    touches the registry row, delete retires it; `library.syllables.api.feature`: create 201 + `Location` + key, list by
    text, get, patch, delete 204, 409 duplicate, same text allowed in another language, 400 unknown language / blank
    text / malformed id / unknown field, 403 contributor, the library list shows it at once; language delete refused
    while syllables exist (atomic count) and, once allowed, removes the language's registry rows.
  - **Add**: `syllablesTable`, generated `0018_syllables.sql` + down, repository (language lock `FOR SHARE`, registry
    writer), `createSyllablesRouter` at `/api/syllables`, `countLibraryRows` in the language lock transaction and the
    languages `deleteDependents` factory option, `src/shared/http/media-types.ts` (helpers moved out of phonics, behaviour
    unchanged), `seedLibrary(db, registry)`, openapi.

- [X] T010 [US2] Syllable audio, usages, atomic referenced-delete (FR-012, FR-014).
  - **Red first**: `PUT .../audio` (200 `hasAudio`, stores `audio_fingerprint` with the key), replace in place, `GET`
    bytes + type + `Cache-Control: private, no-cache`, `DELETE` 204 idempotent, 404/415/400/413, deleting the syllable
    removes the object; library `audio=linked` lists it at once; `GET /:id/usages` is `[]`; delete is 409 `REFERENCED`
    through the tx-scoped counter with asset and registry row intact.
  - **Add**: `library.media.ts` (syllable part), routes, `LIBRARY_OBJECT_PREFIXES` (`syllables`) used by `db:reset`.

- [X] T011 [US2] Sentences: table, repository, CRUD without audio (migration 0019).
  - **Red first**: as T009 plus `gloss` round-trip (`null`, `""` clears, over 500 is 400), text up to 500, key slug cut
    at 60 code points, a sentence and a syllable with the same text coexist.
  - **Add**: `sentencesTable`, `0019_sentences.sql` + down, repository, `/api/sentences`, language count, `seedLibrary`,
    openapi.

- [X] T012 [US2] Sentence audio, usages, atomic referenced-delete.
  - **Red first**: as T010 for sentences. **Add**: sentence part of `library.media.ts`, routes, prefix `sentences`, openapi.

## Phase 5: Used by (US3, P2)

- [X] T013 [US3] "Used by": apps ports, list filter, detail, usages endpoint (FR-009, FR-010, R6, G9).
  - **Red first**: `apps.repository.feature`: `targetApps()` returns distinct `(refType, targetId, appId, appName)` of
    live references only; `appExists(id)`. `library.read.api.feature` with a seeded FTM content referencing a word and a
    grapheme: items carry `usedByApps`; `usedBy=<appId>|any|none` return exact sets; `usedBy=<uuid of no app>` is 400 and a
    malformed value is 400; detail `usedBy` groups app -> contents -> paths with `active`; a phoneme is used through its
    sounds; syllables and sentences give `[]`; `GET /api/library/assets/{id}/usages` equals `GET /api/words/{id}/usages`.
  - **Add**: `references.targetApps`, `appExists` (apps index, repository port, mock, Postgres), wiring in `app.ts`,
    library read service and routes, openapi.

## Phase 6: Snapshots (US4, P2)

- [X] T014 [US4] Snapshot tables and transactional repository (migration 0020, FR-016, R8).
  - **Red first**: `library.repository.feature` (mock and Postgres): `createSnapshot(language, now, createdBy)` runs one
    transaction: reads the language's live registry rows, computes the digest, returns the latest with `unchanged: true`
    when equal, else inserts the snapshot and items with `n` = max + 1; two concurrent creates on Postgres (two
    connections) give distinct `n` or one `unchanged`, never a duplicate; an asset write committed during the create is
    either wholly in or wholly out; a failure while inserting items leaves no snapshot (rollback scenario);
    `latest`, `list` newest first, `get`; no update/delete method.
  - **Add**: `librarySnapshotsTable`, `librarySnapshotItemsTable`, generated `0020_library_snapshots.sql` + down
    (guards for both), repository (advisory xact lock + language `FOR SHARE`; mock under the keyed lock), schema export.

- [X] T015 [US4] Snapshot service and endpoints (FR-016 to FR-018, G5).
  - **Red first**: `library.snapshots.api.feature`: create 201 `<lang>-<today>.1`, `unchanged: false`, one item per asset
    of every type, content fingerprint present, audio fingerprint null without audio and the stored fingerprint with it
    (no object read: the fake store counts `get` calls = 0); repeat 200 `unchanged: true` with the same id; editing
    text, replacing audio with different bytes, deleting an asset gives `.2`; replacing with an identical file stays
    unchanged; a snapshot read after edits is unchanged; `latest`, by id (404 unknown/malformed), list paged newest
    first; 400 blank/unknown language; 403 contributor; summary `latestSnapshotId`. `library.service.feature`: fixed
    clock (UTC rollover), id with a hyphenated language code (`pt-BR-2026-11-06.1`), digest determinism.
  - **Add**: `library.snapshots.service.ts`, routes (`POST /snapshots`, `GET /snapshots/latest`, `GET /snapshots/{id}`,
    `GET /snapshots`), `unchanged` on the POST answer, `latestSnapshotId` in the summary, snapshots counted by
    `countLibraryRows`, openapi.

## Phase 7: Polish

- [X] T016 [Polish] End-to-end scenario, docs sweep, gates.
  - **Red first**: `library.api.feature` end to end (quickstart steps 2 to 8 on mocks); `db:seed` twice is idempotent
    for the registry, syllables, sentences; `db:reset` clears the library object prefixes; the openapi contract test
    covers every library, syllable, sentence and snapshot operation; a db scenario: after the whole seed, every asset
    table row has exactly one live registry row and the reverse.
  - **Add**: `docs/openapi.yaml` review (`operationId`, `security`, `x-roles`, 400/404, 413/415 on uploads),
    `env.README.md` reset and re-seed note, check off the requirements checklist, final coverage and `test:db` run in
    the commit body.

## Phase 8: Fix from content review

- [X] T017 [Fix] Unicode NFC normalisation of user text on the server.
  - **Why**: a content review found that "é" typed as U+00E9 and as e + U+0301 counted as two distinct texts or tags.
  - **Red first**: `library.unicode.api.feature`: decomposed input is stored and returned NFC (word, grapheme, phoneme
    label and IPA, syllable, sentence text, gloss, tags); composed vs decomposed duplicates are rejected (409 text
    taken, 400 duplicate tags), also through PATCH; a decomposed `q` and `tag` match composed text and tags.
  - **Add**: `.normalize('NFC')` before trimming and length checks in the phonics and library Zod schemas (text, label,
    ipa, gloss, tags) and for the `q` and `tag` list filters (the matched text is normalised too).

- [X] T018 [Fix] Grapheme registry race.
  - **Why**: a data review found two concurrent audio updates on sibling sounds could leave the grapheme's registry
    audio fingerprint stale, because the facts were recomputed from rows read without the grapheme lock.
  - **Red first**: phonics registry scenario (mock and Postgres): two concurrent audio updates on two sounds of one
    grapheme, 25 rounds; the registry fingerprints equal those recomputed from the committed sounds.
  - **Add**: `syncGrapheme` locks the grapheme `FOR UPDATE` before reading its sounds; `insertSound`, `updateSound` and
    `updateGrapheme` take the grapheme lock before the sound lock. Lock order everywhere: grapheme, sounds, registry.
    The mock is serialised by the keyed language lock.

- [X] T019 [Fix] Seed registration is transactional.
  - **Why**: a data review found the seed inserted rows and registered them in separate steps, from the seed literal.
  - **Red first**: `registry.db.feature`: a hand-edited seed row registers with its stored text; a failing registry
    leaves no seeded row behind; a re-run changes and duplicates nothing.
  - **Add**: `seedPhonics` and `seedLibrary` insert and register in one transaction, from the rows read back.

- [X] T020 [Fix] Snapshot hardening.
  - **Why**: a data review found snapshots were append-only only by convention and the day could go backwards.
  - **Red first**: UPDATE or DELETE on a snapshot or item row fails on Postgres; a midnight-crossing create sorts as
    latest.
  - **Add**: migration 0020 edited in place (unreleased): `BEFORE UPDATE OR DELETE` triggers raising an exception, the
    unused `library_snapshots_language_created_idx` dropped, down file and drizzle meta updated; the service reads
    `now()` inside the transaction after the advisory lock and guards `day >= max(day)` of the language.

- [X] T021 [Fix] Audio content check.
  - **Why**: an upload's declared type was trusted without looking at its bytes.
  - **Red first**: each type accepted with a real header, a mismatch answers 415, on the library and phonics audio uploads.
  - **Add**: shared magic-byte check in `src/shared/http/media-types.ts` (mp3, wav, ogg, webm), used by the library media
    layer and the phonics word and sound audio uploads; fixtures use real headers.

- [X] T022 [Fix] Snapshot `createdBy` privacy.
  - **Why**: a security review found snapshot responses exposed editors' emails to contributors.
  - **Red first**: contributors read `createdBy: null`, editors the email, on list and detail.
  - **Add**: `createdBy: string | null` in service, types, contract and OpenAPI.

- [X] T023 [Fix] Cleanups.
  - **Why**: review nits: NFC notes, host-locale sort order, silent content skips, duplicated Postgres text-asset
    repositories, repeated grouping in the phonics source, conditional `/usages` route.
  - **Add**: NFC on grapheme notes; one shared `Intl.Collator('und')` comparator; a warn log (no text) when
    `adoptContent` skips on `referencesGone`; `createPostgresTextAssets` factory; Maps built once per build in the
    phonics library source; `/usages` registered unconditionally.

- [X] T024 [Fix] Docs.
  - **Why**: contract, OpenAPI and `env.README.md` drifted from the behaviour above.
  - **Add**: language delete 409 includes snapshots, `GET /snapshots/{id}` keeps only the generic malformed-escape 400 (the contract test requires a 400 on every path-parameter operation; ids are not validated, so an unknown or malformed id is 404), Word `updatedAt` covers gloss and
    tags, `createdBy` nullable, phoneme registry rows carry no audio fingerprint, an "Upgrading an existing database" section.

- [X] T025 [Fix] `db register-library`, a one-off catch-up for deployed databases.
  - **Why**: the product owner decided the test server's existing data (English with 26 graphemes and 26 phonemes, 8 hand-made words, 2 apps and 3 contents) is fixed after the release by registering the existing rows, not by a reset; `db:reset` and `db:seed` refuse non-local databases, and without registry rows library reads and `touch`/`retire` fail with "has no live registry row".
  - **Red first**: `register-library.db.feature` (dry run writes nothing; a real run registers every asset once with the key rules and the app's own fingerprints, a legacy file gets the legacy fingerprint, apps and contents untouched; second run 0; an existing row is never updated; deployment mismatch exit 5; schema not at head exit 7; a registry failure leaves the language untouched) and `register-library.service.feature` (argument parsing).
  - **Add**: `src/shared/db/register-library.ts` and the `register-library` command (`--dry-run`, `--language`, `--deployment`; exit codes 0, 1, 2, 5, 6, new 7 = schema not at head), through `createPostgresRegistryWriter` and the phonics/library facts, one transaction per language, invariant re-check; `env.README.md`, `docs/deploy.md`, quickstart and research updated. The db CLI always works on `DATABASE_URL`, so there is no mock mode to make a no-op.

- [X] T026 [Fix] `db register-library` review fixes.
  - **Why**: review of T025: the invariant check ran outside one snapshot, `registered` counted ids not entries, a failed post-check named no ids, failure output used the raw error message (SQL and params), and the tests and runbook were thin.
  - **Red first**: the db feature compares all phonics, language and app tables, the whole pre-existing registry row, a multi-language partial failure with a rerun, a retired-row failure naming the ids, no SQL in the failure, and a word with an audio key but no fingerprint.
  - **Add**: invariant in one `REPEATABLE READ READ ONLY` transaction and an `invariant OK` line; counts from the registered entries; the failure names up to 10 ids and a count; failures go through `describeDatabaseError`; docs (`--deployment test`, back up first, expected result on the test database, rerun after an invariant exit 1). Known limit: `inArray` is not chunked.

## Dependencies

T001 -> T003 (checksums) and T015; T002 independent; T003 -> T004 -> T005 -> T006 -> T007 -> T008; T009 -> T010; T009 ->
T011 -> T012; T008 -> T013; T009, T011, T013 -> T014 -> T015 (T014 needs the registry rows of syllables and sentences);
T016 last. Migration numbers are fixed by the order T002, T003, T004, T009, T011, T014; keep that order.
