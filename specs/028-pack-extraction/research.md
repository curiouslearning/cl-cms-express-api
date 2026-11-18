# Research and decisions: pack extraction at upload (spec 028, CLT-204)

## Decided by Miguel on the ticket (not reopened)

### R1. Devices get files, not ZIPs

- **Decision**: packs are extracted on the server and stored file by file under `static/packs/<itemId>/files/`, with a
  `manifest.json` listing size, MD5 and SHA-256 per file. The ZIP is not copied to the public bucket.
- **Rationale**: the parent app's `downloadGamePackFiles.ts` downloads per file and checks MD5 (the POC's
  `lib/packDownload.ts` checks size always and MD5 at finalize). No on-device unzip.

### R2. Extraction runs inside the upload request; no job queue

- **Decision**: `POST /api/content-items` extracts before answering.
- **Rationale**: simplest; the uploader sees a failure at once and nothing half-done is recorded. The extraction is one
  standalone function (`extractPack`, AC14), so moving it to a job later only changes the caller (see R17).
- **Operational check**: OA-1 (record the time on CLT-204; over ~60 s or failing uploads → job ticket).

### R3. Orphans from an interrupted upload are an accepted risk

- A crash, or a deploy that kills the process before clean-up ends, may leave objects with no row. They are never read
  (no manifest in a published file or row points at them); sweeping is out of scope. R13 makes a normal shutdown clean
  up.

### R4. Cache headers are object metadata, set at write time

- `Cache-Control: public, max-age=31536000, immutable` on every pack file, the pack manifest and the icon, passed with
  the write. On GCS it is the object's `cacheControl` metadata; the in-memory store records it (for tests); the local
  driver accepts it and does not keep it (the local folder is not served over HTTP, spec 027).
- The manifest gets it too: it never changes for an item id.

### R5. Folder entries and OS clutter are skipped

- Skip names ending in `/`, any entry under a top `__MACOSX/` folder, and files whose last segment is exactly
  `.DS_Store` or `Thumbs.db`. Not stored, not in the manifest.

## Agent decisions (reviewed 2026-11-18 by tech lead, analyst and architect)

## Confirmed by Miguel 2026-11-18 (spec.md "Decisions confirmed by Miguel", A to D)

### R0. The four decisions

- **A**: an empty `indexRel` is allowed in the spec 026 pack manifest (schema form R20). Must merge before CLT-210.
- **B**: 0-byte files are skipped, as the POC did; the count is logged, each name at debug level.
- **C**: size and count limits, deliberately low: `PACK_MAX_FILES` = 2000, `PACK_MAX_BYTES` = 314572800 (300 MiB), env
  settings, raised only when a real pack needs it. Measured on the 212 POC pack ZIPs in `Curious-Learning-Deploy/assets`
  (checked again with Python `zipfile`, 2026-11-18): at most 707 files
  (`standalone-games/crwp-book-my-first-day-at-the-market-lang-hindi.zip`), at most 57 849 945 bytes ≈ 55 MiB unpacked
  (`crwp-book-the-umbrellas.zip`); `ftm-core.zip` 169 files, 28 678 823 bytes ≈ 27 MiB. The caps are about 3× and 5×
  the largest measured. The ticket expects engine packs with "thousands of files" (not measured): OA-1 checks the
  biggest real engine pack, and if it is refused the setting is raised on the VM (no code change). The refusal names
  the limit, the pack's own count or size, and the setting.
- **D**: case clashes (lower case + NFC) are refused on every store, before any write (R11).

### R6. ZIP library: `yauzl` (new runtime dependency)

- **Checked first**: `package.json` has `fflate` (small in-memory ZIPs: test fixtures and previews, `unzipSync`). No other
  ZIP reader. `yauzl` is not installed.
- **Decision**: add `yauzl` 3.4.0 (published 2026-06-07; one dependency, `pend`; pure JavaScript, no native build, so
  `npm ci` stays build-tool free per constitution V) and `@types/yauzl` 3.4.0 (dev). Exact versions.
- **Rationale**: it reads the ZIP's central directory from the file on disk (`yauzl.open(path, { lazyEntries: true })`)
  and opens each entry as its own read stream (`openReadStream`), by random access. So one entry at a time is streamed
  from the temp file to the store, memory stays flat (AC13), several entries can be streamed at once, and every entry's
  name, sizes and Unix mode (`externalFileAttributes`, for symlinks) are known before the first write.
