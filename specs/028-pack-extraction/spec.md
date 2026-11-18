# Feature Specification: Extract packs and store icons in the public content bucket at upload

**Feature Branch**: `feature/CLT-204-pack-extraction`

**Created**: 2026-11-18

**Status**: Draft, waiting for Miguel's review (Needs Miguel A to C)

**Jira**: [CLT-204](https://curiouslearning.atlassian.net/browse/CLT-204)

**Input**: CLT-204 (T3 of the manifest v2 plan). "[CMS] Manifest v2 · API · Extract packs and store icons in the public
bucket at upload." Depends on [CLT-202](https://curiouslearning.atlassian.net/browse/CLT-202) (spec 026, the v2 file
format and path rules in `src/features/v2-format`) and [CLT-203](https://curiouslearning.atlassian.net/browse/CLT-203)
(spec 027, the public content store `contentObjects`). Both are merged.

## Overview

Today an upload (`POST /api/content-items`) stores the raw ZIP, and the optional language icon, in the private uploads
store, and records a content item row. Devices never read those ZIPs directly in the v2 world: the parent app
downloads a pack **file by file** from the public content bucket, checking each file's size and MD5 against the pack's
`manifest.json` (spec 026).

This feature makes every new upload also:

1. read the uploaded ZIP entry by entry and stream each file into the content store at
   `static/packs/<itemId>/files/<path>`, applying the POC's two static rewrites on the way (entry `index.html`
   root-relative paths, webpack `publicPath` in JS bundles);
2. write `static/packs/<itemId>/manifest.json` **last**, after it passes the spec 026 validator;
3. for a language upload with an icon, write the icon to `static/icons/<itemId>.png`;
4. record on the item row the pack's total bytes and file count, and the icon's size and SHA-256.

The raw ZIP and the original icon stay in the private uploads store as the source of truth. Every write to the content
store is create-only, and a failed upload removes exactly the objects it wrote.

