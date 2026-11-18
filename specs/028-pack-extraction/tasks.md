# Tasks: Extract packs and store icons in the public content bucket at upload

**Jira**: [CLT-204](https://curiouslearning.atlassian.net/browse/CLT-204)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/object-store.md](contracts/object-store.md), [contracts/extract-pack.md](contracts/extract-pack.md),
[quickstart.md](quickstart.md)

10 task commits, one pull request. Built on the defaults of spec.md "Needs Miguel" (A: `indexRel: ""` allowed; B:
0-byte files skipped; C: no extracted-size limit). **Do not start implementation before Miguel confirms them.**

- All tasks: `cl-cms-express-api`, `express-api-dev`, worktree `.ai-workspace/cl-cms-express-api-clt204`, branch
  `feature/CLT-204-pack-extraction`. One commit per task, subject `<type>(pack-extraction): <TaskID> <summary> (CLT-204)`,
  body `Spec: specs/028-pack-extraction/tasks.md#<TaskID>` and `Refs: CLT-204`, plus the `[X]` for the task.
- Scenarios first, seen to fail (Red). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80%) pass before
  each commit, run one at a time in the gate container; `npm run test:db` too for T005 and later. No scenario needs
  network, Docker (apart from `test:db`) or Google Cloud: GCS goes through the existing fake bucket.
- ZIP fixtures are built in the step files with `fflate` `zipSync` (fixed `mtime`; per-file `os: 3` and
  `attrs: 0o120777 << 16` for a symlink), written to a temp folder, removed after each scenario.

## Phase 1: Setup and shared infrastructure

- [ ] T001 [P] ZIP reader adapter over `yauzl` (research R6; FR-013). `build(deps)` commit type.
  - **Install**: `yauzl@3.4.0` (dependencies) and `@types/yauzl@3.4.0` (devDependencies), exact versions; `npm ci`
    still needs no build tools (`install.service.feature` stays green).
  - **Red first** `src/shared/zip/__tests__/zip-reader.service.feature` (+ `.steps.ts`):
    - a ZIP with `index.html`, `js/app.js`, a folder entry `img/` and `img/a.png` → `entries()` lists the four names
      with their uncompressed sizes, in directory order; `openEntry` streams each file's exact bytes;
    - two entries opened at once both stream correctly (random access);
    - a symlink entry (Unix mode `0o120777`) has `isSymlink: true`; a normal file `false`;
    - a name with `\` is kept as is (`strictFileNames`), a UTF-8 name `Ñandú/ä.png` decodes;
    - an entry named `../evil.js`, `/abs.js` or `C:/x.js` → `ZipEntryError` naming the entry;
    - an encrypted entry is reported (`isEncrypted: true`); a truncated file → an error saying the ZIP cannot be read;
    - `close()` releases the file (the temp file can be removed afterwards).
  - **Change**: `package.json`, `package-lock.json`, `src/shared/zip/zip-reader.ts` (new: `openZip`, `ZipEntry`,
    `ZipEntryError`, `ZipReadError`).

- [ ] T002 Object store write options, streaming put and per-store key rule (research R7; FR-004, FR-007, FR-009,
  FR-013; contracts/object-store.md). `feat(storage)`.
  - **Red first** `src/shared/storage/__tests__/object-store.service.feature` (memory and local, as an outline over
    both drivers where the behaviour is shared):
    - `putStream` stores the streamed bytes; `PutResult.size` and `checksum` (`sha256:`) match;
    - `ifAbsent` put on a new key succeeds; on an existing key throws `ObjectExistsError` and the old bytes and type
      are unchanged (for `putFile`, `putBytes`, `putStream`);
    - without options, a put overwrites as today (uploads store unchanged);
    - memory keeps `cacheControl` and `get` returns it; local accepts and ignores it;
    - a stream that errors halfway: memory stores nothing; local leaves no file and no `.type` sidecar;
    - local: an `ifAbsent` create of `static/packs/p/files/img/a.png` when `.../Img/A.png` (or folder `IMG/`) exists
      throws `ObjectExistsError` naming the existing key; the same keys on memory both succeed;
    - local: an `ifAbsent` create of `x.png.type` when `x.png` exists (sidecar clash) is refused, and the other order
      too, without changing either object;
    - a store built with `assertKey` accepts what that rule accepts (`static/packs/AbC/files/Ñandú 1.png`) and refuses
      what it refuses; a store built without it keeps `assertObjectKey` (refuses upper case).
  - **Red first** `src/shared/storage/__tests__/gcs-object-store.service.feature` (fake bucket): `ifAbsent` sends
    `preconditionOpts: { ifGenerationMatch: 0 }`, and a fake 412 becomes `ObjectExistsError`; `cacheControl` is sent as
    `metadata.cacheControl` and returned by `get`; `putStream` uploads the stream and returns `md5:` from the response;
    options absent → the write stream options are exactly today's.
  - **Red first** `src/shared/storage/__tests__/content-store.service.feature`: `createConfiguredObjectStore(config,
    { assertKey })` passes the rule to the local and the gcs driver.
  - **Change**: `src/shared/storage/object-store.ts` (`PutOptions`, `putStream`, `ObjectExistsError`, `ObjectKeyRule`,
    `ObjectStoreOptions`, `StoredObject.cacheControl?`, memory and local drivers), `gcs-object-store.ts` (`GcsFile`
    option and metadata types, precondition, 412 mapping, `putStream`), `object-store-config.ts` (`assertKey`). Any
    test fake implementing `ObjectStore` gains `putStream`.

- [ ] T003 Content key rule for the content store (research R7c; FR-002, FR-007). Depends on T002. `feat(v2-format)`.
  - **Red first** `src/features/v2-format/__tests__/v2-format.paths.feature`: `assertContentKey` accepts
    `static/packs/7c9e6679-7425-40de-944b-e07fc1f90ae7/files/index.html`, `static/packs/AbC/files/Sprites/Ñandú 1.png`,
    `static/icons/AbC.png`, `static/ping.txt`, and every result of `packFilePath`/`packManifestPath`/`iconPath` in the
    existing examples; refuses `packs/x`, `static/`, `static//x`, `static/../x`, `static/a\b`, `static/a?b`,
    `static/a#b`, `static/./x`, a control character.
  - **Red first** `src/shared/storage/__tests__/content-store.service.feature`: mock repositories' `contentObjects`
    accepts `static/packs/AbC/files/Big File.PNG` and refuses `zips/x.zip`; the uploads store `objects` still refuses
    upper case.
  - **Change**: `src/features/v2-format/v2-format.paths.ts` + `index.ts` (export `assertContentKey`),
    `src/shared/data/repositories.ts` (both factories: `createMemoryObjectStore({}, { assertKey: assertContentKey })`),
    `src/server.ts` (`createConfiguredObjectStore(contentConfigOf(env).storeConfig, { assertKey: assertContentKey })`).

