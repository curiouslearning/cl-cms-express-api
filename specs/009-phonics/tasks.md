# Tasks: Phonics (graphemes, phonemes, sounds, words) with media

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/graphemes-words-contract.md](contracts/graphemes-words-contract.md), [quickstart.md](quickstart.md)

One commit per task (constitution VIII). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80 %) and
`npm run test:db` pass before each commit. Scenarios are written first and seen to fail (Red) inside each task.
Order: schema/repository, then service + routes per resource, then media, infrastructure (GCS), seeder, docs.

## Phase 1: Persistence

- [X] T001 [US1, US2, US5] Phonics schema, migration, repository for graphemes, phonemes and sounds, base seed.
  - **Red first**: `src/features/phonics/__tests__/phonics.repository.feature` + `phonics.repository.contract.ts`,
    bound to the mock (`phonics.repository.steps.ts`) and Postgres (`phonics.repository.db.steps.ts`): base seed
    (26 graphemes a–z sorted, each with one sound of its letter's phoneme); case-sensitive uniqueness (insert
    refused as taken, "A" next to "a" allowed); update (patch, empty patch, rename to a taken text → `'taken'`,
    unknown → `'not-found'`); phonemes likewise; sounds: insert (taken pair, missing grapheme or phoneme), ordering
    by sortOrder then creation then id, update (taken, missing phoneme), delete; phoneme delete refused while a sound
    uses it; grapheme delete removes its sounds and returns them; `countByLanguage`. `scripts.db.feature` table
    counts include the new tables.
  - **Add**: `phonics.schema.ts` (all 5 tables, data-model.md), `npm run db:generate -- --name phonics`,
    `phonics.repository.ts`, `.mock.ts`, `.postgres.ts` (`seedPhonics`), `phonics.fixtures.ts`, `index.ts`
    (exports only; no router yet), registration in `repositories.ts`, `schema.ts`, `seed.ts`.
  - **Done.** Red: the contract failed on step bindings (greedy patterns) and on a wrong count expectation before
    the steps were fixed; the Postgres binding failed to load until the repository existed. Green: 12/12 on the
    mock and on Postgres; `scripts.db` counts the new tables. Migration `drizzle/0010_phonics.sql` (all five tables).
    Shared helper `isUniqueViolation` in `src/shared/db/rows.ts`. Note: `scripts.db.feature` intermittently times
    out in its `afterEach` (DROP DATABASE over Jest's 5 s default); it did so on the 008 baseline too (reported).
- [X] T002 [US3] Words repository: words and segments.
  - **Red first**: contract scenarios: insert with segments (order kept, repeats allowed, empty allowed), taken
    text, missing sound → `'missing'`; list sorted by text; update text and/or replace segments; delete removes
    segments; sound and grapheme deletes refused (`'in-use'`) while a segment uses the sound; `countByLanguage`
    counts words.
  - **Add**: word methods in the port, mock and Postgres (transactions, `FOR SHARE` / `FOR UPDATE` locks per
    research R3).
  - **Done.** Red: the 8 new scenarios failed (no steps, no word methods). Green: 20/20 on the mock and on Postgres,
    including a racing word insert and sound delete (exactly one is refused).

## Phase 2: Service and routes

- [X] T003 [US1] Phonemes API, `ValidationError`, the "language exists" port.
  - **Red first**: `phonics.api.feature` phoneme scenarios: list (language required → 400; sorted; unknown language
    → []), create (201 + Location, trimming, empty ipa → null, duplicate 409, case-sensitive, unknown language 400
    `VALIDATION_ERROR` with details, strict body 400), patch (label, ipa null, taken 409, unknown 404, returns
    `Phoneme`), delete (204, used by a sound 409, unknown 404), 401 anonymous, 403 contributor on writes, malformed
    id 400. `phonics.service.feature`: create uses the clock and id generator. `error-handling.feature`: an
    `AppError` with details carries them.
  - **Add**: `ValidationError` + handler, `phonics.validation.ts`, `phonics.types.ts`, `phonics.service.ts`,
    `phonics.routes.ts`, `phonicsModule`, mount `/api/phonemes` in `app.ts` with `languageExists`, openapi.yaml
    (`/api/phonemes`, `/api/phonemes/{id}`, schemas `Phoneme`).
  - **Done.** Red: 21/22 phoneme API scenarios failed (no route). Green: 22 API + 3 service scenarios; contract test covers the two new paths. Shared: `ValidationError` (400 `VALIDATION_ERROR` with `details`), the error handler sends any `AppError`'s details; API steps remember response fields and fill `{{name}}` in URLs and bodies.
- [X] T004 [US2] Graphemes and sounds API.
  - **Red first**: api scenarios: list (26 a–z with sounds), get (404, malformed 400), create (201 + Location, notes
    default, duplicate 409, unknown language 400), patch (text, notes, taken 409), delete (204, sounds gone);
    sounds: add (201, sortOrder last, same phoneme 409, other-language phoneme 400, unknown phoneme 400), patch
    (phonemeId, sortOrder, reorder visible in the grapheme), delete (204), sound of another grapheme 404; roles
    (401/403).
  - **Add**: grapheme and sound service + routes, mount `/api/graphemes`, openapi.yaml (`Grapheme`, `Sound`,
    `PhonemeRef` schemas and 4 paths).
  - **Done.** Red: 31 of the new grapheme and sound scenarios failed (no route). Green: 54 API scenarios on mocks and Postgres; contract test covers the four new paths.
- [X] T005 [US3] Words API.
  - **Red first**: api scenarios: create "cat" with c·a·t sounds (segments with `graphemeText` and phoneme), empty
    segments, repeated sound, sound of another language 400, unknown sound 400, duplicate 409, unknown language 400;
    list sorted; get 404; patch text, replace segments, taken 409; delete 204; deleting a used sound or its grapheme
    → 409; roles.
  - **Add**: word service + routes, mount `/api/words`, openapi.yaml (`Word`, `WordSegment`).
  - **Done.** Red: 18 new word scenarios failed (no route). Green: 72 API scenarios on mocks and Postgres; contract test covers the two new paths.
- [X] T006 [US2] Language delete guard.
  - **Red first**: `languages.api.feature`: a language with only phonics content → 409 "has graphemes, phonemes or
    words"; after deleting them → 204. `languages.service.feature`: the port is consulted.
  - **Add**: `countPhonics` port in `languagesModule`, wired to `phonics.countForLanguage` in `app.ts`.

  - **Done.** Red: the API scenario got 204 instead of 409 and the service scenario had no steps. Green: languages API 13/13 and service 4/4; `countPhonics` is wired to `phonics.countForLanguage` in `app.ts`.
## Phase 3: Media

- [X] T007 [US4] Grapheme image, sound audio and word audio: upload, serve, delete, cleanup.
  - **Red first**: api scenarios for the three file routes: `PUT` PNG/JPEG/WEBP and MP3/WAV/OGG/WEBM (200, response
    shapes `Grapheme`/`Sound`/`Word`, `hasImage`/`hasAudio`), `GET` bytes + content type + `Cache-Control: private,
    no-cache` with `?v=` ignored, replace png→jpg deletes the old object, WAV aliases → `audio/wav`, `video/webm` →
    `audio/webm` for audio only, 415 wrong type, 415 JSON body, 413 over the limit, 400 missing `file`, 404 unknown
    entity, `GET` without file 404, `DELETE` 204 twice, contributor 403; deleting a grapheme, sound or word deletes
    its objects. Service scenarios for media normalisation and keys.
  - **Add**: `phonics.media.ts`, service + routes, `uploadLimits.media` in `AppDeps`, api-steps support for `PUT`
    multipart with a given part type and size, remembered response fields in URLs, binary body checks; openapi.yaml
    (6 file paths: binary GET, multipart PUT, DELETE).

  - **Done.** Red: 36 of the new file scenarios failed (no routes). Green: 109 API scenarios on mocks and Postgres (every type, alias, 413 at a 100-byte limit and at the 5 MB default, 415 for wrong and non-multipart bodies, 400 for missing/other/empty parts, 404s, roles, cleanup on deletes); 9+4+1 service scenarios for type normalisation and keys; contract test covers the three file paths. `phonics.media.ts` owns uploads, downloads and the deletes that remove files; `AppDeps.uploadLimits.media` sets the limit (default 5 MB).
## Phase 4: Infrastructure and seeding

- [X] T008 [US6] GCS object store driver and `OBJECT_STORE_DRIVER`.
  - **Red first**: `src/shared/storage/__tests__/gcs-object-store.service.feature` against a fake bucket (put file,
    put bytes, get with content type, missing → undefined, exists, idempotent delete, invalid key refused, other
    errors propagate); `object-store-config` scenarios (local default, gcs needs a bucket); `env.feature`
    (`OBJECT_STORE_DRIVER=gcs` without `GCS_CMS_BUCKET` refused); `env-docs.feature` (`GCS_CMS_BUCKET` read, no longer
    planned); `deploy-env.service.feature` (the two variables pass the deploy check); install guard green with the
    new packages.
  - **Add**: `@google-cloud/storage` 8.3.0, `gcs-object-store.ts`, `object-store-config.ts`, env schema +
    `loadObjectStoreConfig`, `server.ts` uses it, `.env.example`, `env.README.md`, `check-deploy-env.sh`.
  - **Done.** Red: env-docs failed (OBJECT_STORE_DRIVER/GCS_CMS_BUCKET undocumented) and the configuration scenario failed (Zod took over a shared refine-parameters object) until fixed. Green: 10 driver/configuration scenarios against a fake bucket (no real GCS), 2 env scenarios, env-docs, deploy-env (2 new lines pass), install guard with the new packages. Pinned 8.3.0, not 8.2.0: 8.2.0 pulls gaxios 6 with a moderate `uuid` advisory; with 8.3.0 `npm audit --omit=dev` reports 0. The library is imported lazily, only for `OBJECT_STORE_DRIVER=gcs`.
- [X] T009 [US5] Db command context `{ db, objects, env }`.
  - **Red first**: `scripts.db.feature`: every command still reports and refuses as before; a command entry receives
    the object store built from `OBJECT_STORE_DRIVER` / `OBJECT_STORE_DIR` / `GCS_CMS_BUCKET` and the environment.
  - **Add**: `COMMANDS` entries become `{ local, run(ctx) }` with `ctx = { db, objects, env }`; `objects` from
    `createConfiguredObjectStore(loadObjectStoreConfig(env))` (no seed blobs), opened only for commands that need it.
  - **Done.** Red: 3 of 4 context scenarios failed against the old command map. Green: 4/4 (in both suites); `scripts.db` unchanged and green. Entries are `{ local, objects, run(ctx) }`; `objects` is opened from `loadObjectStoreConfig` only for entries that declare it (no seed blobs), a returned string is appended to the report, and `runDbCommand` takes an optional command map for tests.
- [X] T010 [US5] `db:reset` clears the local phonics files.
  - **Red first**: `scripts.db.feature`: after reset, files under `graphemes/` and `words/` in the local object store
    directory are gone and other files (content-item blobs) are kept; with `OBJECT_STORE_DRIVER=gcs` reset touches
    no object store and says so.
  - **Add**: reset removes the `graphemes/` and `words/` prefixes of the local store directory (local driver only;
    never GCS: reset is local-only).
  - **Done.** Red: both new scenarios failed (files kept, no report line). Green: `scripts.db` 10/10. Reset reads the object store settings before dropping anything, removes `graphemes/` and `words/` under `OBJECT_STORE_DIR` (content files stay), and with `OBJECT_STORE_DRIVER=gcs` touches no bucket and says so. The prefixes are the phonics feature's `PHONICS_OBJECT_PREFIXES`.
- [X] T011 [US5] FTM seeder `npm run db:seed:ftm`.
  - **Red first**: `phonics.seed-ftm.feature` against the mock repository, an in-memory store and a small fixture
    copy (`__tests__/fixtures/ftm/`): tiles (targets + foils, a–z reused), audio attached when present, missing audio
    reported, words with segments and audio, whitespace in audio paths trimmed, second run changes nothing (rows and
    objects), existing audio and words kept, missing folder/JSON and missing English refused. `scripts.db.feature`:
    `seed:ftm` on a scratch database with the fixture folder seeds and is idempotent; refuses a non-local URL; usage
    lists the command.
  - **Add**: `phonics.seed-ftm.ts`, `seed:ftm` entry in the command map, `db:seed:ftm` script, `FTM_SOURCE_DIR` docs
    (env.README.md, commented line in `.env.example`, env-docs scenario).

  - **Done.** Red: the seeder module did not exist; the new `scripts.db` scenarios failed on the unknown command. Green: 9 seeder scenarios on the mock repository and an in-memory store with the fixture copy (`__tests__/fixtures/ftm/`; never the POC folder), and `scripts.db` 13/13 on Postgres (seed:ftm loads, a second run leaves rows and files identical, a missing folder and a non-local URL are refused, usage lists the command). Source files are read with `putBytes` (never moved). Ids of new rows are name-based UUIDs. `FTM_SOURCE_DIR` is documented in env.README.md and as a value-less commented line in `.env.example`.
## Phase 5: Documentation

- [X] T012 [US1–US6] README: the phonics API, files, `db:seed:ftm`, GCS driver; run the local acceptance
  (`db:migrate`, `db:seed`, `db:seed:ftm` twice, smoke test) and record the results here.

  - **Done.** Local acceptance on `postgres://cms:cms@localhost:5432/cms` (Laragon PG16): `db:migrate`, `db:seed` and `db:seed:ftm` succeeded. FTM report: tiles 88 (created 62 graphemes, 62 phonemes, 62 sounds; attached 87 sound audio files), words 80 (created 80; attached 80 word audio files), missing audio (1): `audios/q.mp3`. A second `db:seed:ftm` created and attached 0; the 167 stored files kept their sizes and modification times. Smoke test (`DATA_SOURCE=postgres`, mock sign-in as `user`): `GET /api/graphemes?language=en` → 88 graphemes, 87 of 88 sounds with audio; `GET .../graphemes/{a}/sounds/{a}/audio` → 200 `audio/mpeg`, `Cache-Control: private, no-cache`, bytes identical to `audios/a.mp3` (anonymous: 401); `GET /api/words?language=en` → 80 words, all with audio; "cat" = c·a·t with sound ids …0003, …0001, …0020 (the base-seed sounds of c, a, t). 80 words is the confirmed count (spec Clarifications).

## Phase 6: Follow-ups (orchestrator decisions after the first QA pass)

- [X] T013 [US4] Accept `audio/mp3` as an alias stored as `audio/mpeg` (contract updated), and state the confirmed
  80 FTM words wherever a spec or doc still said 56.
  - **Red first**: the service normalisation outline and the API audio-alias outline gain an `audio/mp3` row.
  - **Add**: the alias in `phonics.media.ts`, the openapi description, spec/research/checklist wording, the contract
    copy.
  - **Done.** Red: the two new `audio/mp3` rows failed (415 / refused). Green: service 18/18, API 110/110 (an `audio/mp3` upload is stored as `audio.mp3` and served as `audio/mpeg`). The specs now state the confirmed 80 FTM words.
- [X] T014 [infra] Fix the intermittent `scripts.db.feature` failures (an 008 defect): its after-scenario hook
  (close the pool, drop the scratch database `WITH (FORCE)`) ran under Jest's 5 s default and timed out on a busy
  local server. The hook now has a 30 s timeout.
  - **Done.** Red: the full `test:db` run failed 5 scenarios with "Exceeded timeout of 5000 ms for a hook" (and it
    had failed intermittently since the 008 tip). Green: 5 consecutive full `test:db` runs, 562/562 each.

- [X] T015 [US1, US2, US3] Make a language delete and a phonics create atomic with each other (QA finding, FR-009).
  The service checks (`languageExists`, `countPhonics`) ran as separate statements, so a concurrent delete and create
  could both commit and orphan the new row.
  - **Red first**: `src/shared/data/__tests__/language-references.feature` (bound to the mocks and to Postgres):
    creates for a deleted language report `no-language`; the repository refuses to delete a referenced language
    (`in-use`); 20 rounds of a delete racing a grapheme or phoneme create never keep both. 3 of 4 failed on both.
  - **Done.** Postgres: `insertGrapheme`, `insertPhoneme` and `insertWord` lock the language row FOR SHARE in their
    transaction (`lockLanguageForShare`, from languages); `deleteByCode` locks it FOR UPDATE and counts the phonics
    rows in the same transaction (`countPhonicsRows`, from phonics); both ports are wired in
    `src/shared/data/repositories.ts` (and the FTM command). Mocks: the same checks, serialised per language by a
    shared keyed lock (`src/shared/data/keyed-lock.ts`). The services keep their early checks and map the new
    outcomes (400 `VALIDATION_ERROR` on `languageCode`; 409). Green: 4/4 on the mocks and on Postgres.

- [X] T016 [US4] The local object store removes the folders a delete leaves empty (QA finding: deleting phonics
  files left `graphemes/<id>/sounds/<sid>/` and `words/<id>/` behind). Shared store code (spec 003/008).
  - **Red first**: `src/shared/storage/__tests__/object-store.service.feature`: after deleting a sound's and a word's
    audio, `graphemes/g1/sounds` and `words` are gone while `graphemes/g1` (still holding an image) and the store root
    remain. It failed before the change.
  - **Done.** `createLocalObjectStore().delete` prunes empty parent folders up to (not including) the store root.
    Green: object store 13/13.

- [X] T017 [US1–US4] Scenarios for the QA coverage gaps (behaviour already correct; these pin it down).
  - **Done.** API: a row pointing to a stored object that is gone → `GET` 404; a malformed percent-escape on
    grapheme, sound-audio and word paths → 400 `BAD_REQUEST` (5 examples); renaming a grapheme, phoneme or word to its
    current value → 200; a grapheme's `updatedAt` changes on image upload and not on adding, reordering, uploading
    audio for, removing the audio of, or deleting a sound; `X-Content-Type-Options: nosniff` on a file `GET`.
    Service (fake clock): `updatedAt` equals the time of the image upload, then of its removal, and is unchanged by
    every sound change. New API steps: "the stored object … disappears", "the response field … should be / differ
    from the remembered …". They passed when first run (no behaviour change). Green: API 118/118, service 19/19.

## Dependencies

T001 → … → T012 in order (T006 needs only T003; T008 needs nothing from phonics; T009 needs T008's configured
object store; T010 and T011 need T009).
