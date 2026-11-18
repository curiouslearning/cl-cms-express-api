# Implementation Plan: Extract packs and store icons in the public content bucket at upload

**Branch**: `feature/CLT-204-pack-extraction` | **Date**: 2026-11-18 (review fixes 2026-11-18) | **Spec**: [spec.md](spec.md)
| **Jira**: [CLT-204](https://curiouslearning.atlassian.net/browse/CLT-204)

## Summary

At upload, the API reads the ZIP's entries from its temp file (new dependency `yauzl`), classifies them all first
(zip-slip, symlinks, spec 026 path rule, lengths, clutter, case clash, size and count limits), then streams each file
into the public content store (`contentObjects`) at `static/packs/<itemId>/files/<path>` with up to 16 writes at once,
checking CRC32 and hashing MD5 and SHA-256 on the way and applying the POC's two rewrites (entry `index.html`, webpack
`publicPath`). It writes the validated `manifest.json` last and, for a language icon, `static/icons/<itemId>.png`.
Every write is create-only with an immutable Cache-Control. A failure, or a server shutdown, deletes what the upload
wrote (manifest first). The row records pack bytes, file count, icon size and SHA-256 (new nullable columns). Upload
stops calling the manifests hooks.

Built on Miguel's confirmed decisions (2026-11-18): A empty `indexRel` allowed; B 0-byte files skipped; C limits 2000
files / 300 MiB (env settings); D case clashes refused on every store.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js >= 22, ES modules
**Primary Dependencies**: Express 5, Zod 4, Drizzle, `@google-cloud/storage` 8.3.0, Ajv (spec 026 validator); **new**:
`yauzl` 3.4.0 (runtime), `@types/yauzl` 3.4.0 (dev) — research R6
**Storage**: Postgres (`content_items` + 4 nullable columns); object stores: uploads (private, unchanged keys) and
content (public, `contentObjects`: GCS `cl-cms-test-content` on test, `data/content` locally, memory in tests)
**Testing**: Jest + jest-cucumber Gherkin; ZIP fixtures built in tests with `fflate` `zipSync` (already a dependency);
GCS through the existing fake bucket; no network
**Target Platform**: the test VM (Docker, Caddy in front); developer WSL
**Project Type**: web service (REST API)
**Performance Goals**: biggest engine pack extracted in under ~60 s on the test VM (OA-1)
**Constraints**: RSS growth < 50 MB while extracting a 200 MB ZIP (SC-004); nothing extracted to local disk; <= 16
concurrent writes (<= 2 buffered rewrites); <= 2 extractions per process; create-only writes; uploads store key rule
unchanged
**Scale/Scope**: packs of a few files (lang) to thousands of files (engines); limits 2000 files / 300 MiB (raised by setting when a real pack needs it)

## Constitution Check

- **I. Feature-Driven**: extraction lives in `src/features/content-items/` (new modules `content-items.packs.ts`,
  `content-items.pack-rewrites.ts`, `content-items.pack-entries.ts`); it imports `@/features/v2-format` only through
  its `index.ts`. Generic pieces (store options, `putStream`, ZIP reader adapter) are in `src/shared/storage` and
  `src/shared/zip` with no feature logic; the content key rule is passed in from the composition roots. PASS.
- **II. Strict types**: new columns flow through `$inferSelect`; `PackManifest` comes from v2-format; no `any`; the
  yauzl adapter narrows its callback values. New settings in the Zod env schema. PASS.
- **III. BDD/test-first**: every task lists its Red scenarios. Deterministic: fixture ZIPs built in memory with fixed
  mtimes; time through an injected clock; concurrency measured with gated fake stores. PASS.
- **IV. Validated boundaries & errors**: ZIP content is external input, checked before use; `extractPack` throws domain
  errors, mapped to `AppError`s (400/409/503) in the upload service, with editor-readable messages and no internals.
  PASS.
- **V. Persistence**: one generated migration with its guarded down, expand-only. `yauzl` is pure JavaScript. PASS.
- **VI. Green build**: each task leaves typecheck, lint, `test:coverage` green. PASS.
- **VII. Simplicity & explicit dependencies**: one new runtime dependency (Complexity Tracking); no queue; small promise
  pools, no library. The 2-extraction semaphore is created in `contentItemsModule` and injected, **not** module-level
  state (the review asked for a module-level semaphore; VII forbids module-level mutable state). The shutdown signal is
  passed explicitly from `server.ts`. PASS.
- **VIII. Atomic commits**: 12 tasks, each green and revertable on its own (tasks.md "Commit independence"). PASS.

Post-design re-check: unchanged, PASS.

## Design

### Object stores (`src/shared/storage/`) — contracts/object-store.md

`PutOptions { cacheControl?, ifAbsent? }` on `putBytes` and the new `putStream` (not `putFile`); `ObjectExistsError`;
per-store `assertKey` option (default unchanged); local driver: `wx` creates for file and sidecar, partial-file
removal; GCS: precondition `ifGenerationMatch: 0` → 412 → `ObjectExistsError`, `metadata.cacheControl`.
`assertContentKey` in v2-format (pattern + 1024-byte limit), wired into the content store in `server.ts` and both
repository factories.

### ZIP reader (`src/shared/zip/zip-reader.ts`) — research R6

