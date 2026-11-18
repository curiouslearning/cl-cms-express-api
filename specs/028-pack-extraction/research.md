# Research and decisions: pack extraction at upload (spec 028, CLT-204)

## Decided by Miguel on the ticket (not reopened)

### R1. Devices get files, not ZIPs

- **Decision**: packs are extracted on the server and stored file by file under `static/packs/<itemId>/files/`, with a
  `manifest.json` listing size, MD5 and SHA-256 per file.
- **Rationale**: the parent app's `downloadGamePackFiles.ts` downloads per file and checks MD5 (the POC's
  `lib/packDownload.ts` checks size always and MD5 at finalize). No on-device unzip.
- **Alternatives**: ship the ZIP and unzip on the device (the old way; slow, and not resumable per file).

### R2. Extraction runs inside the upload request; no job queue

- **Decision**: `POST /api/content-items` extracts before answering.
- **Rationale**: simplest; the uploader sees a failure at once and nothing half-done is recorded. The extraction is one
  standalone function (`extractPack`, AC14), so moving it to a job later only changes the caller.
- **Operational check**: after deploy to test, if the biggest engine pack takes more than about 60 s, open a job
  ticket (spec OA-1).

### R3. Orphans from an interrupted upload are an accepted risk

- **Decision**: a deploy (about 8 s `SHUTDOWN_TIMEOUT_MS`) or a crash during extraction may leave objects with no row.
  They are never read (no manifest or row points at them), and sweeping them is out of scope.

### R4. Cache headers are object metadata, set at write time

- **Decision**: `Cache-Control: public, max-age=31536000, immutable` on every pack file, the pack manifest and the icon,
  passed with the write. On GCS it is the object's `cacheControl` metadata; the in-memory store records it (for tests);
  the local driver accepts it and does not keep it (the local folder is not served over HTTP, spec 027).
- **Why the manifest too**: it never changes for an item id (packs are immutable per id), so it is as cacheable as the
  files. The ticket names "pack files and icons"; the manifest is part of the pack.

### R5. Folder entries and OS clutter are skipped

- **Decision**: skip names ending in `/`, any entry under a `__MACOSX/` top folder, and files whose last segment is
  exactly `.DS_Store` or `Thumbs.db`. Skipped entries are not stored and not in the manifest.

## Agent decisions (open for review)

### R6. ZIP library: `yauzl` (new runtime dependency)

- **Checked first**: `package.json` has `fflate` (used for small in-memory ZIPs: test fixtures and previews,
  `unzipSync`). No other ZIP reader. `yauzl` is not installed.
- **Decision**: add `yauzl` (3.4.0, published 2026-06-07; one dependency, `pend`; pure JavaScript, no native build, so
  `npm ci` stays build-tool free per constitution V) and `@types/yauzl` (3.4.0) as a dev dependency. Pin exact versions.
