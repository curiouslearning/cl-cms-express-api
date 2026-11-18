# Tasks: Extract packs and store icons in the public content bucket at upload

**Jira**: [CLT-204](https://curiouslearning.atlassian.net/browse/CLT-204)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/object-store.md](contracts/object-store.md), [contracts/extract-pack.md](contracts/extract-pack.md),
[quickstart.md](quickstart.md)

12 task commits, one pull request. Built on Miguel's confirmed decisions (spec.md, 2026-11-18): A empty `indexRel`
allowed; B 0-byte files skipped; C limits 2000 files / 300 MiB (env settings); D case clashes refused on every store.

- All tasks: `cl-cms-express-api`, `express-api-dev`, worktree `.ai-workspace/cl-cms-express-api-clt204`, branch
  `feature/CLT-204-pack-extraction`. One commit per task, subject `<type>(pack-extraction): <TaskID> <summary> (CLT-204)`,
  body `Spec: specs/028-pack-extraction/tasks.md#<TaskID>` and `Refs: CLT-204`, plus the `[X]` for the task.
- Scenarios first, seen to fail (Red). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80%) pass before
  each commit, run one at a time in the gate container; `npm run test:db` too for T005 and later. No scenario needs
  network or Google Cloud: GCS goes through the existing fake bucket.
