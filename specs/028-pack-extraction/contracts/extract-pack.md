# Contract: `extractPack`, `storePackIcon` and the upload API (spec 028)

## `extractPack` (`src/features/content-items/content-items.packs.ts`)

```ts
export interface PackLimits { maxFiles: number; maxBytes: number } // defaults 2000 and 314572800 (300 MiB)

export interface ExtractPackInput {
  zipPath: string;            // the uploaded ZIP's temp file; read, never moved or modified
  itemId: string;             // ITEM_ID_PATTERN
  version: number;            // >= 1
  store: Pick<ObjectStore, 'putStream' | 'putBytes' | 'delete'>;
  limits: PackLimits;
  signal?: AbortSignal;       // shutdown only; never the client connection
  concurrency?: number;       // write slots, default 16 (also used for clean-up deletes)
  rewriteConcurrency?: number;// buffered rewrite candidates at once, default 2
}

export interface ExtractedPack {
  manifest: PackManifest;     // spec 026, validated
  keys: string[];             // every content key written (files + manifest), for the caller's clean-up
  skippedEmpty: string[];     // 0-byte entries skipped (decision B)
  durationMs: number;
}

export function extractPack(
  input: ExtractPackInput,
  deps?: { now?: () => number; logger?: Pick<Logger, 'warn' | 'debug'> },
): Promise<ExtractedPack>;
```

- Independent of Express (no `req`/`res`, no `AppError`): usable from a future job (research R17).
- Opens the ZIP with the adapter (`autoClose: false`) and **closes it in `finally`**, whatever happens.
- Records each key before its write starts. On failure or abort: waits for in-flight writes, deletes `manifest.json`
  first (awaited), then the other attempted keys except those refused with `ObjectExistsError`, through the same
  16-slot pool; logs (`warn`) every key whose delete failed; then throws.
- Throws domain errors only:
  - `PackEntryError` (message for editors, research R15): unreadable or damaged ZIP, refused entry, case clash, limits,
    no file;
  - `PackConflictError`: an object already exists at a key;
  - `PackStoreError`: a write failed, a checksum mismatch, or the manifest failed the spec 026 validator;
  - `PackAbortedError`: `signal` aborted.
- Keys only from `packFilePath(itemId, path)` and `packManifestPath(itemId)`.
- Every write: `{ ifAbsent: true, cacheControl: 'public, max-age=31536000, immutable' }`.

## `storePackIcon` (same file)

```ts
export function storePackIcon(input: {
  iconPath: string;           // the uploaded PNG's temp file (<= 2 MB); read, never moved
  itemId: string;
  store: Pick<ObjectStore, 'putBytes' | 'delete'>;
}): Promise<{ key: string; size: number; sha256: string }>;
```

- Reads the file, hashes it (SHA-256, lowercase hex), `putBytes(iconPath(itemId), bytes, 'image/png', { ifAbsent: true,
  cacheControl })`, checks the returned checksum. Same domain errors (`PackConflictError`, `PackStoreError`). The caller
  records the key before calling and owns its clean-up. Reused by CLT-205 (backfill).

## Content-Type by lower-cased extension (fallback `application/octet-stream`)

| Extension | Type |
| --- | --- |
| html, htm | text/html; charset=utf-8 |
| js, mjs | text/javascript; charset=utf-8 |
| css | text/css; charset=utf-8 |
| json, map | application/json |
| txt | text/plain; charset=utf-8 |
| png / jpg, jpeg / webp / gif / svg / ico | image/png / image/jpeg / image/webp / image/gif / image/svg+xml / image/x-icon |
| mp3 / ogg / wav / m4a / webm | audio/mpeg / audio/ogg / audio/wav / audio/mp4 / audio/webm |
| mp4 | video/mp4 |
| wasm | application/wasm |
| riv | application/octet-stream (no registered type; Rive files are binary) |
| woff / woff2 / ttf / otf | font/woff / font/woff2 / font/ttf / font/otf |
| xml | application/xml |

## `POST /api/content-items` (HTTP contract, for `cl-cms-app`)

- Request: unchanged (multipart `file`, optional `icon`, fields, optional `Idempotency-Key`).
- `201` / `200` (replay) body: unchanged shape `{ item, autoAddedTo, deduped }`. **`autoAddedTo` is now always `null`**
  (the CMS frontend already ignores it).
- New failure answers (envelope `{ error: { code, message } }`, messages short for the 2.6 s toast, no internal keys or
  ids; full list research R15):
  - `400 BAD_REQUEST` (`PackEntryError`): e.g. `ZIP entry "a\b.png": file names can't contain \ ? # or control
    characters.`, `Two files differ only by upper/lower case: "Img/A.png" and "img/a.png". Rename one and upload
    again.`, `The ZIP has 2 450 files; the limit is 2 000 (setting PACK_MAX_FILES).`
  - `409 CONFLICT` (`PackConflictError`): `This upload's files already exist in the content store. Upload again.`
  - `503 SERVICE_UNAVAILABLE` (`PackStoreError`, `PackAbortedError`): `Could not store "img/a.png" from the ZIP. Nothing
    was kept; try again.` / `The server is restarting. Upload again in a minute.`
- No rebuild is scheduled and no manifest changes after an upload.
- An upload may wait for a free extraction turn (at most 2 per API process) before it runs; it is not refused.
- `docs/openapi.yaml`: the operation's description (auto-add sentence replaced), the `autoAddedTo` description, and the
  `409` / `503` responses.