- **Verified in the yauzl 3.4.0 source** (`index.js`, installed in a scratch folder on 2026-11-18):
  - `validateFileName` (:871-883) runs on every entry when `decodeStrings` is on (default) and returns
    `"invalid characters in fileName: <name>"` for any `\`, `"absolute path: <name>"` for `/^[a-zA-Z]:/` or a leading
    `/`, and `"invalid relative path: <name>"` for a `..` segment. The caller (:362-363) emits it as an **error for the
    whole archive** (`emitErrorAndAutoClose`); the entry name is only inside the message.
  - `strictFileNames` (:864-867) only decides whether `\` is first **replaced by `/`** (default `false`: replaced, so
    `a\b.png` would silently become `a/b.png` and pass). With `strictFileNames: true` the `\` stays and
    `validateFileName` refuses it. So we set `strictFileNames: true`; nothing ever reaches our code with a `\`.
  - `validateEntrySizes` (default on, :73, :610-614) makes an entry's stream fail if it inflates to a size other than
    the central directory's `uncompressedSize`.
  - **yauzl does not check the file data CRC32**: `crc32` is used only for the Info-ZIP Unicode path field (:847); the
    entry's `crc32` (:315) is read but never compared. So the adapter adds a CRC32 pass-through (R6a).
  - Encrypted entries: `openReadStream` refuses them (:567-568, "entry is encrypted"); `entry.isEncrypted()` (:798) lets
    us refuse them up front with a clear message.
- **Adapter** `src/shared/zip/zip-reader.ts`: `openZip(path) → { entries(): Promise<ZipEntry[]>, openEntry(entry):
  Promise<Readable>, close() }` over `yauzl.open(path, { lazyEntries: true, autoClose: false, strictFileNames: true,
  decodeStrings: true, validateEntrySizes: true })`. It maps yauzl's three name messages to
  `ZipEntryError(name, reason: 'backslash' | 'absolute' | 'parent')` by parsing the fixed prefixes, and any other error to
  `ZipReadError`. Shared infrastructure with no feature logic (constitution I).
- **R6a. CRC32**: `openEntry` pipes through a pass-through that folds `zlib.crc32(chunk, running)` (Node 22's
  `node:zlib` `crc32`, the same function `content-items.blobs.ts` imports; the feature helper itself cannot be imported
  from `src/shared`) and fails the stream with `ZipReadError` at the end if it differs from the entry's `crc32`.
- **Alternatives considered**: `fflate` `unzipSync` (whole ZIP in memory, fails AC13); `fflate` streaming `Unzip` (local
  headers only, no external attributes, no random access); `adm-zip` (in memory); `unzipper` (local headers);
  `node-stream-zip` (close to yauzl, less used).

### R7. Object store API changes (spec 027 "Notes for downstream tickets")

All in `src/shared/storage/`:

- **(a) Write options** `PutOptions = { cacheControl?: string; ifAbsent?: boolean }`, an optional last argument of
  `putBytes` and the new `putStream` only. **Not on `putFile`**: no caller needs it, and the local driver's `putFile`
  moves the file with `renameSync`, which cannot be create-only. Without options, behaviour is unchanged.
  - `ifAbsent` on GCS: `createWriteStream({ ..., preconditionOpts: { ifGenerationMatch: 0 } })`; the 412 answer becomes
    `ObjectExistsError(key)`.
  - Memory driver: refuses when the map has the key.
  - Local driver: opens the file with flag `wx` (atomic create-only) and the `.type` sidecar also with `wx`; if the
    sidecar cannot be created, the new file is removed again. On a stream error, the partial file it created is removed.
    **No case-variant check** in the driver (replaced by R11's check on the entry list, which covers every store and has
    no race).
  - `cacheControl`: GCS `metadata: { cacheControl }`; memory keeps it on `StoredObject.cacheControl`; local ignores it.
- **(b) Streaming put**: `putStream(key, source: Readable, contentType, options?) → PutResult` (size counted from the
  bytes that went through).
- **(c) Per-store key rule**: factories take `{ assertKey?: (key: string) => void }`; default today's `assertObjectKey`
  (uploads store unchanged). The content store uses `assertContentKey` from `src/features/v2-format`: `static/` +
  the spec 026 pack file path rule, at most 1024 bytes in UTF-8 (the GCS object name limit). `src/shared` cannot import
  a feature, so the rule is passed in where the stores are built (`src/server.ts`, `src/shared/data/repositories.ts`).
- **Checksum check (FR-015)**: `PutResult.checksum` is `md5:<hex>` on GCS, `sha256:<hex>` otherwise; compared with the
  API's own hash.
- **Retry caveat**: a storage-client retry of a create whose first attempt succeeded gets 412. The upload fails and that
  object stays as an orphan: clean-up never deletes a key refused as "already exists" (R10), because it cannot tell our
  committed first attempt from someone else's object.

### R8. Porting the POC rewrites (copy and test, not import)

Source: `Curious-Learning-Deploy/server/packStore.ts` (`PACK_PATCH_VERSION = "2"` at :48, `patchWebpackPublicPathOnDisk`
:86-110 with the regexes at :100-102, `findIndexHtml` :112-119, the index rewrite :216-221) and `lib/htmlPatch.ts`
`rewriteHtmlRootPaths` (:667-672). Ported into `src/features/content-items/content-items.pack-rewrites.ts`:

- `rewriteHtmlRootPaths(html)`: the same regex `/((?:src|href|action)=["'])(\/(?![/"#])([^"']*?))(["'])/gi`.
- `findIndexHtml(paths)`: names matching `/(^|\/)index\.html$/i`, fewest segments, then shortest.
- `patchWebpackPublicPath(path, text)`: candidates are `.js` at the root or under `static/js/`; only if the text includes
  `__webpack_require__` or `.publicPath`; replaces `(\.(p|publicPath)\s*=\s*)"\/"` → `$1"./"` and the single-quote form.
- **Byte parity**: the POC decodes the entry `index.html` as UTF-8 and always writes back the rewritten string; JS is
  written back only when the text changed. The port does exactly the same.
- **Expected differences from the POC** (to ignore in OA-2): the POC drops any name *containing* `..`
  (`if (rel.includes("..")) continue`, :204), e.g. `jquery..min.js`; we keep names whose segments are not exactly `..`.
  The POC strips a leading `/` and turns `\` into `/`; we refuse both (ticket AC5/AC6).
- `patchVersion` = `"2"`. It is not in the object path: a future rewrite version needs a re-upload (new item id) or a
  later path or column change (decision note for the v2 plan).
- **Tests**: golden files under `src/features/content-items/__tests__/fixtures/pack-rewrites/`, `expected/` produced
  once with the POC's own code (generator kept as text in that folder's `README.md`, quickstart.md section 2).

### R9. Request timeout: no change needed

- Node 22's `server.requestTimeout` (default 300 000 ms) limits receiving the request, which ends when the multipart
  body is in; extraction runs after that. `server.timeout` is 0 by default; `src/server.ts` sets none of these. The VM's
  Caddy `reverse_proxy` (`cl-cms-infra-tofu/stack/Caddyfile`) sets no response timeout.
- The idempotency claim's 15-minute takeover still applies at the fences. The CMS frontend's own fetch timeout, if any,
  is outside this repository.

### R10. Order of writes, key recording and clean-up

The local uploads driver **moves** the temp file into the store (`renameSync`), so the ZIP cannot be read after its
private put. Upload order:

1. checks (unchanged), id, fence, version;
2. wait for an extraction turn (R14); fence; `extractPack(...)` (pack files, then `manifest.json`);
3. lang with icon: `storePackIcon(...)` (reads the icon, at most 2 MB, hashes it, `putBytes(iconPath(id), ...,
   { ifAbsent, cacheControl })`);
4. private ZIP `putFile`, private icon `putFile` (unchanged keys, no options);
5. fence; settings `apply`; row insert with `packBytes`, `packFileCount`, `iconBytes`, `iconSha256`.

- **Record before write**: every key is added to the attempted list **before** its write starts. Clean-up deletes every
  attempted key whose write did not end in `ObjectExistsError`: written ones, and ones whose write failed in any other
  way (a failed write may still have committed; delete is idempotent).
- **Refused keys are never deleted** (changed from the review's "delete refused ones too"): a key refused with
  `ObjectExistsError` belongs to an object that was there before this write, and deleting it would break AC4 ("the
  existing object is not changed") and AC10 ("never other keys"). The cost is the R7 caveat: if a storage-client retry
  of our own committed create is refused, that object stays as an orphan (never an overwrite; no row points at it).

- **Manifest first**: clean-up deletes `manifest.json` (if attempted) and waits for that delete before deleting files,
  so an interrupted clean-up never leaves a manifest pointing at missing files.
- **Bounded**: deletes run through the same 16-slot pool (`extractPack`'s own clean-up and the upload service's).
- **Logged**: a key whose delete fails is logged (`warn`, key and error message); the original error is still thrown.
- `extractPack` waits for in-flight writes to settle before it cleans up, so no write lands after the clean-up. On
  success it returns its keys; the upload service owns clean-up from then on.

### R11. Validate everything before the first write

- Read the whole central directory first and classify every entry (data-model.md), then check the case clash, the
  limits and `indexRel`, then write. A bad ZIP fails with no write at all. The entry list is metadata only.
- **Classification order**: folder → `__MACOSX` / clutter → symlink → encrypted → spec 026 path rule → length limits →
  0-byte skip → duplicate. Symlinks are refused before the 0-byte skip (a symlink entry's data is its target path, but
  an empty one must not slip through as "skipped").
- **Case clash (decision D)**: two kept paths whose `path.normalize('NFC').toLowerCase()` are equal →
  `PackEntryError` naming both. Replaces the local driver's per-segment `readdir` check (which raced with concurrent
  writes and only ran on one driver). Wider than the ticket's AC7 (local only); reason: iOS and Windows storage is
  usually case-insensitive, and GCS would accept both.
- **Length limits**: the content key (`packFilePath(id, path)`) at most 1024 bytes in UTF-8 (GCS object name limit),
  each path segment at most 255 bytes (common file-system name limit on devices).
- **Size and count limits (decision C, R0)**: kept entries ≤ `PACK_MAX_FILES` (2000) and the sum of declared
  `uncompressedSize` of kept entries ≤ `PACK_MAX_BYTES` (314572800, 300 MiB). `validateEntrySizes` makes the declared sizes binding.
  Configurable like the rate limits (`src/config/env.ts` → `app-options.ts` → `createApp`), rechecked against OA-1.

### R12. Concurrency and memory

- At most 16 entry writes at once (a small promise pool, no new dependency). Each slot holds one read stream, the CRC32
  and hashing pass-throughs and one store write stream.
- Rewrite candidates (entry `index.html`, root and `static/js/` JS files) are buffered whole, as the POC did; a separate
  limit of **2** such buffers at a time keeps memory bounded with big bundles. Files are started in path order; the
  manifest lists them sorted.

### R13. Shutdown and client disconnect

- `extractPack` takes an optional `signal?: AbortSignal`. When aborted it starts no new write, waits for in-flight ones,
  cleans up and throws `PackAbortedError` (the upload answers 503 "The server is restarting. Upload again in a minute.").
- `src/server.ts` creates one `AbortController` and calls `abort()` inside the `drain` callback it already passes to
  `createShutdown` (`src/shared/runtime/shutdown.ts`, unchanged); the signal goes to `createApp` → `contentItemsModule`.
  Clean-up must fit in `SHUTDOWN_TIMEOUT_MS` (~8 s on the VM); if not, R3 applies.
- A client disconnect does **not** abort: the extraction finishes if the editor closes the tab (the upload completes and
  the row is created). Re-picking the file in the CMS creates a new `Idempotency-Key` (`cl-cms-react-app`
  `src/shared/api/http/uploads.ts` keeps keys in memory per `File` object), so a second version is stored.

### R14. At most 2 extractions per process

- A small semaphore (2 permits) created **once in `contentItemsModule`** and passed to the upload service. Constitution
  VII forbids module-level mutable state, so it is not a module-level variable; one `createApp` per process makes it
  process-wide in practice. Waiting uploads queue (FIFO), no 503. The wait happens before the fence that precedes
  extraction, so a very long wait ends at the 15-minute takeover like any slow upload.

### R15. Errors (domain errors from `extractPack` / `storePackIcon`, mapped in the upload service)

| Domain error | HTTP | Example message (short; the CMS toast shows for 2.6 s) |
| --- | --- | --- |
| `PackEntryError` (bad ZIP, entry refused, limits) | 400 `BadRequestError` | `ZIP entry "a\b.png": file names can't contain \ ? # or control characters.` / `ZIP entry "../x.js" points outside the pack. Remove it and upload again.` / `ZIP entry "link" is a shortcut (symbolic link). Replace it with the real file.` / `Two files differ only by upper/lower case: "Img/A.png" and "img/a.png". Rename one and upload again.` / `The ZIP has 2 450 files; the limit is 2 000 (setting PACK_MAX_FILES).` / `The ZIP unpacks to 412 MiB; the limit is 300 MiB (setting PACK_MAX_BYTES).` / `The ZIP has no files to install.` / `The ZIP is damaged ("img/a.png" fails its checksum). Make the ZIP again.` |
| `PackConflictError` (object already exists) | 409 `ConflictError` | `This upload's files already exist in the content store. Upload again.` (no key, no id) |
| `PackStoreError` (write, checksum mismatch, manifest validation) | 503 `ServiceUnavailableError` | `Could not store "img/a.png" from the ZIP. Nothing was kept; try again.` |
| `PackAbortedError` (shutdown) | 503 | `The server is restarting. Upload again in a minute.` |
| private ZIP or icon write failed (uploads store; QA D6) | 503 `ServiceUnavailableError` | `Could not store the uploaded ZIP. Nothing was kept; try again.` / `Could not store the uploaded icon. Nothing was kept; try again.` |

### R16. Considered and deferred

- **"Already exists with the same MD5" counts as success**: would make re-runs idempotent but weakens AC4
  (create-only). Revisit in CLT-205 (backfill), which also needs delete-by-prefix.
- **GCS delete with an `ifGenerationMatch` precondition** (delete only the generation we wrote): more exact clean-up,
  but needs the generation from every write response and adds a GCS-only path. Not needed while the API is the
  bucket's only writer and ids are fresh.

### R17. What moving the extraction to a job would need (not built)

- A streamed download of the private ZIP to a temp file (`ObjectStore.get` buffers whole objects today).
- The row inserted first, with `packBytes` null meaning "pending", updated when extraction ends.
- A re-runnable extract (today it is create-only: needs delete-by-prefix or R16's MD5 rule).
- Logger and progress inputs to `extractPack` (today: result `durationMs`, the caller logs).

### R18. Manifests hooks removed from the upload path (AC12)

- `createUploadService` loses `onContentChange` and `autoAdd`; `autoAddedTo` is always `null` (kept in the answer; the
  CMS frontend already ignores it: `cl-cms-react-app/src/shared/api/http/uploads.ts:8`).
- `src/app.ts` stops passing the `autoAdd` closure; `contentItemsModule` drops the `autoAdd` option. Every non-upload
  path keeps `onChange`: promote, demote, version notes, superseded clean-up (`content-items.service.ts`), which
  reconcile "all development" and schedule a rebuild. `startCms` also reconciles it at every API start.
- Manual workaround until CLT-209: an editor adds the tile with channel `development` to a non-protected manifest
  (`PATCH /api/manifests/:id`; the edit schedules a rebuild, and `manifests.resolve.ts` resolves a development entry to
  the newest development item).

### R19. Migration `0023_content_item_pack_stats`

- Nullable `pack_bytes bigint`, `pack_file_count integer`, `icon_bytes integer`, `icon_sha256 text` on `content_items`.
  Expand-only. Down drops the four columns with a `-- guard: column content_items.<c>` each; row in `docs/migrations.md`.

### R20. Schema form for an empty `indexRel` (decision A)

- `"indexRel": { "type": "string", "anyOf": [ { "$ref": "#/$defs/filePath" }, { "maxLength": 0 } ] }`.
- Why this form: the drift test (`v2-format.drift.steps.ts`, `typeOf` :122-127) takes `type` first and only joins
  `anyOf` member types when there is no `type`; `anyOf: [filePath, { const: "" }]` alone would read as `string|?`.
- Checked with Ajv 2020 in strict mode (the repository's Ajv, in a `node:22-bookworm-slim` container): `""` valid,
  `index.html` valid, `/index.html`, `../x`, `.` invalid.

## Facts checked against the ticket's technical notes (main `be0c3e1`)

- `content-items.uploads.ts`: keys at :273-275, clean-up at :314, hooks at :317-318. **Confirmed.**
- `contentObjects` is wired in `src/shared/data/repositories.ts` (:108, :169, :211) and `src/server.ts` (:38); nothing
  writes to it. **Confirmed.** It is not yet passed to `contentItemsModule` (`src/app.ts` :402-431).
- POC `PACK_PATCH_VERSION` is at :48 (ticket ~:42); rewrites at :100-102 and :220. **Close enough.**
- No lint rule or test enforces a file-size (line) limit; extraction gets its own modules anyway.
- `indexRel` for packs without `index.html`: POC `""`, spec 026 schema refuses it. **Contradiction** → decision A.
- The POC skips 0-byte files and names containing `..`, strips a leading `/`, converts `\`. We follow the ticket (fail)
  for `/` and `\`, the POC for 0-byte files (decision B), and keep `..`-containing names (R8).
- The local uploads driver moves the temp file (`renameSync`); extraction must run first (R10). Not in the ticket.

## Changes during implementation

Small fixes where the plan met the code or a library; behaviour for editors and devices is as specified.

- **`ZipEntryError.entryName`, not `name`** (T001). Every `Error` already has `name` (its class name); overriding it with
  the ZIP entry name would break logs and `expectErrorNamed`. The adapter's errors carry `entryName` and `reason`.
- **An abandoned entry stream is drained, not destroyed** (T008, `zip-reader.ts`, `content-items.packs.ts`). yauzl
  3.4.0's file read stream (`fd-slicer.js`, `ReadStream._read`) throws `Cannot read properties of null (reading 'fd')`
  when it is destroyed while a read is still queued (its `_cleanup` sets `context` to null first). When a write stops
  early (for example a create-only write refused at once), the rest of that entry is now read and dropped; the file
  handle is released when the entry ends. Costs at most the rest of one entry per refused write.
- **Domain error helpers live in `content-items.packs.ts`** together with the pool (`runPool`), the clean-up
  (`deleteKeys`, also used by the upload service) and the FIFO semaphore (`createSemaphore`, created once in
  `contentItemsModule`). `PackEntryError`, `PackLimits` and `DEFAULT_PACK_LIMITS` are defined in
  `content-items.pack-entries.ts` (the classification needs them) and re-exported by `content-items.packs.ts`.
- **Editor messages R15 did not spell out** (all short, name the entry, no keys or ids): `ZIP entry "a//b": a folder or
  file name is empty or only dots. Rename it and upload again.`, `ZIP entry "x" is password-protected. Make the ZIP
  without a password.`, `ZIP entry "x": a folder or file name is longer than 255 bytes. Shorten it and upload again.`,
  `ZIP entry "x": the path is too long. Shorten it and upload again.`, `ZIP entry "x" appears twice. Make the ZIP
  again.`, `The ZIP cannot be read. Make the ZIP again.`, `Could not store the pack's file list. Nothing was kept; try
  again.` (manifest write or validation) and `Could not store the icon. Nothing was kept; try again.`. Sizes below
  1 MiB are shown in bytes (`The ZIP unpacks to 102 bytes; the limit is 101 bytes ...`); the pack's own size is rounded
  up so it never reads as equal to the limit.
- **The `pack extracted` log line also has `skippedEmpty`** (the count of 0-byte files, decision B); each name is
  logged at debug level by `extractPack`.
- **Migration 0023 moved the rollback scenarios' head** (T005): `src/shared/db/__tests__/rollback.db.feature` and
  `scripts.db.feature` name `0023_content_item_pack_stats` as the head (as the 0022 commit did), the tracking-table
  counts grew by one, and a new scenario checks that an item with `pack_bytes` makes the rollback of 0023 need
  `--allow-data-loss`. `docs/migrations.md` had no rows for 0015-0022; the 0023 row was added anyway.
- **ESLint ignores the pack-rewrite golden files** (`src/**/__tests__/fixtures/pack-rewrites/**`, T006): they are
  sample game files, not source code.
- **Client disconnect is tested through HTTP** (T010): the API scenario aborts the request while the extraction waits on
  the content store and checks that the row is still created; the service has no request signal at all.
- **The API "content store fails halfway" scenario fails the first write**: the shared `@zip` fixture has one file, so
  its second write is the manifest. A failure in the middle of a pack is covered by the `extractPack` scenarios (5th of
  10 writes).
- **Gates under load**: on the 16-core / 9 GB WSL machine the full `npm run test:coverage` with Jest's default 15
  workers times out one unrelated API scenario now and then (a different one each run, 30 s timeouts; seen before any
  of this feature's tests existed too, at T003). Each such suite passes on its own, and the whole suite passes with
  `--maxWorkers=8`.
- **OA-2 run locally before deploy** (2026-11-18, local driver, script kept outside the repository): `ftm-core.zip`
  (169 files, 28 678 823 bytes), `ftm-lang-french.zip` (85 files), `crwp-core.zip` (9 files) and
  `crwp-book-cicadas-song.zip` (20 files) extracted by `extractPack` and by the POC's own extraction code give the same
  file list, the same bytes for every file and the same manifest `files[]`, `indexRel` and `totalBytes`. None of the
  216 POC ZIPs in `Curious-Learning-Deploy/assets` holds a root-relative `src`/`href`/`action` or a webpack
  `publicPath = "/"`, so the rewrites change nothing on them; byte parity of the rewrites themselves is shown by the
  golden files (T006), which the POC's code produced. The OA-2 check after deploy (quickstart.md) still applies.
- **QA D1: a failed write stops the rewritten files waiting for a buffer too.** Before, a rewrite candidate waiting for
  one of the 2 buffer slots checked only the stop signal, so after an early failure the waiting bundles still started
  their writes (QA: 7 writes started after write #1 failed). `extractPack` now marks the pool as failed on the first
  error; the pool, a candidate that gets its buffer slot, and a streamed entry that was just opened all check it, so
  no write starts after a failure (writes already started are awaited and cleaned up as before).
- **QA D2: a name that is both a file and a folder is refused** (`a` and `a/b.png`, compared lower-cased and NFC like
  decision D). Before, such a ZIP failed with 503 on the local driver (it can never succeed there) and was accepted on
  GCS, though no device can store both. Now it is a 400 before any write: `"a" is both a file and a folder in the ZIP.
  Rename one and upload again.` Recorded as a decision in spec.md (Edge Cases).
- **QA D3: known limitation of the local driver (development store only).** The local object store keeps each
  object's content type in a `<file>.type` sidecar next to it, so a pack holding both `x.png` and `x.png.type` cannot be
  stored there: the create-only write of one meets the other's sidecar and the upload fails with 409 every time.
  QA suggested refusing such a pack (400) or documenting it; the orchestrator chose documentation, keeping the sidecar
  naming, since no small fix avoids the clash without changing where sidecars live.
  GCS (test and production) has no sidecars and stores such a pack normally; a real pack with a file ending in
  `.type` is not expected. If one appears in development, rename that file in the ZIP or use the GCS driver.
- **QA D4: a Unicode-form clash has its own message.** Two names that are equal once normalised to NFC (`é` as one
  character and `e` + combining accent) look identical, so the case-clash message showed the same name twice. They now
  get `Two files have the same name in different Unicode forms: "é.png". Rename one and upload again.`; names that
  also differ in case keep the case-clash message.
- **QA D5: long entry names are shortened in editor messages.** Every message that names a ZIP entry (refusals, the
  damaged-entry message and `Could not store "…" from the ZIP`) shows at most 80 characters of it: the start and the end
  around "…" (`shownName` in `content-items.pack-entries.ts`), so a 1000-character name stays readable in the 2.6 s
  toast. Short names are shown whole.
- **QA D6: a failed private ZIP or icon write answers 503 with an editor message** (`Could not store the uploaded ZIP.
  Nothing was kept; try again.`, or `... uploaded icon ...`) instead of a bare 500; the cause is logged (`warn`, key and
  error). The clean-up is unchanged (the pack, manifest first, and the content icon are deleted). Added to the R15 table
  and to the upload's 503 answer in `docs/openapi.yaml`.
- **QA D7: the wired extraction limit is tested.** An API scenario sends three uploads at once through the real
  `createApp` wiring while content writes are held, and checks that only two of them start writing before the writes
  are released, then that all three answer 201. Setting `EXTRACTIONS_AT_ONCE` to 3 makes it fail (checked). Gated
  scenarios release their held writes on teardown, so a failing assertion cannot leave requests hanging.
- **QA D1 guards covered by a scenario** (QA re-verification note): `extractPack` scenario "An entry opened while
  another write fails is dropped, streamed or rewritten" holds the opening of one streamed entry and one rewrite
  candidate until a streamed write has failed, and checks that neither is written; it runs both D1 guards (after a
  candidate's read, and after a streamed entry's open).