- ZIP fixtures are built in the step files with `fflate` `zipSync` (fixed `mtime`; per-file `os: 3` and
  `attrs: 0o120777 << 16` for a symlink), written to a temp folder, removed after each scenario. Names yauzl refuses
  (`\`, absolute, `..`) are written by patching the central directory name bytes of a fixture if `zipSync` normalises
  them.
- Messages asserted in scenarios are the editor messages of research R15 (short, say what to fix, no keys or ids).

## Phase 1: Setup and shared infrastructure

- [X] T001 [P] ZIP reader adapter over `yauzl` (research R6, R6a; FR-005, FR-013). `build(deps)` commit type.
  - **Install**: `yauzl@3.4.0` (dependencies) and `@types/yauzl@3.4.0` (devDependencies), exact versions; `npm ci`
    still needs no build tools (`install.service.feature` stays green).
  - **Red first** `src/shared/zip/__tests__/zip-reader.service.feature` (+ `.steps.ts`):
    - a ZIP with `index.html`, `js/app.js`, a folder entry `img/` and `img/a.png` → `entries()` lists the four names
      with their uncompressed sizes and CRC32s, in directory order; `openEntry` streams each file's exact bytes;
    - two entries opened at once both stream correctly (random access);
    - a symlink entry (Unix mode `0o120777`) has `isSymlink: true`; a normal file `false`;
    - a UTF-8 name `Ñandú/ä.png` decodes;
    - outline: an entry named `a\b.png`, `../evil.js`, `/abs.js` or `C:x` → `entries()` rejects with
      `ZipEntryError` whose `name` is that entry and whose `reason` is `backslash` / `parent` / `absolute` /
      `absolute` (yauzl refuses the whole archive; the adapter parses its message);
    - an entry whose stored CRC32 does not match its data → the entry stream fails with `ZipReadError` naming the entry;
    - an encrypted entry is reported (`isEncrypted: true`); a truncated file → `ZipReadError` ("cannot be read");
    - `close()` releases the file descriptor (the temp file can be removed afterwards on every platform).
  - **Change**: `package.json`, `package-lock.json`, `src/shared/zip/zip-reader.ts` (new: `openZip`, `ZipEntry`,
    `ZipEntryError`, `ZipReadError`; options `lazyEntries: true, autoClose: false, strictFileNames: true,
    decodeStrings: true, validateEntrySizes: true`; CRC32 pass-through with `node:zlib` `crc32`).

- [X] T002 Object store write options, streaming put and per-store key rule (research R7; FR-004, FR-007, FR-009,
  FR-013; contracts/object-store.md). `feat(storage)`.
  - **Red first** `src/shared/storage/__tests__/object-store.service.feature` (memory and local, as an outline over
    both drivers where the behaviour is shared):
    - `putStream` stores the streamed bytes; `PutResult.size` and `checksum` (`sha256:`) match;
    - `ifAbsent` put (`putBytes`, `putStream`) on a new key succeeds; on an existing key throws `ObjectExistsError` and
      the old bytes and type are unchanged;
    - without options, `putBytes` overwrites as today; `putFile` is unchanged (no options);
    - memory keeps `cacheControl` and `get` returns it; local accepts and ignores it;
    - a stream that errors halfway: memory stores nothing; local leaves no file and no `.type` sidecar;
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
    `ObjectStoreOptions`, `StoredObject.cacheControl?`, memory and local drivers; **no** case-variant `readdir` check),
    `gcs-object-store.ts` (`GcsFile` option and metadata types, precondition, 412 mapping, `putStream`),
    `object-store-config.ts` (`assertKey`). Any test fake implementing `ObjectStore` gains `putStream`.

- [X] T003 Content key rule for the content store (research R7c; FR-002, FR-006, FR-007). Depends on T002.
  `feat(v2-format)`.
  - **Red first** `src/features/v2-format/__tests__/v2-format.paths.feature`: `assertContentKey` accepts
    `static/packs/7c9e6679-7425-40de-944b-e07fc1f90ae7/files/index.html`, `static/packs/AbC/files/Sprites/Ñandú 1.png`,
    `static/icons/AbC.png`, `static/ping.txt`, and every result of `packFilePath`/`packManifestPath`/`iconPath` in the
    existing examples; refuses `packs/x`, `static/`, `static//x`, `static/../x`, `static/a\b`, `static/a?b`,
    `static/a#b`, `static/./x`, a control character, and a key of 1025 bytes in UTF-8 (a 1024-byte one passes).
  - **Red first** `src/shared/storage/__tests__/content-store.service.feature`: mock repositories' `contentObjects`
    accepts `static/packs/AbC/files/Big File.PNG` and refuses `zips/x.zip`; the uploads store `objects` still refuses
    upper case.
  - **Change**: `src/features/v2-format/v2-format.paths.ts` + `index.ts` (export `assertContentKey`),
    `src/shared/data/repositories.ts` (both factories: `createMemoryObjectStore({}, { assertKey: assertContentKey })`),
    `src/server.ts` (`createConfiguredObjectStore(contentConfigOf(env).storeConfig, { assertKey: assertContentKey })`).

- [X] T004 [P] Pack manifest: `indexRel` may be `""` (decision A; FR-008; research R20).
  `feat(v2-format)`. Changes CLT-202's shipped schema: must be
  merged before CLT-210 copies spec 026 into the app (`src/shared/contracts/v2/`).
  - **Red first** `src/features/v2-format/__tests__/v2-format.schema.feature`: a pack manifest with `indexRel: ""` is
    valid; `"/index.html"`, `"../x"` and `"."` stay invalid; `"index.html"` stays valid.
  - **Change**: `schema/pack-manifest.schema.json`: `"indexRel": { "type": "string", "anyOf": [ { "$ref":
    "#/$defs/filePath" }, { "maxLength": 0 } ], "description": "... empty when the pack has no entry file" }` (this form
    keeps the drift test green: `typeOf` reads `type` before `anyOf`, `v2-format.drift.steps.ts` :122-127); the
    `PackManifest.indexRel` doc comment in `v2-format.types.ts`; a note in `specs/026-v2-format/contracts/v2-format.md`
    (pack file paths bullet).

- [X] T005 [P] Pack and icon columns on content items (research R19; data-model.md; FR-001). `feat(content-items)`.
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

## Phase 2: User Stories 1 and 3 (P1) — the extraction itself

- [X] T006 [P] [US1] Port the POC rewrites (research R8; FR-008; SC-002). `feat(content-items)`.
  - **Golden files**: `src/features/content-items/__tests__/fixtures/pack-rewrites/input/` (`index.html` with
    root-relative `src`/`href`/`action`, `//cdn`, `https://`, `#frag`, `data:` values, single and double quotes;
    `feedTheMonster.js` with `.p="/"` and `__webpack_require__`; `static/js/main.abc.js` with `.publicPath = '/'`;
    `ftm/nested.js` with `.p="/"`; `plain.js` without webpack markers) and `expected/` produced once with the POC's own
    code (generator kept as text in `fixtures/pack-rewrites/README.md`, quickstart.md section 2).
  - **Red first** `src/features/content-items/__tests__/content-items.pack-rewrites.service.feature`:
    - each input, rewritten by the port, equals its `expected/` file byte for byte;
    - `findIndexHtml` picks `index.html` over `a/index.html`, `Index.HTML` when it is the only one, the shorter of two
      at the same depth, and `null` without any;
    - candidates: `app.js` and `static/js/x.js` yes; `ftm/x.js`, `x.js.map`, `x.css` no;
    - `PACK_PATCH_VERSION` is `"2"`.
  - **Change**: `src/features/content-items/content-items.pack-rewrites.ts` (new).

- [X] T007 [P] [US1] [US3] Entry rules, case clash, limits and content types (data-model.md "Entry classification";
  research R11, R15; FR-005, FR-006, FR-007, FR-009, FR-019). `feat(content-items)`.
  - **Red first** `src/features/content-items/__tests__/content-items.pack-entries.service.feature` (pure functions,
    entries as plain objects like the adapter's `ZipEntry`):
    - outline of names → `keep` / `skip` / `refuse` with the editor message: `img/` skip; `__MACOSX/._a.png` skip;
      `a/.DS_Store`, `Thumbs.db` skip; a 0-byte `empty.txt` skip (decision B); a symlink refuse, **also when its
      size is 0** (symlinks are checked before the 0-byte skip); an encrypted entry refuse; `a//b`, `./a`, `...`,
      `a?b`, `a#b`, `a<TAB>b` refuse (`ZIP entry "a?b": file names can't contain \ ? # or control characters.` or the
      dot/empty-segment wording); `Sprites/Ñandú 1.PNG` keep; `jquery..min.js` keep;
    - a segment of 256 bytes refuse, 255 keep; a path whose content key would be 1025 bytes refuse;
    - a second entry with the same name → refuse "duplicate";
    - case clash: `Img/A.png` + `img/a.png` → refuse with `Two files differ only by upper/lower case: "Img/A.png" and
      "img/a.png". Rename one and upload again.`; `é` composed (NFC) + `e` + combining accent (NFD) in the same place →
      refuse; `a.png` + `b.png` keep;
    - limits (passed in, e.g. `maxFiles: 3`, `maxBytes: 100`): 4 kept files → refuse with a message naming the pack's
      count, the limit and the setting (`The ZIP has 4 files; the limit is 3 (setting PACK_MAX_FILES).`); declared
      total 101 → refuse naming the size, the limit and `PACK_MAX_BYTES`; skipped entries do not count; exactly at the
      limit passes;
    - the default limits are 2000 files and 314572800 bytes (300 MiB);
    - no kept entry → `The ZIP has no files to install.`;
    - content types: the table in contracts/extract-pack.md, case-insensitive extension, unknown →
      `application/octet-stream`; the Cache-Control constant is `public, max-age=31536000, immutable`.
  - **Change**: `src/features/content-items/content-items.pack-entries.ts` (new; uses `PACK_FILE_PATH_PATTERN` and
    `packFilePath` from `@/features/v2-format`; no `\` rule of its own: the adapter already refuses it).

- [X] T008 [US1] [US2] [US3] `extractPack` and `storePackIcon` (contracts/extract-pack.md; research R10, R12, R13;
  FR-001..FR-010, FR-013..FR-015, FR-017). Depends on T001, T002, T003, T004, T006, T007. `feat(content-items)`.
  - **Red first** `src/features/content-items/__tests__/content-items.packs.service.feature` (memory content store
    with `assertContentKey` unless stated; fixture ZIPs on a temp folder; default limits unless stated):
    - **two-tier engine ZIP** (`index.html` with root paths, `feedTheMonster.js` with `.p="/"`, `assets/x.png`,
      `lang/` folder entry): every kept file is at `packFilePath(id, path)`; `index.html` and the bundle are the
      rewritten bytes, `x.png` the original; manifest at `packManifestPath(id)` passes `createV2Validator()
      .packManifest`, `indexRel` `index.html`, `patchVersion` `"2"`, `files` sorted, sizes/md5/sha256 equal the stored
      bytes, `totalBytes` = sum; result `keys` = files + manifest;
    - **book core ZIP** (`book/index.html`, `static/js/main.js` with `.publicPath='/'`): `indexRel` `book/index.html`;
    - **lang ZIP** without `index.html`: `indexRel` `""` and the manifest validates (decision A);
    - metadata: each object's Content-Type per extension and the immutable Cache-Control, manifest `application/json`;
    - the manifest is the last write (a recording store sees it after every file write);
    - at most 16 writes in flight (a store whose writes wait on a gate counts the peak with 40 files); `concurrency: 2`
      → peak 2; at most 2 rewrite candidates buffered at once (5 big root JS bundles, a gated store: peak 2 in
      `putBytes`); non-rewritten files go through `putStream`, never `putBytes`;
    - clutter, folders and a 0-byte file not stored, not listed; `skippedEmpty` lists the 0-byte name and a debug log
      line names it;
    - upper case, spaces and non-ASCII names stored and listed as is;
    - refused ZIPs (zip-slip `../evil.js`, `a\b.png`, symlink, duplicate, case clash, over `maxFiles`, over `maxBytes`,
      only clutter): `PackEntryError` with the editor message and **no write at all**;
    - a ZIP whose entry fails its CRC32 → `PackEntryError` ("damaged"), cleaned up;
    - an object already at one file's key → `PackConflictError`; that object unchanged **and not deleted**; every other
      key this call wrote deleted;
    - **write failure mid-way** (store fails the 5th of 10 writes): `PackStoreError` naming the ZIP entry; afterwards the
      store holds only what it held before (a pre-seeded `static/ping.txt` and another pack's files untouched); no write
      lands after the error (in-flight writes awaited); the failed key itself was deleted (recorded before its write);
    - clean-up order: when the manifest write itself fails, the manifest key is deleted (and awaited) before any file
      key; peak deletes in flight ≤ 16 when cleaning 40 files (gated store);
    - a delete that fails during clean-up is logged (`warn`, the key) and the original error is still thrown;
    - a store returning a wrong checksum → `PackStoreError`, cleaned up;
    - `signal` aborted after the 3rd write starts: no new write starts, in-flight ones finish, everything is deleted,
      `PackAbortedError`;
    - the ZIP is closed in every case (a spy on the adapter's `close`, success and each failure kind);
    - the result reports `durationMs` from the injected clock;
    - **`storePackIcon`**: stores the PNG at `iconPath(id)` with `image/png` and the Cache-Control, returns size and
      SHA-256 (64 lowercase hex); an existing icon → `PackConflictError`; a failing store → `PackStoreError`.
    - **local driver** (temp folder): the two-tier engine ZIP produces the same files on disk; with `Img/A.png` +
      `img/a.png` → `PackEntryError` and the folder gets nothing.
  - **Change**: `src/features/content-items/content-items.packs.ts` (new: `extractPack`, `storePackIcon`, the four
    domain error classes, the pool helper).

## Phase 3: User Story 4 (P2) — manifests hooks off the upload path

- [X] T009 [US4] Upload no longer calls the content-change and auto-add hooks (research R18; FR-012).
  `refactor(content-items)`.
  - **Red first** `content-items.uploads.api.feature`: rewrite "An upload schedules a rebuild" → "An upload schedules no
    rebuild" (`rebuild.requestId` unchanged); the four auto-add scenarios → one outline "An upload adds the tile to no
    manifest" (each former target's `entries` unchanged, `autoAddedTo` null); promotion still schedules a rebuild
    (existing scenario stays green).
  - **Change**: `content-items.uploads.ts` (drop `onContentChange`, `autoAdd`, `REASONS`; `autoAddedTo: null`),
    `index.ts` (drop the `autoAdd` option and the `onContentChange` pass-through to uploads),
    `src/app.ts` (remove the auto-add closure), `__tests__/content-items.service.steps.ts` (:174,
    `onContentChange`), `__tests__/content-items.fence.service.steps.ts` (:94, `onContentChange`),
    `docs/openapi.yaml` (operation description and `autoAddedTo` description: always null, kept for compatibility).
    Every non-upload path keeps `onChange` (`content-items.service.ts`). The manifests feature code stays (T21).

## Phase 4: User Stories 1–4 — the upload writes the pack and the icon

- [X] T010 [US1] [US2] [US3] [US4] Upload extracts the pack, stores the icon and records the stats (research R10, R14,
  R15; FR-001, FR-010, FR-011, FR-014, FR-016, FR-018). Depends on T005, T008, T009. `feat(content-items)`.
  - **Red first** `content-items.uploads.api.feature` (API harness: memory stores; steps to read `contentObjects` and
    `objects` by key and to count their writes, added to `test/support/api-steps.ts`):
    - lang upload with `@zip` and `@png`: `static/packs/<item id>/manifest.json` exists and validates; each listed file
      is stored; `static/icons/<item id>.png` holds the `@png` bytes with `image/png` and the immutable Cache-Control;
      no ZIP is in the content store; the private store still has the ZIP and the icon under their old keys;
    - the row has `packBytes` = manifest `totalBytes`, `packFileCount` = files count, `iconBytes` = PNG length,
      `iconSha256` = its SHA-256; an engine upload has both icon fields `null`;
    - an upload whose ZIP has a zip-slip entry → 400 with the editor message, no new item, both stores unchanged;
    - a case-clash ZIP → 400 `Two files differ only by upper/lower case: ...`;
    - a content store failing mid-pack (harness override) → 503 without keys or ids in the message; no item; both
      stores hold exactly what they held before, including `static/ping.txt` seeded in the content store;
    - a private ZIP write failing after extraction → error; the pack (manifest first) and the content icon are deleted;
    - replay with the same `Idempotency-Key` → 200 `deduped: true` and zero writes to either store;
    - the response shape is unchanged (`item` without the new fields).
  - **Red first** `src/features/content-items/__tests__/content-items.uploads.service.feature` (new, fakes):
    - the order of writes: pack files, manifest, content icon, private ZIP, private icon, row;
    - a fence failure after extraction deletes every written key in both stores;
    - one `pack extracted` info log with `itemId`, `durationMs`, `files`, `bytes`;
    - domain errors map to 400 / 409 / 503 (`PackAbortedError` → 503 "The server is restarting. Upload again in a
      minute.");
    - with a 2-permit semaphore and a gated extraction, a third upload waits (not refused) and completes once one ends;
    - the client connection closing does not abort (no signal from the request is used);
    - **local uploads driver** (temp folders for both stores): after a successful upload the multipart temp file is
      gone (moved) and the private ZIP is byte-equal to the uploaded bytes; the pack is in the content folder.
  - **Change**: `content-items.uploads.ts` (deps `contentObjects`, `logger`, `extractionTurns`, `packLimits` (default
    2000 / 314572800), `shutdownSignal?`; the new order; `storePackIcon`; clean-up over both stores per research R10;
    error mapping; the four row fields), `index.ts` (`contentObjects`, `packLimits`, `shutdownSignal` deps; creates
    the 2-permit semaphore — not module-level state, constitution VII), `src/app.ts` (`contentObjects:
    repos.contentObjects`, `logger`), `__tests__/content-items.fence.service.steps.ts` (new deps),
    `docs/openapi.yaml` (`409`, `503` responses on `uploadContentItem`; contract test green).

## Phase 5: Configuration and shutdown wiring

- [X] T011 [US3] Pack limits as settings (decision C; FR-019; data-model.md "Configuration").
  Depends on T010. `feat(config)`.
  - **Red first** `src/config/__tests__/env.feature`: no setting → `PACK_MAX_FILES` 2000 and `PACK_MAX_BYTES`
    314572800; `PACK_MAX_FILES=10` loads; `0`, `-1`, `abc` fail naming the variable. `env-docs.feature`: both are
    read and documented. `content-items.uploads.api.feature`: an app built with `packLimits: { maxFiles: 1 }` refuses
    a 2-file ZIP with 400 naming the limit, the count and `PACK_MAX_FILES`. `.env.example` and `env.README.md` say the
    defaults are deliberately low (research R0) and to raise them on the VM when a real pack is refused.
  - **Change**: `src/config/env.ts` (two keys, the rate-limit pattern), `src/config/app-options.ts` (`packLimits`),
    `src/app.ts` (`AppDeps.packLimits` → module), `.env.example`, `env.README.md`.

- [X] T012 [US4] Stop extractions on shutdown (research R13; FR-017). Depends on T010. `feat(server)`.
  - **Red first** `content-items.uploads.api.feature` (or the app harness): an app built with a `shutdownSignal` that is
    aborted while a gated extraction runs answers 503 "The server is restarting...", creates no row, and both stores
    are back to what they held. `src/shared/runtime/__tests__` (existing shutdown scenarios) stay green.
  - **Change**: `src/app.ts` (`AppDeps.shutdownSignal?` → module), `src/server.ts` (one `AbortController`; the `drain`
    callback passed to `createShutdown` sets `draining` and calls `abort()`). `src/shared/runtime/shutdown.ts`
    unchanged.

## Phase 6: QA findings (2026-11-18)

QA's findings, each fixed in its own commit after T012 (constitution: QA findings become tasks).

- [X] T013 QA D1: no write starts after a failed write, including rewritten files waiting for a buffer slot and
  streamed entries opened meanwhile. `fix(content-items)`, commit 4624994 (guards covered by a further scenario in the
  QA docs commit).
- [X] T014 QA D2: a name that is both a file and a folder (`a` and `a/b.png`, lower case + NFC) is refused with 400
  before any write; spec.md Edge Cases records the decision. `fix(content-items)`, commit 3b2a9f1.
- [X] T015 QA D3: the local driver's `.type` sidecar clash (`x.png` + `x.png.type`) documented as a known
  development-store limitation in research.md. `docs(pack-extraction)`, commit 57e2cbe.
- [X] T016 QA D4: a Unicode-form clash (composed vs decomposed) gets its own message. `fix(content-items)`, commit
  103bf79.
- [X] T017 QA D5: entry names in editor messages are shortened to at most 80 characters (start … end).
  `fix(content-items)`, commit 9a7969d.
- [X] T018 QA D6: a failed private ZIP or icon write answers 503 with an editor message instead of 500.
  `fix(content-items)`, commit f81ccec.
- [X] T019 QA D7: an API scenario checks the wired limit of 2 extractions at once. `test(content-items)`, commit
  9870f32.

## Dependencies

```text
T001 ─┐
T002 ─┼─ T003 ─┐
T004 ─┤        ├─ T008 ─┐
T006 ─┤        │        ├─ T010 ─┬─ T011
T007 ─┘────────┘        │        └─ T012
T005 ───────────────────┤
T009 ───────────────────┘
```

- T001, T002, T004, T005, T006, T007, T009 have no dependency on each other ([P]); T003 needs T002; T011 and T012 need
  T010.
- Commit order: T001, T002, T003, T004, T005, T006, T007, T008, T009, T010, T011, T012.

## Commit independence (constitution VIII)

- T001 adds a dependency and an adapter nobody calls yet: revert removes both.
- T002 only extends the store API (defaults keep today's behaviour); T003 only sets the content store's key rule (no
  content writer exists before T008).
- T004 relaxes one schema field; T005 is an expand-only column add with its down.
- T006–T008 add modules nobody calls until T010.
- T009 removes two calls; reverting it restores them.
- T010 is the only task that changes what an upload writes; reverting it returns to "private store only" (revert T011
  and T012 first).
- T011 only makes the defaults configurable; T012 only connects the server's shutdown to the existing signal input.

## Implementation strategy

- MVP = T001–T008 + T010 (US1–US3). T009 is required for AC12; T011 and T012 complete C and the shutdown clean-up.
- After merge and deploy: quickstart.md section 5 (OA-1 timing recorded on CLT-204, OA-2 byte-for-byte with one FTM and
  one CRWP pack).
