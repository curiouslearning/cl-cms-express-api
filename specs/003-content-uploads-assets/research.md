# Research: Content uploads and assets (003)

## R1. Multipart parsing: `busboy`, streaming to a temporary file

- **Decision**: add **`busboy`** (runtime) and `@types/busboy` (dev). It is the parser `multer` wraps, used directly
  so the file streams straight to a temporary file with a byte limit. A shared helper
  `src/shared/http/multipart.ts` (no business logic) does four things:
  - parses `multipart/form-data` into `{ fields, files }`, where each file is
    `{ field, path, size, originalName, firstBytes }`;
  - enforces limits: 200 MB for `file`, 2 MB for `icon`, 30 fields, 2 files;
  - maps overflow to 413, a non-multipart body to 415, and a malformed body to 400;
  - always deletes its temporary files after the handler runs, whether it succeeds or fails.
- **Rationale**: Express has no multipart support. The POC's `multer.memoryStorage()` buffered 200 MB per request in
  memory, which is the explicit anti-goal (MIGRATION §4, inventory "don't port").
- **Rejected**:
  - `multer` with disk storage: an extra layer, and its errors are harder to map onto our envelope.
  - A hand-written multipart parser: a security-sensitive parser for no gain.

## R2. ZIP reading: `fflate`

