# Contract: `extractPack` and the upload API (spec 028)

## `extractPack` (`src/features/content-items/content-items.packs.ts`)

```ts
export interface ExtractPackInput {
  zipPath: string;            // the uploaded ZIP's temp file; read, never moved or modified
  itemId: string;             // ITEM_ID_PATTERN
  version: number;            // >= 1
  store: Pick<ObjectStore, 'putStream' | 'putBytes' | 'delete'>;
  concurrency?: number;       // default 16
}

export interface ExtractedPack {
  manifest: PackManifest;     // spec 026, validated
  keys: string[];             // every content key written (files + manifest), for the caller's clean-up
  durationMs: number;
}

export function extractPack(input: ExtractPackInput, deps?: { now?: () => number }): Promise<ExtractedPack>;
```

- Independent of Express (no `req`/`res`); usable from a future job.
- On failure it waits for in-flight writes, deletes the keys it wrote (never a key whose create was refused), and
  throws an `AppError` (400 / 409 / 503, research R13) whose message names the entry or path.
- Keys only from `packFilePath(itemId, path)` and `packManifestPath(itemId)`.
- Every write: `{ ifAbsent: true, cacheControl: 'public, max-age=31536000, immutable' }`.

Content-Type by lower-cased extension (fallback `application/octet-stream`):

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
- `201` / `200` (replay) body: unchanged shape `{ item, autoAddedTo, deduped }`. **`autoAddedTo` is now always `null`.**
- New failure answers (envelope `{ error: { code, message } }`):
  - `400 BAD_REQUEST`: the ZIP cannot be read or an entry is refused; the message names the entry, e.g.
    `ZIP entry "../evil.js" leaves the pack folder`, `ZIP entry "a\b.png" is not a valid pack path`,
    `ZIP entry "link" is a symbolic link`, `The ZIP holds no file`.
  - `409 CONFLICT`: `Content already exists at "static/packs/<id>/files/Img/a.png"` (or its case variant on the local
    driver).
  - `503 SERVICE_UNAVAILABLE`: `Storing pack file "<path>" failed; nothing was kept. Try again`.
- No rebuild is scheduled and no manifest changes after an upload.
- `docs/openapi.yaml`: the operation's description (auto-add sentence replaced), the `autoAddedTo` description, and the
  `409` / `503` responses.