- [ ] T004 [P] Pack manifest: `indexRel` may be `""` (Needs Miguel A, default; FR-008). `feat(v2-format)`.
  **Replace this task if Miguel picks an alternative.**
  - **Red first** `src/features/v2-format/__tests__/v2-format.schema.feature`: a pack manifest with `indexRel: ""`
    is valid; `indexRel` `"../x"`, `"/index.html"` and `"."` stay invalid.
  - **Change**: `schema/pack-manifest.schema.json` (`indexRel`: `anyOf` [`filePath`, `const ""`], description "empty
    when the pack has no entry file"), the `PackManifest.indexRel` doc comment in `v2-format.types.ts`, and a note in
    `specs/026-v2-format/contracts/v2-format.md` (pack file paths bullet). The drift test must stay green (type still
    `string`).

- [ ] T005 [P] Pack and icon columns on content items (research R15; data-model.md; FR-001). `feat(content-items)`.
  - **Red first** `src/features/content-items/__tests__/content-items.repository.feature` (mock and Postgres through
    the contract): an inserted item with `packBytes: 3000000000`, `packFileCount: 1200`, `iconBytes: 2048`,
    `iconSha256: <64 hex>` reads back unchanged; one with all four `null` too.
  - **Change**: `content-items.schema.ts` ("`packBytes: bigint('pack_bytes', { mode: 'number' })`",
    "`packFileCount: integer('pack_file_count')`", "`iconBytes: integer('icon_bytes')`", "`iconSha256:
    text('icon_sha256')`", all nullable, no default); `npm run db:generate -- --name content_item_pack_stats` →
    `drizzle/0023_content_item_pack_stats.sql` + meta; `drizzle/down/0023_content_item_pack_stats.sql` (drop the four
    columns, `-- guard: column content_items.pack_bytes` etc.); `docs/migrations.md` table row; fixtures
    (`content-items.fixtures.ts`), `test/support/api-steps.ts` and the upload service's insert set the four fields to
    `null` (the upload fills them in T010). The `ContentItem` response does not change.
  - **Gates**: also `npm run test:db` (round-trip up → down → up).

## Phase 2: User Story 1 (P1) — extracted pack in the content store

- [ ] T006 [P] [US1] Port the POC rewrites (research R8; FR-008; SC-002). `feat(content-items)`.
  - **Golden files**: `src/features/content-items/__tests__/fixtures/pack-rewrites/input/` (`index.html` with
    root-relative `src`/`href`/`action`, `//cdn`, `https://`, `#frag`, `data:` values, single and double quotes;
    `feedTheMonster.js` with `.p="/"` and `__webpack_require__`; `static/js/main.abc.js` with `.publicPath = '/'`;
    `ftm/nested.js` with `.p="/"`; `plain.js` without webpack markers) and `expected/` produced once with the POC's
    own code (generator in `fixtures/pack-rewrites/README.md`, quickstart.md section 2).
  - **Red first** `src/features/content-items/__tests__/content-items.pack-rewrites.service.feature`:
    - each input, rewritten by the port, equals its `expected/` file byte for byte;
    - `findIndexHtml` picks `index.html` over `a/index.html`, `Index.HTML` when it is the only one, the shorter of two
      at the same depth, and `null` without any;
    - candidates: `app.js` and `static/js/x.js` yes; `ftm/x.js`, `x.js.map`, `x.css` no;
    - `PACK_PATCH_VERSION` is `"2"`.
  - **Change**: `src/features/content-items/content-items.pack-rewrites.ts` (new).

- [ ] T007 [P] [US1] [US3] Entry rules and content types (data-model.md "Entry classification"; FR-005, FR-006,
  FR-009). `feat(content-items)`.
  - **Red first** `src/features/content-items/__tests__/content-items.pack-entries.service.feature` (pure functions,
    entries as plain objects):
    - outline of names → `keep` / `skip` / `refuse` with the reason: `img/` skip; `__MACOSX/._a.png` skip;
      `a/.DS_Store`, `Thumbs.db` skip; a 0-byte `empty.txt` skip (Needs Miguel B); `../a`, `/a`, `C:/a`, `C:a` refuse
      (leaves the pack folder); a symlink refuse; `a\b.png`, `a//b`, `./a`, `a/../b`, `...`, `a?b`, `a#b`, `a<TAB>b`
      refuse (not a valid pack path); `Sprites/Ñandú 1.PNG` keep; an encrypted entry refuse;
    - a second entry with the same name → refuse "duplicate";
    - content types: the table in contracts/extract-pack.md, case-insensitive extension, unknown → `application/
      octet-stream`; the Cache-Control constant is `public, max-age=31536000, immutable`.
  - **Change**: `src/features/content-items/content-items.pack-entries.ts` (new; uses `PACK_FILE_PATH_PATTERN` from
    `@/features/v2-format`).

- [ ] T008 [US1] [US3] `extractPack` (contracts/extract-pack.md; FR-001..FR-006, FR-008..FR-010, FR-013..FR-015).
  Depends on T001, T002, T003, T004, T006, T007. `feat(content-items)`.
  - **Red first** `src/features/content-items/__tests__/content-items.packs.service.feature` (memory content store
    with `assertContentKey` unless stated; fixture ZIPs on a temp folder):
    - **two-tier engine ZIP** (`index.html` with root paths, `feedTheMonster.js` with `.p="/"`, `assets/x.png`,
      `lang/` folder entry): every kept file is at `packFilePath(id, path)`; `index.html` and the bundle are the
      rewritten bytes, `x.png` the original; manifest at `packManifestPath(id)` passes `createV2Validator()
      .packManifest`, `indexRel` `index.html`, `patchVersion` `"2"`, `files` sorted, sizes/md5/sha256 equal the stored
      bytes, `totalBytes` = sum; result `keys` = files + manifest;
    - **book core ZIP** (`book/index.html`, `static/js/main.js` with `.publicPath='/'`): `indexRel` `book/index.html`;
    - **lang ZIP** without `index.html`: `indexRel` `""` and the manifest validates (Needs Miguel A);
    - metadata: each object's Content-Type per extension and the immutable Cache-Control, manifest `application/json`;
    - the manifest is the last write (a recording store sees it after every file write);
    - at most 16 writes in flight (a store whose writes wait on a gate counts the peak with 40 files); `concurrency: 2`
      → peak 2; non-rewritten files go through `putStream`, never `putBytes`;
    - clutter (`__MACOSX/`, `.DS_Store`, `Thumbs.db`, folders, a 0-byte file) not stored, not listed;
    - upper case, spaces and non-ASCII names stored and listed as is;
    - zip-slip (`../evil.js`), symlink, `a\b.png`, a duplicate name: rejected with a 400 naming the entry and **no
      write at all**; a ZIP with only clutter: 400 "holds no file";
    - **local driver** (temp folder): `Img/A.png` + `img/a.png` → 409 naming the path; the folder holds no object of
      this pack afterwards;
    - an object already at one file's key → 409; that object unchanged; every key this call wrote deleted;
    - **write failure mid-way** (store fails the 5th of 10 writes): 503 naming the file; afterwards the store holds
      only what it held before (a pre-seeded `static/ping.txt` and another pack's files untouched); no write lands after
      the error (in-flight writes awaited);
    - a store returning a wrong checksum → 503, cleaned up;
    - the result reports `durationMs` from the injected clock.
  - **Change**: `src/features/content-items/content-items.packs.ts` (new).

## Phase 3: User Story 4 (P2) — manifests hooks off the upload path

- [ ] T009 [US4] Upload no longer calls the content-change and auto-add hooks (research R14; FR-012).
  `refactor(content-items)`.
  - **Red first** `content-items.uploads.api.feature`: rewrite "An upload schedules a rebuild" → "An upload schedules no
    rebuild" (`rebuild.requestId` unchanged); the four auto-add scenarios → one outline "An upload adds the tile to no
    manifest" (each former target's `entries` unchanged, `autoAddedTo` null); promotion still schedules a rebuild
    (existing scenario stays green).
  - **Change**: `content-items.uploads.ts` (drop `onContentChange`, `autoAdd`, `REASONS`; `autoAddedTo: null`),
    `index.ts` (drop `autoAdd` option and the `onContentChange` pass-through to uploads), `src/app.ts` (remove the
    auto-add closure), `docs/openapi.yaml` (operation description and `autoAddedTo` description: always null, kept for
    compatibility). The manifests feature code stays (T21).

## Phase 4: User Stories 1–4 — the upload writes the pack and the icon

- [ ] T010 [US1] [US2] [US3] [US4] Upload extracts the pack, stores the icon and records the stats (research R10;
  FR-001, FR-010, FR-011, FR-014, FR-016). Depends on T005, T008, T009. `feat(content-items)`.
  - **Red first** `content-items.uploads.api.feature` (API harness: memory stores; steps to read `contentObjects` and
    `objects` by key and to count their writes, added to `test/support/api-steps.ts`):
    - lang upload with `@zip` and `@png`: `static/packs/<item id>/manifest.json` exists and validates; each listed file
      is stored; `static/icons/<item id>.png` holds the `@png` bytes with `image/png` and the immutable Cache-Control;
      the private store still has the ZIP and the icon under their old keys;
    - the row (through a test step on the repository) has `packBytes` = manifest `totalBytes`, `packFileCount` = files
      count, `iconBytes` = PNG length, `iconSha256` = its SHA-256; an engine upload has both icon fields `null`;
    - an upload whose ZIP has a zip-slip entry → 400 naming it, no new item (list count unchanged), both stores
      unchanged;
    - a content store failing mid-pack (harness override) → 503; no item; both stores hold exactly what they held
      before, including `static/ping.txt` seeded in the content store;
    - a private ZIP write failing after extraction → error; the pack and the content icon are deleted;
    - replay with the same `Idempotency-Key` → 200 `deduped: true` and zero writes to either store;
    - the response shape is unchanged (`item` without the new fields).
  - **Red first** `src/features/content-items/__tests__/content-items.service.feature` or a new
    `content-items.uploads.service.feature` (fakes): the order of writes (pack files, manifest, content icon, private
    ZIP, private icon, row); a fence failure after extraction deletes every written key; one `pack extracted` info log
    with `itemId`, `durationMs`, `files`, `bytes`.
  - **Change**: `content-items.uploads.ts` (deps `contentObjects`, `logger`; the new order; icon read + SHA-256 +
    `putBytes(iconPath(id), ..., { ifAbsent: true, cacheControl })`; clean-up over both stores; the four row fields),
    `index.ts` (`contentObjects` dep), `src/app.ts` (`contentObjects: repos.contentObjects`), `docs/openapi.yaml`
    (`409`, `503` responses on `uploadContentItem`; contract test green).

## Dependencies

```text
T001 ─┐
T002 ─┼─ T003 ─┐
T004 ─┤        ├─ T008 ─┐
T006 ─┤        │        ├─ T010
T007 ─┘────────┘        │
T005 ───────────────────┤
T009 ───────────────────┘
```

- T001, T002, T004, T005, T006, T007, T009 have no dependency on each other ([P]); T003 needs T002.
- Order used for the commits: T001, T002, T003, T004, T005, T006, T007, T008, T009, T010.

## Commit independence (constitution VIII)

- T001 adds a dependency and an unused-by-product adapter: revert removes both.
- T002 only extends the store API (defaults keep today's behaviour); T003 only tightens/relaxes the content store's key
  rule (no content writer exists before T008).
- T004 relaxes one schema field; T005 is an expand-only column add with its down.
- T006–T008 add modules nobody calls until T010.
- T009 removes two calls; reverting it restores them.
- T010 is the only task that changes what an upload writes; reverting it returns to "private store only".

## Implementation strategy

- MVP = T001–T008 + T010 (US1–US3). T009 can land before or after T010 but is required for AC12.
- After merge and deploy: quickstart.md section 5 (OA-1 timing, OA-2 byte-for-byte with one FTM and one CRWP pack).