`openZip(path)` over `yauzl.open(path, { lazyEntries: true, autoClose: false, strictFileNames: true,
validateEntrySizes: true, decodeStrings: true })`. `entries()` returns
`{ name, uncompressedSize, crc32, isEncrypted, isSymlink }[]`; `openEntry(entry)` → `Readable` with a CRC32 check;
`close()`. yauzl's whole-archive name errors (`\`, absolute, `..`) become `ZipEntryError(name, reason)`; others
`ZipReadError`.

### Pack extraction (`src/features/content-items/`) — contracts/extract-pack.md

- `content-items.pack-entries.ts`: classification (data-model.md table, in that order), case clash (NFC + lower case),
  length limits, size and count limits, content types, the Cache-Control constant, editor messages.
- `content-items.pack-rewrites.ts`: POC port (`PACK_PATCH_VERSION = '2'`, `rewriteHtmlRootPaths`, `findIndexHtml`,
  `isPublicPathCandidate`, `patchWebpackPublicPath`) — research R8.
- `content-items.packs.ts`: `extractPack(...)` (open → classify → `indexRel` → 16-slot pool of writes, ≤ 2 buffered
  rewrites, keys recorded before each write, checksum compare → manifest validated and written last → `finally`
  close; on failure/abort: wait, delete manifest first, then the rest through the pool, log failed deletes, throw a
  domain error) and `storePackIcon(...)`.

### Upload service (`content-items.uploads.ts`) — research R10, R13, R14, R18

New deps `contentObjects`, `logger`, `extractionTurns` (semaphore), `packLimits`, `shutdownSignal?`; removed
`onContentChange`, `autoAdd`. Order: checks → id → fence → version → wait for a turn → fence → `extractPack` →
`storePackIcon` → private ZIP → private icon → fence → apply → insert with the four new fields → log `pack extracted`.
Domain errors mapped to 400/409/503. Clean-up (both stores) as in research R10. `autoAddedTo: null`.

### Wiring and configuration

- `contentItemsModule` takes `contentObjects`, `packLimits`, `shutdownSignal` (drops `autoAdd`) and creates the
  2-permit semaphore.
- `src/app.ts`: passes `repos.contentObjects`, `logger`, the limits and the signal from `AppDeps`; removes the auto-add
  closure.
- `src/config/env.ts`: `PACK_MAX_FILES` (default 2000), `PACK_MAX_BYTES` (default 314572800, 300 MiB) → `app-options.ts`
  (`packLimits`); `.env.example`, `env.README.md` (the env-docs test requires it).
- `src/server.ts`: one `AbortController`; `drain` calls `abort()`; its signal goes to `createApp`.

### Migration

`0023_content_item_pack_stats` (generated), down with four column guards; `docs/migrations.md` row — research R19.

## Rollout and back-out

- Deploy: migrate (expand-only) then the new image; the previous image ignores the new columns.
- **Order with other tickets**: T004 (empty `indexRel`) changes CLT-202's shipped schema; it must be merged before
  CLT-210 copies spec 026 into the app.
- Back-out: previous image; the columns may stay (nullable). Objects written to the content bucket stay (immutable,
  unreferenced until CLT-209).
- Each task commit can be reverted alone, newest first (constitution VIII).

## Project Structure

### Documentation (this feature)

```text
specs/028-pack-extraction/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/object-store.md, contracts/extract-pack.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
src/shared/storage/object-store.ts            # PutOptions, putStream, ObjectExistsError, key rule option, memory+local
src/shared/storage/gcs-object-store.ts        # precondition, cacheControl, putStream
src/shared/storage/object-store-config.ts     # assertKey pass-through
src/shared/zip/zip-reader.ts                  # yauzl adapter + CRC32 (new)
src/features/v2-format/v2-format.paths.ts     # assertContentKey (new export)
src/features/v2-format/schema/pack-manifest.schema.json  # indexRel may be "" (decision A)
src/features/content-items/content-items.pack-entries.ts   # new
src/features/content-items/content-items.pack-rewrites.ts  # new
src/features/content-items/content-items.packs.ts          # new: extractPack, storePackIcon
src/features/content-items/content-items.uploads.ts        # flow, deps
src/features/content-items/content-items.schema.ts         # 4 columns
src/features/content-items/index.ts, src/app.ts, src/server.ts, src/shared/data/repositories.ts
src/config/env.ts, src/config/app-options.ts, .env.example, env.README.md
drizzle/0023_content_item_pack_stats.sql, drizzle/down/0023_content_item_pack_stats.sql, docs/migrations.md
docs/openapi.yaml
```

**Structure Decision**: existing feature `content-items` plus shared infrastructure; no new feature folder.

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| New runtime dependency `yauzl` | Streams single entries from the ZIP file on disk, with central-directory metadata (symlinks, sizes) — AC5, AC13 | `fflate` (present) is in-memory (`unzipSync`) or front-to-back local-header streaming without external attributes or random access |
| Amending the spec 026 schema (`indexRel` may be `""`) | Packs without `index.html` must pass the validator (AC3) | Refusing such packs blocks language uploads (decision A) |
| Case clash refused on every store (wider than AC7) | iOS/Windows device storage is usually case-insensitive | Local-only check lets broken packs reach devices (decision D) |