The upload also **stops** calling the manifests feature (the "all development" reconcile/rebuild hook and the
uploader's auto-add manifest). New uploads appear in no app manifest until they are published (CLT-209). The old
format is not written any more by uploads (no dual-write).

## Needs Miguel

The ticket's open questions are all answered (see Clarifications). Checking the ticket against the code found three
points the ticket does not settle. Plan and tasks are built on the **defaults** below; each alternative is a small,
local change.

- **A. A pack without an `index.html` (most language packs).** The POC writes `indexRel: ""` when a pack has no
  `index.html`, and the parent app treats `""` as "no entry file" (`packDownload.ts`: `if (manifest.indexRel)`). But the
  spec 026 schema (`pack-manifest.schema.json`) requires `indexRel` to be a non-empty pack file path, so the CLT-202
  validator (AC3) refuses `""`, and every language pack without an `index.html` would fail to upload.
  - **Default**: amend the spec 026 pack manifest schema so `indexRel` is either a pack file path or `""` ("no entry
    file"), as the POC and the app already do. One small task in `src/features/v2-format` (schema, type comment,
    scenarios, spec 026 contract note). The app needs no change.
  - **Alternative 1**: leave `indexRel` out of the manifest when there is no entry file (schema: optional). Differs from
    the app's `PackManifest` type, which declares it as a required string.
  - **Alternative 2**: refuse packs without an `index.html`. Language packs could no longer be uploaded; not
    recommended.
- **B. Empty (0-byte) files in a ZIP.** The POC skips them silently (`if (!data || data.length === 0) continue`), so the
  app has only ever received packs without empty files, and the ticket's byte-for-byte comparison against POC output
  expects the same file list. The ticket does not list empty files among the skipped entries (AC6).
  - **Default**: skip them like the POC (not stored, not in the manifest), and log how many were skipped.
  - **Alternative**: keep them (stored with size 0, listed). A game that fetches an empty file then finds it offline;
    the app's handling of a 0-byte pack file has not been tested.
- **C. A limit on the extracted size.** Uploads are limited to 200 MB compressed, but a ZIP can expand to far more
  (a "ZIP bomb"; deflate allows about 1000:1). Only signed-in CMS staff can upload. Memory stays flat either way
  (streaming), and nothing is written to local disk.
  - **Default**: no new limit in this ticket. The extraction logs total bytes and file count (AC14), so a runaway
    upload is visible. Recorded as a risk in research.md.
  - **Alternative**: refuse a ZIP whose declared uncompressed total is over a limit Miguel chooses (for example
    2 GiB) or with more than a number of entries (for example 100 000), before anything is written.

## Clarifications

### Session 2026-11-18 (answered by Miguel on the ticket, not reopened)

- Q: What goes to devices, files or ZIPs? → Files. The parent app's `downloadGamePackFiles.ts` downloads per file and
  checks MD5.
- Q: Extract inside the upload request, or in a background job? → Inside the request; no job queue. The extraction is
  one standalone function, so moving it to a job later is cheap. Operational check after deploy: if the biggest engine
  pack takes more than about 60 s, open a job ticket.
- Q: What if a deploy cuts an upload in the middle (`SHUTDOWN_TIMEOUT_MS` is about 8 s)? → Accepted risk: orphan
  objects may stay in the content bucket; sweeping them is out of scope.
- Q: How are cache headers set? → As object metadata at write time.
- Q: Folder entries and OS clutter? → Skipped (not stored, not in the manifest).
- Q: Does the upload keep calling the manifests hooks? → No. Upload stops calling `onContentChange` and the auto-add
  hook; removing that code is a later ticket (T21). New uploads appear in no app manifest until Publish (CLT-209).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An uploaded pack is ready for devices in the content bucket (Priority: P1)

A contributor uploads an engine, book (core) or language ZIP in the CMS. When the upload succeeds, every file of the
pack is in the public content bucket under the item's id, with the POC's rewrites applied, and the pack's
`manifest.json` lists each file with its size, MD5 and SHA-256. A device can download the pack file by file and verify
it, without anyone extracting anything by hand.

**Why this priority**: this is the reason for the ticket. The v2 publish (CLT-209) and the app (CLT-210) read packs
from the content bucket; without extraction there is nothing to read.

**Independent Test**: upload a two-tier engine ZIP, a book core ZIP and a language ZIP through the API with the
in-memory or local content store; read back every object under `static/packs/<itemId>/` and compare it with the ZIP.

**Acceptance Scenarios**:

1. **Given** a valid two-tier engine ZIP, **When** it is uploaded, **Then** every file of the ZIP (except skipped
   entries) is in the content store at `static/packs/<itemId>/files/<path>`, `static/packs/<itemId>/manifest.json`
   exists, and the item row records the pack's total bytes and file count.
2. **Given** a valid book core ZIP for a three-tier engine, **When** it is uploaded, **Then** the same holds for its
   files.
3. **Given** a pack, **When** its `manifest.json` is read, **Then** it passes the spec 026 pack manifest validator and
   holds `itemId` (the item id), `version` (the item version), `patchVersion` (the rewrite version), `indexRel`,
   `files[]` (`path`, `size`, `md5`, `sha256`, lowercase hex, sorted by path) and `totalBytes` (the sum of the sizes).
4. **Given** any stored pack file, **When** its bytes are hashed, **Then** size, MD5 and SHA-256 equal its manifest
   entry.
5. **Given** an upload, **When** the store is watched during it, **Then** `manifest.json` is written only after every
   file of the pack was written.
6. **Given** a pack whose entry `index.html` uses root-relative paths (`src="/main.js"`), **When** it is uploaded,
   **Then** the stored `index.html` uses document-relative paths (`src="./main.js"`), byte for byte what the POC
   produced for the same input.
7. **Given** a root-level or `static/js/` JS bundle that sets webpack's `publicPath` to `"/"`, **When** it is uploaded,
   **Then** the stored bundle sets it to `"./"`, byte for byte what the POC produced; other files are stored unchanged.
8. **Given** a stored pack file or icon, **When** its metadata is read, **Then** it has the right Content-Type for its
   extension and `Cache-Control: public, max-age=31536000, immutable`.

---

### User Story 2 - A language icon is in the content bucket (Priority: P1)

A contributor uploads a language pack with its PNG icon. The icon is also written to the content bucket at
`static/icons/<itemId>.png`, and the item row records the icon's size and SHA-256, which the publisher (CLT-209) puts in
the language file (spec 026 FR-004).

**Why this priority**: every app in the v2 language file has an icon; the publisher needs its path, size and hash.

**Independent Test**: upload a language ZIP with an icon; read `static/icons/<itemId>.png` from the content store and
compare it with the uploaded PNG; check the row's icon size and SHA-256.

**Acceptance Scenarios**:

1. **Given** a language upload with an icon, **When** it succeeds, **Then** the content store holds the icon's exact
   bytes at `static/icons/<itemId>.png` (Content-Type `image/png`, the immutable Cache-Control), the item row records
   its size in bytes and its SHA-256 (64 lowercase hex), and the private uploads store still holds the original icon.
2. **Given** a language upload without an icon, or an engine or core upload, **When** it succeeds, **Then** no icon is
   written to the content store and the row's icon size and SHA-256 are empty.

---

### User Story 3 - A bad ZIP is refused and leaves nothing behind (Priority: P1)

A contributor uploads a ZIP that is dangerous or does not fit the v2 path rules, or the store fails in the middle.
The upload fails with a message that says what went wrong (naming the ZIP entry where there is one), no item row is
created, and every object this upload wrote is deleted from both stores. Nothing else in either store is touched.

**Why this priority**: a half-written pack or an overwritten file would break games on devices; a path that leaves
the pack folder would be a security hole.

**Independent Test**: upload crafted ZIPs (zip-slip, symlink, bad path, case clash) and a ZIP against a store that fails
on its Nth write; check the response, the row count and that both stores hold exactly what they held before.

**Acceptance Scenarios**:

1. **Given** a ZIP with an entry whose name starts with `/`, contains a `..` segment, starts with a drive letter
   (`C:`), or an entry that is a symbolic link, **When** it is uploaded, **Then** the upload fails (400) naming the
   entry, and nothing is stored.
2. **Given** a ZIP with an entry that breaks the spec 026 pack file path rule (an empty or dot-only segment, a `\`, a
   control character, `?` or `#`), **When** it is uploaded, **Then** the upload fails (400) naming the entry.
3. **Given** a ZIP with folder entries, `__MACOSX/...` entries, `.DS_Store` or `Thumbs.db` files, **When** it is
   uploaded, **Then** those entries are not stored and not listed, and the upload succeeds.
4. **Given** a ZIP with file names that have upper case, spaces or non-ASCII characters, **When** it is uploaded,
   **Then** they are stored under exactly those names and listed in the manifest.
5. **Given** the local content store and a ZIP with two paths that differ only by case (`Img/A.png`, `img/a.png`),
   **When** it is uploaded, **Then** the upload fails naming the clashing path, and nothing is kept.
6. **Given** an object already at a path the upload would write, **When** it is uploaded, **Then** the existing object
   is not changed, the upload fails (409) naming the path, and only the objects this upload wrote are deleted.
7. **Given** a content store that fails on a write in the middle of a pack, **When** a ZIP is uploaded, **Then** the
   upload fails (503) saying which file could not be stored, no item row exists, every object this upload wrote
   (pack files, icon, private ZIP, private icon) is deleted, and every other object, including `static/ping.txt`,
   is still there.
8. **Given** a ZIP that cannot be read (corrupt, encrypted entry) or that holds no file after skipping, **When** it is
   uploaded, **Then** the upload fails (400) with a message saying so.

---

### User Story 4 - Retries, logs and manifests behave predictably (Priority: P2)

An uploader's browser retries an upload with the same `Idempotency-Key`; an operator wants to see how long extraction
takes; a tester expects new uploads not to show up in any app manifest before Publish.

**Why this priority**: keeps retries safe and the ticket's operational check (extraction time) possible; the manifests
change is part of moving to v2 publishing.

**Independent Test**: replay an upload with the same key and count store writes; read the log line; check the manifests
after an upload.

**Acceptance Scenarios**:

1. **Given** a finished upload, **When** it is sent again with the same `Idempotency-Key`, **Then** the first result is
   returned (200, `deduped: true`) and nothing is written to either store.
2. **Given** a successful upload, **When** the logs are read, **Then** one line reports the item id, the extraction
   duration, the file count and the total bytes.
3. **Given** a successful language upload, **When** the manifests are read, **Then** no manifest gained the tile,
   `autoAddedTo` is `null`, and no rebuild was scheduled.

---

### Edge Cases

- Two ZIP entries with the same name: the upload fails (400) naming the entry (the second write would be refused
  anyway).
- An entry name that is valid only after stripping a leading `/`: refused (an absolute path), not stripped as the POC
  did.
- Several `index.html` files: the entry file is the one the POC picks (fewest path segments, then shortest path; the
  match `index.html` ignores case). Only that one is rewritten.
- A JS bundle not at the root and not under `static/js/` (for example `ftm/feedTheMonster.js`): not rewritten, as in the
  POC.
- A JS bundle without `__webpack_require__` and without `.publicPath`: stored unchanged.
- Upper case in the item id: allowed by the content store's key rule (spec 026); item ids generated by the API are
  lowercase UUIDs.
- A `static/ping.txt` or any key outside this upload's own: never deleted by clean-up.
- The private ZIP write fails after the pack was extracted: the pack, the content icon and anything else written are
  deleted.
- The Idempotency-Key is taken over by a retry while extraction runs (after 15 minutes): the upload fails at the next
  fence and deletes everything it wrote.
- A deploy stops the process during extraction: objects written so far stay as orphans (accepted risk; no row points at
  them).
- A store write whose response is lost and is retried by the storage client may be refused as "already exists": the
  upload fails and that object is left as an orphan (never deleted, because this upload cannot prove it wrote it).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (AC1): A successful upload of any kind writes every pack file, then the pack's `manifest.json`, to the
  content store, and for a language upload with an icon, the icon. The item row records `packBytes` (sum of the stored
  file sizes, after rewrites: spec 026 FR-005 pack `size`), `packFileCount`, and for a stored icon `iconBytes` and
  `iconSha256` (spec 026 FR-004). Rows of earlier uploads keep these empty (backfill is CLT-205).
- **FR-002** (AC2): Every content key is built with the spec 026 path helpers `packFilePath`, `packManifestPath` and
  `iconPath`; no other code spells these paths.
- **FR-003** (AC3): `manifest.json` is written after all pack files have been written. Before it is written, it passes
  the spec 026 pack manifest validator. Its fields: `itemId`, `version`, `patchVersion`, `indexRel`,
  `files[{path,size,md5,sha256}]` (lowercase hex, sorted by path in plain code-unit order) and `totalBytes`.
- **FR-004** (AC4): Every write to the content store is create-only. If an object already exists at a key, the write is
  refused without changing that object and the upload fails and cleans up.
- **FR-005** (AC5): An entry that would leave the pack folder (a name starting with `/`, a `..` segment, a drive letter
  such as `C:`) or that is a symbolic link fails the whole upload, naming the entry.
- **FR-006** (AC6): An entry whose path breaks the spec 026 `PACK_FILE_PATH_PATTERN` (empty or dot-only segment, `\`,
  control character, `?`, `#`) fails the upload, naming the entry. Folder entries and OS clutter (`__MACOSX/` and
  everything under it, files named `.DS_Store` or `Thumbs.db` in any folder) are skipped: not stored, not listed.
  Zero-byte files are skipped as in the POC (Needs Miguel B, default).
- **FR-007** (AC7): The content store accepts every key spec 026 allows (upper case, spaces and non-ASCII characters in
  file paths, upper case in item ids). The uploads store keeps its strict key rule unchanged. With the local driver, a
  create whose key differs only by case from an existing object fails.
- **FR-008** (AC8): The POC's static rewrites are applied: in the entry `index.html`, root-relative `src`, `href` and
  `action` values become document-relative (POC `rewriteHtmlRootPaths`); in root-level `.js` files and `.js` files
  under `static/js/` that mention `__webpack_require__` or `.publicPath`, the webpack public path `"/"` (or `'/'`)
  becomes `"./"` (or `'./'`). `patchVersion` names this rewrite version. `indexRel` is found as the POC found it; a pack
  without `index.html` gets the value of Needs Miguel A (default `""`).
- **FR-009** (AC9): Each pack file and icon is stored with a Content-Type from its extension (html, js, css, json,
  png, jpg/jpeg, webp, svg, mp3, ogg, wav, wasm, riv, woff, woff2, ttf, otf; anything else `application/octet-stream`)
  and `Cache-Control: public, max-age=31536000, immutable`. `manifest.json` gets `application/json` and the same
  Cache-Control (it never changes for an item id).
- **FR-010** (AC10): If anything fails after the first write (extraction, a store write, the private ZIP or icon, the
  fence, the row insert), every object this upload wrote in either store is deleted, no item row exists, and the error
  says what failed (the entry or file, without internal details). Clean-up deletes only keys this upload created; it
  never deletes any other key, including `static/ping.txt`, nor a key whose create was refused.
- **FR-011** (AC11): A replay with the same `Idempotency-Key` returns the first result and writes nothing.
- **FR-012** (AC12): The upload no longer calls the content-change hook (all-development reconcile and rebuild) nor
  the auto-add hook. `autoAddedTo` in the upload answer is always `null`. Nothing in the old format is written by an
  upload. Promotion and demotion keep calling the content-change hook as today.
- **FR-013** (AC13): Each entry is read from the uploaded ZIP's temporary file and written straight to the store,
  hashed (MD5 and SHA-256, lowercase hex, computed by the API) on the way. Nothing is extracted to local disk. Memory
  does not grow with the ZIP size (limit 200 MB); only the files that are rewritten (the entry `index.html` and the
  candidate JS bundles) are held in memory, one file at a time per write slot. At most 16 file writes run at once.
- **FR-014** (AC14): The extraction is one standalone function, independent of the HTTP request, taking the ZIP's file
  path, the item id and version, and the content store. The upload logs one line per extraction with the item id,
  duration, file count and total bytes.
- **FR-015**: The checksum the store reports for a write (MD5 on GCS, SHA-256 on the local and memory drivers) must
  equal the one the API computed; a mismatch fails the upload as a write failure.
- **FR-016**: The upload answer and the content item API keep their shape; the new row fields are not added to the
  `ContentItem` response in this ticket.

### Operational acceptance (not code)

- **OA-1**: After deploy to test, upload the biggest engine pack and read the extraction log line. Over about 60 s:
  open a job-queue ticket (Clarifications).
- **OA-2**: Byte-for-byte comparison of one FTM pack and one CRWP pack: the rewritten files the API stored equal what
  the POC produced from the same ZIPs (quickstart.md).

### Key Entities

- **Content item** (existing row, `content_items`): gains `packBytes`, `packFileCount`, `iconBytes`, `iconSha256`, all
  optional (empty on rows created before this feature).
- **Pack** (`static/packs/<itemId>/`): the extracted files under `files/` and `manifest.json` (spec 026 pack
  manifest). Immutable per item id.
- **Icon** (`static/icons/<itemId>.png`): the language pack's PNG, immutable per item id.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of files of a valid upload are downloadable from the content store and match the size, MD5 and
  SHA-256 in the pack's manifest.
- **SC-002**: The rewritten `index.html` and JS bundle of one FTM pack and one CRWP pack equal, byte for byte, the POC's
  output for the same ZIPs.
- **SC-003**: For every refused or failed upload in the test suite, both stores hold exactly the objects they held
  before the upload, and no item row was created.
- **SC-004**: Process memory during extraction of a 200 MB ZIP stays within a fixed bound (no growth with ZIP size;
  checked once by hand, quickstart.md).
- **SC-005**: The biggest engine pack is extracted in under about 60 s on the test VM (OA-1), or a job ticket is opened.

## Assumptions

- `patchVersion` is `"2"`: the rewrites are exactly the POC's at `PACK_PATCH_VERSION = "2"`, so the same name tells a
  reader the output is equivalent.
- The extraction runs before the raw ZIP is moved into the uploads store: the local uploads driver moves (renames)
  the temporary file, so the ZIP must be read first.
- With the local driver, `Cache-Control` is accepted and not kept (the local folder is not served over HTTP, spec 027).
- The Node HTTP server's `requestTimeout` (5 minutes, the default) limits only receiving the request body, not the
  extraction; the Caddy proxy on the VM sets no response timeout. No timeout change is needed (research.md R9).
- An unknown extension is stored as `application/octet-stream`; the app reads files from disk and does not rely on the
  type.

## Out of Scope

- Backfill of existing items (CLT-205); bucket or CDN setup; the icon fallback (CLT-209); Cache-Control of
  `index.json` and language files (CLT-209).
- Changing upload kinds, slugs or validation (icons are already PNG-only); deleting old `zips/` or `icons/` objects.
- Serving `data/content` over HTTP; a background job queue; sweeping orphans of interrupted uploads.
- Pointing the parent app at the bucket manifest (CLT-210); removing the manifests hooks' code (T21).
- Showing the new row fields in the CMS (`ContentItem` response) or a public link to the pack.
