# Tasks: Public phonics audio

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/app-management-contract.md](contracts/app-management-contract.md) §5,
[contracts/public-audio-api.md](contracts/public-audio-api.md), [quickstart.md](quickstart.md)

One commit per task (constitution VIII). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80 %),
`npm run test:db` and `npm run build` pass before each commit. Scenarios are written first and seen to fail (Red)
inside each task. No schema or migration changes.

## Phase 1: App schemas (US3)

- [X] T001 [US3] Register the `x-cms-source` annotation keyword in the apps Ajv.
  - **Red first**: `apps.json-schema.service.feature`: a strict-mode schema carrying `"x-cms-source": "grapheme"`,
    `["grapheme","word"]` and `"audio"` next to a `$ref` compiles; documents with any strings in the annotated
    fields validate, and a document breaking another rule is still invalid. `apps.api.feature`: an admin registers
    an app whose uploaded schema uses `x-cms-source` → 201.
  - **Add**: `ajv.addKeyword({ keyword: 'x-cms-source' })` in `compileSchema` (`apps.json-schema.ts`), exported
    `CMS_SOURCE_KEYWORD`; `docs/openapi.yaml` notes the accepted annotation on the app schema.

## Phase 2: Public audio (US1)

- [X] T002 [US1] Serve sound and word audio publicly with any-origin CORS, `no-cache` and an ETag.
  - **Red first**: `phonics.api.feature`: after an editor uploads audio, an anonymous GET from a foreign origin of
    `/api/public/graphemes/{g}/sounds/{s}/audio` and `/api/public/words/{w}/audio` → 200, the uploaded bytes, the
    stored `Content-Type`, `Access-Control-Allow-Origin: *`, no credentials header, `Cache-Control: no-cache`, an
    `ETag`; `If-None-Match` with that tag → 304 with the same headers and no body; a replaced file → 200 with a new
    tag; preflight → 204 `GET, OPTIONS`; the CMS origin with a session still gets `*`; unknown ids, a sound of another
    grapheme, no audio and a vanished stored object → 404 envelope with `*` and `no-cache`; malformed ids → 400 with
    `*`; a mixed-case path gets the same treatment; the general rate limit gives 429; the same responses on the local
    directory store and on the GCS driver (fake bucket).
  - **Add**: `createPublicGraphemeAudioRouter` / `createPublicWordAudioRouter` (`phonics.routes.ts`),
    `PUBLIC_GRAPHEME_AUDIO_PATH` / `PUBLIC_WORD_AUDIO_PATH` and the routers in `phonicsModule` (`index.ts`); two
    `public`, `anyOrigin` mounts in `src/app.ts`; `docs/openapi.yaml` operations (`security: []`, `x-roles: []`,
    400/404/429, headers, MVP risk); test support: object-store driver option in `createTestContext`, GCS fake moved
    to `test/support/fake-gcs-bucket.ts`, anonymous file and `If-None-Match` steps.

## Phase 3: Audio links in responses (US2)

- [X] T003 [US2] Add `publicAudioUrl` to `Sound` (also in word segments) and `Word`.
  - **Red first**: `phonics.api.feature`: `null` on seeded sounds and new words; after an upload the absolute URL
    (request origin by default, `PUBLIC_API_BASE` when set) in the `PUT …/audio` answer, `GET /api/graphemes`,
    `GET /api/graphemes/{id}`, sound writes, word reads and word segments; back to `null` after the audio is removed;
    following the URL serves the audio. Existing exact-shape scenarios gain `"publicAudioUrl": null`.
    `phonics.service.feature`: the URL is built from the base the caller passes.
  - **Add**: `publicBaseOf` moved to `src/shared/http/public-base.ts` (apps routes use it);
    `Sound.publicAudioUrl` / `Word.publicAudioUrl` (`phonics.types.ts`); the service's read and write operations take
    `base`; phonics routes pass `publicBaseOf(req, publicApiBase)`; `phonicsModule({ publicApiBase })` wired in
    `src/app.ts`; `docs/openapi.yaml` schemas; `env.README.md` / `.env.example` mention `publicAudioUrl`.

## Phase 4: FTM content schema 2.1.0 (US3)

- [X] T004 [US3] Re-sync the seeded FTM schema to content schema 2.1.0 (ftm-cms 702627c9).
  - **Red first**: `apps.json-schema.service.feature`: the fixture file has the sha256
    `f149c3089dd42b20730dec080b530a7a4266ce92b3e4230cd0a19379fa9946ce`, no `$id`, compiles with version `2.1.0`,
    carries `x-cms-source` on `StoneText` (`"grapheme"`), `PromptText` (`["grapheme","word"]`) and `PromptAudio`
    (`"audio"`), and the seeded English starter content validates against it. `apps.repository.feature` and
    `apps.api.feature`: the seeded app and content are at `2.1.0`.
  - **Add**: `src/features/apps/fixtures/ftm-content-schema.json` = the LF bytes of
    `git -C ftm-cms show 702627c9:content-schema.json`; seeded `schemaVersion` `2.1.0` (`apps.fixtures.ts`).

## Phase 5: QA round 1

- [X] T005 [US1] `Cache-Control: no-cache` on every response of the public audio paths, preflights and 429s included.
  - **Red first**: `phonics.public-audio.api.feature`: the CORS preflight (204), the rate-limited 429 and a malformed-id
    400 on the public audio paths carry `Cache-Control: no-cache`.
  - **Add**: a generic mount option `cacheControl` applied by `src/app.ts` before CORS and the rate limiter (paths
    matched case-insensitively, like `anyOrigin`); the public audio mounts use it, replacing the router-level
    middleware in `phonics.routes.ts`.

- [ ] T006 [US1, US2] Cover HEAD, `If-None-Match: *`, write methods, traversal paths, sound creation and proxied
  origins.
  - **Add** scenarios (`phonics.public-audio.api.feature`): HEAD answers 200 with the type and ETag and no body;
    `If-None-Match: *` → 304; PUT, POST, PATCH and DELETE on both public paths → 404 and the stored audio is unchanged;
    `..` segments and an encoded slash (`%2F`) in the public paths → 404; the `POST /api/graphemes/{id}/sounds` answer
    carries `"publicAudioUrl": null`; with `TRUST_PROXY` = 1, `X-Forwarded-Proto` / `X-Forwarded-Host` set the base
    of `publicAudioUrl` (and of a content's `publicUrl`), and without trust they are ignored. Test support: a
    `trustProxy` option in `createTestContext`.

- [ ] T007 [US1] Serve public audio without copying the stored bytes.
  - **Add**: `Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)` in `phonics.routes.ts` (public and
    signed-in file responses); the existing byte-equality scenarios cover it. The hash is still computed per request
    (storing it at upload time is deferred).

## Dependencies

T001 is independent. T003 links to the routes T002 adds, so T002 comes first. T004 needs T001 (the keyword). T005–T007 follow QA of T001–T004.
