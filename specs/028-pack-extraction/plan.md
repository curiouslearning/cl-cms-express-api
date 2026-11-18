# Implementation Plan: Extract packs and store icons in the public content bucket at upload

**Branch**: `feature/CLT-204-pack-extraction` | **Date**: 2026-11-18 | **Spec**: [spec.md](spec.md) | **Jira**:
[CLT-204](https://curiouslearning.atlassian.net/browse/CLT-204)

## Summary

At upload, the API reads the ZIP's entries from its temp file one by one (new dependency `yauzl`), checks them all
first (zip-slip, symlinks, spec 026 path rule, clutter), then streams each file into the public content store
(`contentObjects`) at `static/packs/<itemId>/files/<path>` with up to 16 writes at once, hashing MD5 and SHA-256 on the
way and applying the POC's two rewrites (entry `index.html`, webpack `publicPath`). It writes the validated
`manifest.json` last and, for a language icon, `static/icons/<itemId>.png`. Every write is create-only with an immutable
Cache-Control. A failure deletes exactly what the upload wrote. The row records pack bytes, file count, icon size and
SHA-256 (new nullable columns). Upload stops calling the manifests hooks.

Built on the defaults of spec "Needs Miguel": A `indexRel: ""` allowed by the 026 schema; B 0-byte files skipped; C no
extracted-size limit.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js >= 22, ES modules
**Primary Dependencies**: Express 5, Zod 4, Drizzle, `@google-cloud/storage` 8.3.0, Ajv (spec 026 validator); **new**:
`yauzl` 3.4.0 (runtime), `@types/yauzl` 3.4.0 (dev) — research R6
**Storage**: Postgres (`content_items` + 4 nullable columns); object stores: uploads (private, unchanged keys) and
content (public, `contentObjects`: GCS `cl-cms-test-content` on test, `data/content` locally, memory in tests)
**Testing**: Jest + jest-cucumber Gherkin; ZIP fixtures built in tests with `fflate` `zipSync` (already a dependency;
supports per-file `os`/`attrs` for the symlink case); GCS through the existing fake bucket; no network
**Target Platform**: the test VM (Docker, Caddy in front); developer WSL
**Project Type**: web service (REST API)
**Performance Goals**: biggest engine pack extracted in under ~60 s on the test VM (OA-1)
**Constraints**: memory flat regardless of ZIP size (200 MB limit); nothing extracted to local disk; <= 16 concurrent
writes; create-only writes; no change to the uploads store's key rule
**Scale/Scope**: packs of a few files (lang) to thousands of files (engines)

## Constitution Check

- **I. Feature-Driven**: extraction lives in `src/features/content-items/` (new modules `content-items.packs.ts`,
  `content-items.pack-rewrites.ts`, `content-items.pack-entries.ts`); it imports `@/features/v2-format` only through
  its `index.ts`. Generic pieces (store options, `putStream`, ZIP reader adapter) are in `src/shared/storage` and
  `src/shared/zip` with no feature logic; the content key rule is passed in from the composition roots
  (`src/server.ts`, `src/shared/data/repositories.ts`). PASS.
- **II. Strict types**: new columns flow through `$inferSelect`; `PackManifest` comes from v2-format; no `any`; the
  yauzl adapter narrows its callback values. PASS.
- **III. BDD/test-first**: every task lists its Red scenarios (service features with fakes, API features through
  supertest, repository contract for the new columns on mock and Postgres). Deterministic: fixture ZIPs are built in
  memory with fixed mtimes; time through an injected clock. PASS.
- **IV. Validated boundaries & errors**: ZIP content is external input, checked before use; failures are `AppError`s
  (400/409/503) with messages that name the entry but no internals. PASS.
- **V. Persistence**: one generated migration with its guarded down, expand-only; repositories unchanged apart from
  the row type. `yauzl` is pure JavaScript (no native build). PASS.
- **VI. Green build**: each task leaves typecheck, lint, `test:coverage` green. PASS.
- **VII. Simplicity**: one new runtime dependency, justified in Complexity Tracking; no queue; a small promise pool, no
  library. PASS with one tracked item.
- **VIII. Atomic commits**: 9 tasks, each green and revertable on its own (tasks.md "Commit independence"). PASS.

Post-design re-check: unchanged, PASS.

## Design

### Object stores (`src/shared/storage/`) — contracts/object-store.md

`PutOptions { cacheControl?, ifAbsent? }` on all puts; new `putStream`; `ObjectExistsError`; per-store `assertKey`
option (default unchanged); local driver: `wx` creates, partial-file removal, case-variant refusal; GCS: precondition
`ifGenerationMatch: 0` → 412 → `ObjectExistsError`, `metadata.cacheControl`. `assertContentKey` in v2-format,
wired into the content store in `server.ts` and both repository factories.

### ZIP reader (`src/shared/zip/zip-reader.ts`) — research R6

`openZip(path)` over `yauzl.open(path, { lazyEntries: true, autoClose: false, strictFileNames: true,
validateEntrySizes: true, decodeStrings: true })`. `entries()` returns
`{ name, compressedSize, uncompressedSize, isEncrypted, isSymlink, raw }[]`; `openEntry(entry)` → `Readable`; `close()`.
yauzl's name errors become `ZipEntryError(name, reason)`.

### Pack extraction (`src/features/content-items/`) — contracts/extract-pack.md

- `content-items.pack-entries.ts`: classify entries (data-model.md table), content types, the immutable Cache-Control
  constant.
- `content-items.pack-rewrites.ts`: POC port (`PACK_PATCH_VERSION = '2'`, `rewriteHtmlRootPaths`, `findIndexHtml`,
  `isPublicPathCandidate`, `patchWebpackPublicPath`) — research R8.
- `content-items.packs.ts`: `extractPack(...)`: open, classify all, find `indexRel`, write with a 16-slot pool
  (streamed through a hashing pass-through, or buffered + rewritten for the index and JS candidates), compare the
  store checksum, build and validate the manifest (`createV2Validator().packManifest`), write it last; clean up on
  failure after in-flight writes settle.

### Upload service (`content-items.uploads.ts`) — research R10, R14

New deps `contentObjects`, `logger`; removed `onContentChange`, `autoAdd`. Order: checks → id → fence → version →
fence → `extractPack` → content icon (`putBytes`, hashed) → private ZIP → private icon → fence → apply → insert with
the four new fields → log `pack extracted`. Clean-up deletes the recorded keys in both stores. `autoAddedTo: null`.

### Wiring

`contentItemsModule` takes `contentObjects` (and drops `autoAdd`); `src/app.ts` passes `repos.contentObjects` and
`logger`, removes the auto-add closure.

### Migration

`0023_content_item_pack_stats` (generated), down with four column guards; `docs/migrations.md` row — research R15.

## Rollout and back-out

- Deploy: migrate (expand-only) then the new image; the previous image ignores the new columns.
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
src/shared/zip/zip-reader.ts                  # yauzl adapter (new)
src/features/v2-format/v2-format.paths.ts     # assertContentKey (new export); schema indexRel "" (Needs Miguel A)
src/features/content-items/content-items.pack-entries.ts   # new
src/features/content-items/content-items.pack-rewrites.ts  # new
src/features/content-items/content-items.packs.ts          # new: extractPack
src/features/content-items/content-items.uploads.ts        # flow, deps
src/features/content-items/content-items.schema.ts         # 4 columns
src/features/content-items/index.ts, src/app.ts, src/server.ts, src/shared/data/repositories.ts
drizzle/0023_content_item_pack_stats.sql, drizzle/down/0023_content_item_pack_stats.sql, docs/migrations.md
docs/openapi.yaml
```

**Structure Decision**: existing feature `content-items` plus shared infrastructure; no new feature folder.

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| New runtime dependency `yauzl` | Streams single entries from the ZIP file on disk, with central-directory metadata (symlinks, sizes) — AC5, AC13 | `fflate` (present) is in-memory (`unzipSync`) or front-to-back local-header streaming without external attributes or random access |
| Amending the spec 026 schema (`indexRel` may be `""`) | Packs without `index.html` must pass the validator (AC3) | Refusing such packs blocks language uploads (Needs Miguel A) |