- **Rationale**:
  - It reads the ZIP's **central directory from the file on disk** (`yauzl.open(path, { lazyEntries: true })`) and opens
    each entry as its own read stream (`openReadStream`), by random access. So one entry at a time is streamed from the
    temp file to the store, memory stays flat (AC13), and several entries can be streamed at once (16 write slots).
  - The central directory has what the security rules need and local headers do not: `externalFileAttributes` (Unix
    mode, to refuse symbolic links), the UTF-8 flag and the Info-ZIP Unicode path field (non-ASCII names), and every
    entry's sizes before anything is written (so all entries can be checked before the first write).
  - It checks that each entry's inflated size equals the size the directory declares (`validateEntrySizes`, default
    on), and refuses encrypted entries and unknown compression methods with an error.
  - Option `strictFileNames: true` keeps `\` in names as is (the default turns it into `/`), so the spec 026 rule can
    refuse it (AC6). yauzl's own name check (absolute paths, `..`) raises an error naming the entry; we map it to a 400
    naming the entry (AC5).
- **Alternatives considered**:
  - `fflate` `unzipSync` (what the POC uses): reads the whole ZIP and every file into memory. Fails AC13.
  - `fflate` streaming `Unzip`: works from the local headers only, front to back, so no external attributes (cannot
    see symlinks), sizes are unknown until the end of an entry, and entries cannot be read in parallel.
  - `unzipper`, `adm-zip`, `node-stream-zip`: `adm-zip` loads the archive in memory; `unzipper` streams local headers
    (same limits as fflate streaming); `node-stream-zip` is close to yauzl but less used and less maintained.
- **Wrapper**: a small adapter in `src/shared/zip/zip-reader.ts` turns yauzl's callback API into
  `openZip(path) → { entries(): Promise<ZipEntry[]>, openEntry(entry): Promise<Readable>, close() }`, so the feature
  code and its tests never touch yauzl directly. It is shared infrastructure with no feature logic (constitution I).

### R7. Object store API changes (spec 027 "Notes for downstream tickets")

All in `src/shared/storage/` (both stores share the `ObjectStore` interface):

- **(a) Write options**: `PutOptions = { cacheControl?: string; ifAbsent?: boolean }`, an optional last argument of
  `putFile`, `putBytes` and the new `putStream`. Without options, behaviour is unchanged (uploads store callers untouched).
  - `ifAbsent` on GCS: `createWriteStream({ ..., preconditionOpts: { ifGenerationMatch: 0 } })`; the 412 answer becomes
    an `ObjectExistsError(key)`.
  - Memory driver: refuses when the map has the key.
  - Local driver: opens the file with flag `wx` (atomic create-only), and the `.type` sidecar also with `wx`; if the
    sidecar cannot be created the new file is removed again. On a stream error the partial file it created is removed.
  - `cacheControl`: GCS `metadata: { cacheControl }`; memory keeps it on `StoredObject.cacheControl`; local ignores it.
- **(b) Streaming put**: `putStream(key, source: Readable, contentType, options?) → PutResult` (size counted from the
  bytes that went through). GCS pipes into the same non-resumable write stream as `putFile`; local pipes into the `wx`
  file; memory collects the chunks.
- **(c) Per-store key rule**: the factories take `{ assertKey?: (key: string) => void }`; the default is today's
  `assertObjectKey` (`^[a-z0-9][a-z0-9/_.-]*$`, unchanged for the uploads store). The content store is built with
  `assertContentKey`, exported by `src/features/v2-format` (a key is `static/` followed by the spec 026 pack file path
  rule, so every key 026 allows, and nothing that could leave a folder). `src/shared` cannot import a feature, so the
  rule is passed in where the stores are built: `src/server.ts` and `createMockRepositories()` /
  `createPostgresRepositories()` in `src/shared/data/repositories.ts` (which already import feature modules).
- **Case clash on the local driver (AC7)**: on an `ifAbsent` create, the local driver also refuses when any folder or
  file on the key's path exists with the same name in a different case (checked with `readdir` per segment). So the
  behaviour is the same on a case-sensitive Linux disk and on a case-insensitive macOS or Windows disk. GCS and memory
  are case-sensitive and accept both keys.
- **Checksum check (FR-015)**: `PutResult.checksum` is `md5:<hex>` on GCS and `sha256:<hex>` on the others; the
  extraction compares it with its own hash of the same bytes and treats a mismatch as a write failure.
- **Retry caveat**: if the storage client retries a create whose first attempt succeeded but whose answer was lost, the
  retry gets 412. The upload then fails and does not delete that object (it cannot tell it wrote it): an orphan, never
  an overwrite. Accepted (same class as R3).

### R8. Porting the POC rewrites (copy and test, not import)

Source: `Curious-Learning-Deploy/server/packStore.ts` (`PACK_PATCH_VERSION = "2"` at :48, `patchWebpackPublicPathOnDisk`
:86-110 with the regexes at :100-102, `findIndexHtml` :112-119, index rewrite :216-221) and `lib/htmlPatch.ts`
`rewriteHtmlRootPaths` (:667-672). Ported into `src/features/content-items/content-items.pack-rewrites.ts`:

- `rewriteHtmlRootPaths(html)`: the same regex `/((?:src|href|action)=["'])(\/(?![/"#])([^"']*?))(["'])/gi`.
- `findIndexHtml(paths)`: names matching `/(^|\/)index\.html$/i`, fewest segments, then shortest.
- `patchWebpackPublicPath(path, text)`: candidates are `.js` files at the root or under `static/js/`; only if the text
  includes `__webpack_require__` or `.publicPath`; replaces `(\.(p|publicPath)\s*=\s*)"\/"` → `$1"./"` and the
  single-quote form.
- **Byte parity**: the POC decodes the entry `index.html` as UTF-8 and always writes back the rewritten string; JS is
  written back only when the text changed. The port does exactly the same (so invalid UTF-8 in `index.html` is
  replaced the way Node's decoder does in the POC, and an unchanged JS file keeps its original bytes).
- `patchVersion` = `"2"`: the output equals the POC's at that version (spec Assumptions).
- **Tests**: golden files under `src/features/content-items/__tests__/fixtures/pack-rewrites/` (a small `index.html`
  with root-relative `src`/`href`/`action`, protocol-relative, `#`, external and `data:` values; a root bundle and a
  `static/js/` bundle with both quote styles; a nested bundle that must not change). The expected outputs are produced
  once by running the POC's own functions on the inputs (command recorded in quickstart.md) and committed; the port
  must equal them byte for byte. The real FTM and CRWP comparison is the operational check OA-2.

### R9. Request timeout: no change needed

- Node 22's `server.requestTimeout` (default 300 000 ms) limits receiving the request, which ends when the multipart
  body is in; extraction runs after that. `server.timeout` (socket idle) is 0 by default; `src/server.ts` sets none of
  these. The VM's Caddy `reverse_proxy` (`cl-cms-infra-tofu/stack/Caddyfile`) sets no response timeout.
- So a long extraction is not cut by the API or the proxy. The idempotency claim's 15-minute takeover still applies:
  the fence after extraction fails and the upload cleans up. If OA-1 shows long extractions, the job ticket handles it.
- The CMS frontend's own fetch timeout (if any) is outside this repository; noted for the orchestrator.

### R10. Order of writes in the upload, and why extraction comes first

Today: fence → version → fence → private ZIP → private icon → fence → settings → row → hooks. The local uploads driver
**moves** the temp file into the store (`renameSync`), so the ZIP cannot be read after its private put. New order:

1. checks (unchanged), id, fence, version;
2. fence; `extractPack(zipTempPath, id, version, contentObjects)` (pack files, then `manifest.json`);
3. lang with icon: read the icon (at most 2 MB) into memory, hash it, `putBytes(iconPath(id), ..., { ifAbsent,
   cacheControl })` on the content store;
4. private ZIP `putFile`, private icon `putFile` (unchanged keys);
5. fence; settings `apply`; row insert with `packBytes`, `packFileCount`, `iconBytes`, `iconSha256`.

Any error from step 2 on: delete every key recorded as written, in both stores (each delete's error ignored), then
rethrow. `extractPack` itself cleans up its own writes when it fails, and only returns the keys on success; it waits
for in-flight writes to settle before cleaning up, so no write lands after the clean-up.

### R11. Validate everything before the first write

- **Decision**: read the whole central directory first and check every entry (skip rules, zip-slip, symlink, spec 026
  path rule, duplicate names, encrypted entries), then find `indexRel`, then write. A bad ZIP fails with no write at
  all.
- **Rationale**: cheaper clean-up and clearer errors; the entry list is metadata only (memory grows with the file
  count, not the bytes).

### R12. Concurrency: 16 write slots

- At most 16 entries are streamed at once (a small promise pool; no new dependency). Each slot holds one read stream,
  one hashing pass-through and one store write stream; rewritten files (entry `index.html`, candidate JS bundles) are
  buffered whole in their slot, as the POC did. Files are written in path order; the manifest lists them sorted.

### R13. Errors

| Failure | Status | Message names |
| --- | --- | --- |
| Corrupt ZIP, encrypted entry, bad name (absolute, `..`, drive letter, symlink, 026 path rule), duplicate entry, no file after skipping | 400 `BadRequestError` | the entry |
| An object already at a key (including a local case clash) | 409 `ConflictError` | the content path |
| A store write, checksum mismatch, or manifest validation failure | 503 `ServiceUnavailableError` | the pack file or icon; no internals |

### R14. Manifests hooks removed from the upload path (AC12)

- `createUploadService` loses its `onContentChange` and `autoAdd` dependencies; `store()` no longer calls them;
  `autoAddedTo` is always `null` (kept in the answer so the frontend contract does not change).
- `src/app.ts` stops passing the `autoAdd` closure; `contentItemsModule` drops the `autoAdd` option. The module keeps
  `onChange` for promote and demote (`content-items.service.ts`), which is unchanged.
- The manifests feature's `addDevelopmentEntry` / `reconcileAllDevelopment` code stays (removal is T21).
- Scenarios that asserted the rebuild and the auto-add after upload are rewritten to assert the opposite.

### R15. Migration `0023_content_item_pack_stats`

- Nullable columns on `content_items`: `pack_bytes bigint`, `pack_file_count integer`, `icon_bytes integer`,
  `icon_sha256 text`. Expand-only: the previous image ignores them; old rows keep nulls (backfill CLT-205).
- Down `drizzle/down/0023_content_item_pack_stats.sql`: drops the four columns, one `-- guard: column content_items.<c>`
  each (data only where not null). Row added to the table in `docs/migrations.md`.

## Facts checked against the ticket's technical notes (main `be0c3e1`)

- `content-items.uploads.ts`: keys at :273-275, clean-up at :314, hooks at :317-318. **Confirmed.**
- `contentObjects` is wired in `src/shared/data/repositories.ts` (:108, :169, :211) and `src/server.ts` (:38); nothing
  writes to it. **Confirmed.** It is not yet passed to `contentItemsModule` (`src/app.ts` :402-431); this feature adds it.
- POC line numbers: `PACK_PATCH_VERSION` at :48 (ticket said ~:42), rewrites at :100-102 and :220. **Close enough.**
- "File-size limit" for `content-items.uploads.ts` (359 lines): no lint rule or test enforces a line limit in this
  repository. Extraction goes in its own modules anyway.
- `indexRel` for packs without `index.html`: the POC writes `""`, but spec 026's schema refuses it. **Contradiction**,
  see spec "Needs Miguel A".
- The POC skips 0-byte files and **strips** a leading `/` and converts `\` (it does not fail). The ticket asks to fail
  on both; the port follows the ticket (spec FR-005/FR-006) and the POC only for 0-byte files (Needs Miguel B).
- The local uploads driver moves the temp file (`renameSync`); the extraction must run before the private ZIP put
  (R10). Not in the ticket.