- **Decision**: add **`fflate`** (runtime, no dependencies, the POC's own choice). Use `unzipSync` with a `filter` that
  rejects entries before inflating once the running inflated size passes 512 MB or the count passes 20 000
  (zip-bomb guard), and skips names that escape the package. Fixture ZIPs are built with `zipSync` (fixed mtime,
  deterministic).
- **Rejected**: `yauzl`/`adm-zip` (heavier, and the POC already proved fflate on the same packages). Hand-rolled
  central-directory parsing (risky).

## R3. Object store port

- **Decision**: `src/shared/storage/object-store.ts` defines
  `ObjectStore { putFile(key, path, contentType), putBytes(key, bytes, contentType), get(key), delete(key), exists(key) }`.
  There are two implementations:
  - `createMemoryObjectStore(seed)` for tests and mock seeds;
  - `createLocalObjectStore(dir, seed)` for development: files under `dir`, a JSON sidecar for the content type, and
    seed blobs written once when missing.

  Keys are validated (`^[a-z0-9][a-z0-9/_.-]*$`, no `..`). It is registered in `Repositories` as `objects` (the
  single swap point), and `server.ts` passes `createLocalObjectStore(env.OBJECT_STORE_DIR)` as an override.
- **Rationale**: uploads stream to a temporary file, and `putFile` moves or copies it, so neither store needs the whole
  upload in memory on the HTTP path. The in-memory store reads the temporary file only because it *is* memory.

## R4. Idempotency

- **Decision**: an `UploadClaimsRepository` port in the content-items feature, with a mock:
  - `claim(key, owner, now)` returns `claimed` | `pending` | `done(itemId, fingerprint)`;
  - `complete(key, owner, itemId, fingerprint)` and `release(key, owner)`;
  - a `pending` claim older than 15 minutes may be taken over by a new owner.

  The flow in the upload route:
  1. Read `Idempotency-Key` and **claim before reading the body**. `pending` → 409 + `Retry-After: 5` at once.
  2. Parse the body (it streams to a temporary file) and compute the fingerprint `kind|engineSlug|bookSlug|langCode`.
  3. If the claim was `done`: an equal fingerprint replays 200 `{ item, autoAddedTo: null, deduped: true }`, and a
     different one answers 409. Nothing is stored either way.
  4. If `claimed`: validate, store the blobs, and create the item, then `complete`. On any failure, delete the blobs
     this attempt stored, then `release`.
- **Rationale**: claiming first means a racing retry can never write a second blob (MIGRATION §4: "claim the key
  before writing the file"). The POC created the engine row before claiming; this order fixes that.

## R5. Upload service rules (from the POC handlers)

| Kind | Requires | Creates/updates | Contributor limits |
|---|---|---|---|
| engine | reserved slug | engine row on first upload (title + urlTemplate required; userType `child`, hasCoreLevel false, orientation `portrait` by default); editors may update the given settings later | 403 if any setting is sent for an initialized engine |
| core | initialized core-level engine + reserved core slug | the book (core) row with `bookTitle \|\| bookSlug`; editors may retitle | 403 if `bookTitle` differs from the existing title |
| lang | known language, initialized engine; book reserved iff core-level | — | — |

The version is the logical item's highest version + 1. A new upload is always `development`, with
`uploadedBy = caller`. Afterwards: `onContentChange("<kind> uploaded")`, which reconciles all-development and
schedules a rebuild (spec 002 wiring); for lang uploads, `autoAdd(uploader, tile)` as well.

## R6. Auto-add to the uploader's manifest (POC `autoAddUploadedLanguagePack`)

1. Look up the target: the user's `autoAddManifest` (it may be `null`, meaning none).
2. If the target is the protected manifest, rely on the reconciliation that just ran, and report it if the tile is now
   listed there.
3. Otherwise append `{ engineSlug, bookSlug, langCode, channel: 'development', pinnedVersion: null, cacheable: true }`
   unless the tile is already present. Language manifests of another language are skipped. The append goes through a
   manifests port (`addDevelopmentEntry`) that does **not** call `onChange` (the upload already scheduled a rebuild).
4. Any failure is logged and `autoAddedTo: null` is returned.

## R7. Preview security: capability URLs + CSP sandbox

- **Decision**:
  - `POST /api/content-items/{id}/previews` (signed in) creates a preview with a 32-byte base64url token, TTL 30
    minutes, bound to `{ itemId, channel, zips }`.
  - `GET /api/previews/{token}/` and `GET /api/previews/{token}/{*path}` are **public** (the token is the capability).
  - Their responses carry `Content-Security-Policy: sandbox allow-scripts allow-pointer-lock allow-popups;
    default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; frame-ancestors 'self'`, plus
    `X-Frame-Options: SAMEORIGIN`, `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
- **Rationale**:
  - Sandboxed without `allow-same-origin`, the document gets an opaque origin. Its `fetch` calls to `/api/*` are
    cross-origin, so CORS blocks reading them, and the `SameSite=Lax` session cookie is not attached to them.
  - Its own asset requests still work, because they need only the token.
  - Games keep working: scripts run, and inline scripts and eval are common in HTML5 game builds.
- **Rejected**: the POC model (same-origin, cookie-authenticated), which hands uploaded JavaScript the previewer's
  session. A signed HMAC token was also rejected: it needs a secret (spec 004/B-LATER-2), and the in-memory registry
  is enough for one instance.

## R8. Preview extraction and caching

- **Decision**: extract in memory: `Map<path, bytes>` per ZIP-set key (`itemId.version__…`). The cache is a small LRU
  (8 sets) inside the previews feature; nothing is written to disk.
- `index.html` is the shallowest match. `rewriteHtmlRootPaths` is ported verbatim from POC `lib/htmlPatch.ts`, and so
  is `patchWebpackPublicPath`. The device-only `patchGameHtml` guard is not ported.
- MIME types come from the POC table. Unknown types are `application/octet-stream`.
- **Rationale**: the inventory flags instance-local disk caches as unsuitable for Cloud Run. An in-memory LRU is
  bounded and disposable, and the real store (B-LATER-4) can replace it behind the same service.

## R9. Seed content

- **Decision**: `content-items.blobs.ts` (fixtures) builds a deterministic ZIP for every seeded item with fflate:
  - engine ZIPs hold `index.html` (root-relative `/game.js` + `/style.css`, to exercise the rewrite) and a `game.js`
    that reads `cr_lang`/`cr_book` from the query and renders the JSON files of the book and language tiers;
  - core ZIPs hold `content/<book>/book.json`;
  - lang ZIPs hold `content/<book or "_">/<lang>/strings.json`.

  A 32×32 solid-colour PNG (built with `zlib.deflateSync` + `zlib.crc32`, one colour per language) is the icon of every
  lang item. The engine fixtures' URL templates already produce `cr_lang`/`cr_book` queries.
- **Rationale**: every seeded pack previews and shows *which* tiers it was built from, which makes manual QA (US5)
  meaningful without real game builds in the repo.

## R10. Contract test wildcards

- **Decision**: the contract test maps Express 5 named wildcards `*path` to `{path}`. The OpenAPI parameter `path`
  documents that it may contain `/`.
