# Feature Specification: Content uploads and assets

**Feature Branch**: `003-content-uploads-assets`

**Created**: 2026-10-02

**Status**: Draft

**Input**: User description (MIGRATION.md §4, orchestrator brief): "Multipart uploads for engine / core / language pack
plus icon behind an `ObjectStore` interface (in-memory/local-FS mock), with a 200 MB limit streamed to disk (not
buffered in memory), idempotency keys (claim the key before writing the file), contributor restrictions, adding the
upload to the uploader's manifest, and slug-reservation rules. Icon serving and the admin preview (info + the entry +
assets, with named Express 5 wildcards) from mock packs. Map the 5 SPA methods still pending (`iconUrl`,
`previewInfo`, the 3 uploads). Seed the mocks so every SPA screen shows data in a manual test, one account per role."

## Context

Spec 002 published the contract (`docs/openapi.yaml`) without uploads, icons or preview. This spec adds them, ported
from the POC rules in `docs/poc-cms-inventory.md` and `Curious-Learning-Deploy/server/routes.ts` /
`previewStore.ts`. Paths follow the REST contract, not the POC (`/api/content/core|book|lang`,
`/api/content/icon/:id`, `/api/preview/:id/*`). Everything stays on mocks (D2): the object store is in-memory (tests) or
a local directory (development).

Terms: a **content item** is one uploaded ZIP version. Its kind is `engine` (the shared runtime; the POC called its
upload "core"), `core` (a book of a three-tier engine; the POC's "book") or `lang` (a language pack, optionally with an
icon). A **tile** is one playable engine/book/language combination.

## Clarifications

### Session 2026-10-02

Settled by the implementing agent from the POC code, the inventory and the SPA contract, as the orchestrator delegated.

- Q: One upload endpoint or three? → A: One, `POST /api/content-items` (multipart), with a `kind` field
  (`engine` | `core` | `lang`). Uploading creates a content item, so it belongs on that collection. The SPA's three
  upload methods map to it one to one by `kind`.
- Q: Where does the idempotency key travel? → A: In the `Idempotency-Key` request header (IETF
  draft-ietf-httpapi-idempotency-key-header), so it can be claimed **before** the body is read or any file is
  stored. A replay of a completed key answers 200 with the original result. A key that is still being processed
  answers 409 with `Retry-After`. A key reused for a different upload (another kind or target) answers 409.
- Q: How is uploaded game code kept from acting as the person previewing it? → A: Previews are served from an
  unguessable, short-lived capability URL (`/api/previews/{token}/…`) with a sandboxing CSP (`sandbox allow-scripts`,
  no `allow-same-origin`). Preview scripts run in an opaque origin, never receive the session cookie and cannot read
  API responses. The POC served previews same-origin with the viewer's session, which let any uploader's JavaScript
  call admin endpoints as the admin who previewed it.
- Q: Which channel do preview assets come from? → A: The one chosen when the preview was created. It is bound to the
  token, so the entry and every asset come from the same ZIP set. The POC re-read `?channel=` on every asset request
  and fell back to development, so a production preview could mix in development assets.
- Q: Are icons public? → A: No. Icons need a signed-in caller (cookie or bearer); the inventory's `<img>` tags send
  the session cookie on the same origin (D4). The POC's unauthenticated reads of development content by id are on
  the security gap list.
- Q: What happens when a language upload's auto-add target is a language manifest of another language? → A: The entry
  is not added (`autoAddedTo: null`), because a language manifest may only list its own language (spec 002 rule). The
  upload still succeeds.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Upload a language pack with its icon (Priority: P1) 🎯 MVP

A contributor (or editor) uploads a new language pack ZIP for an initialized engine (and, for three-tier engines, a
reserved book), with an optional PNG icon. It appears in the inventory as a new development version and is added to
the uploader's auto-add manifest.

**Why this priority**: language packs are by far the most frequent upload and the contributor's main job.

**Independent Test**: upload a lang ZIP + icon as the contributor, then find it in the inventory as the next
development version with `hasIcon: true`, and in the contributor's auto-add manifest.

**Acceptance Scenarios**:

1. **Given** an initialized two-tier engine and a known language, **When** a contributor uploads a lang ZIP, **Then**
   the answer is 201 with the new item (kind `lang`, status `development`, version = previous highest version for
   that engine/book/language + 1, `uploadedBy` = the uploader) and a `Location` header.
2. **Given** an icon PNG in the upload, **When** it is stored, **Then** the item has `hasIcon: true` and its icon can
   be fetched.
3. **Given** the uploader's auto-add manifest is an `other` manifest or a language manifest of the same language,
   **When** the upload succeeds, **Then** a development entry for the tile is added to it (unless already present),
   and the response names it in `autoAddedTo`.
4. **Given** the uploader's auto-add manifest is the protected all-development manifest, **When** the upload
   succeeds, **Then** reconciliation lists the tile there and `autoAddedTo` names that manifest.
5. **Given** an unknown language code, **When** the upload is sent, **Then** the answer is 400 and nothing is stored.
6. **Given** a three-tier engine, **When** the upload has no book, or a book that is not reserved, **Then** the answer
   is 400; **given** a two-tier engine and a book, **Then** 400.
7. **Given** an engine that is reserved but not initialized, **When** a lang pack is uploaded, **Then** 400.

---

### User Story 2 - Upload an engine runtime and a book (Priority: P1)

An editor initializes a reserved engine slug by uploading its first engine ZIP with the engine's settings (title, URL
template, user type, core level, orientation), later uploads new engine versions, and uploads book (core) ZIPs for
three-tier engines. A contributor may upload new versions but cannot change engine settings or a book's title.

**Why this priority**: nothing can be uploaded for an engine until its runtime exists.

**Independent Test**: reserve a slug, upload an engine ZIP with settings, and see the slug become initialized with
those settings and a development engine item at version 1.

**Acceptance Scenarios**:

1. **Given** a reserved, uninitialized engine slug, **When** an editor uploads an engine ZIP with title and URL
   template, **Then** the engine is created with those settings (user type defaults to `child`, core level to false,
   orientation to `portrait`) and the item is version 1 in development.
2. **Given** a reserved, uninitialized slug, **When** the upload lacks a title or URL template, **Then** 400.
3. **Given** an unreserved slug, **When** anything is uploaded for it, **Then** 400 "reserve it before uploading".
4. **Given** an initialized engine, **When** a contributor uploads a new version with any engine setting, **Then**
   403; **without** settings, **Then** 201.
5. **Given** an initialized engine, **When** an editor uploads with settings, **Then** the given settings replace the
   old ones and the others are kept.
6. **Given** a reserved book slug of an initialized core-level engine, **When** a book ZIP is uploaded with a title,
   **Then** the book exists with that title (default: the slug) and a development core item is created.
7. **Given** an existing book, **When** a contributor uploads a new version with a different title, **Then** 403; an
   editor may change the title.

---

### User Story 3 - Uploads survive retries and limits (Priority: P1)

A client on a flaky connection retries an upload with the same idempotency key. The CMS never creates a duplicate or
an orphaned file. Oversized or malformed uploads are refused without storing anything.

**Why this priority**: duplicate versions and orphaned blobs were a real POC problem, and 200 MB uploads must not
exhaust server memory.

**Independent Test**: send the same upload twice with one key and get the same item back with `deduped: true`;
send a 201 MB file and get 413 with nothing stored.

**Acceptance Scenarios**:

1. **Given** a completed upload with key K, **When** the same upload is sent again with K, **Then** the answer is 200
   with the original item, `deduped: true`, and no new version or file.
2. **Given** an upload with key K that is still being processed, **When** another request uses K, **Then** 409 with a
   `Retry-After` header.
3. **Given** key K was used for one upload, **When** it is reused for a different kind or target, **Then** 409.
4. **Given** an upload with key K that fails validation, **When** it is retried with K and valid input, **Then** it is
   processed normally (the failed attempt released the key).
5. **Given** a file over 200 MB, **When** it is uploaded, **Then** 413 `PAYLOAD_TOO_LARGE`, and no item or stored
   object is created.
6. **Given** a file that is not a ZIP, or an icon that is not a PNG (≤ 2 MB), **When** it is uploaded, **Then** 400.
7. **Given** a request that is not `multipart/form-data`, **When** it is sent to the upload endpoint, **Then** 415.

---

### User Story 4 - See icons and preview a language pack (Priority: P2)

An editor sees each language pack's icon in the inventory and opens an in-browser preview of a language pack on the
development or production channel. The game runs from the extracted engine + book + language ZIPs, in the engine's
orientation.

**Why this priority**: preview is how editors vet content before promoting it.

**Independent Test**: create a preview for a seeded lang item, load its entry URL and one asset, and confirm the
engine, book and language files are all served.

**Acceptance Scenarios**:

1. **Given** a lang item with an icon, **When** a signed-in caller fetches its icon, **Then** it gets the PNG
   (`image/png`); without an icon, **Then** 404; anonymous, **Then** 401.
2. **Given** a lang item, **When** a signed-in caller creates a preview (channel `development` by default, or
   `production`), **Then** the answer is 201 with title, engine title, book, language, channel, orientation, the
   query string the game needs (from the engine's URL template), the ZIP set (name and size per tier), an expiry, and
   an entry URL.
3. **Given** a preview, **When** its entry URL is loaded, **Then** the game's `index.html` is served with root-relative
   `src`/`href`/`action` paths rewritten to relative ones and a sandboxing CSP; **when** an asset path is loaded,
   **Then** the file from the last ZIP that contains it (engine → book → language) is served with its MIME type.
4. **Given** a preview URL without the trailing slash, **When** it is loaded, **Then** it redirects (302) to the
   trailing-slash form so relative assets resolve.
5. **Given** an item that is not a language pack, **When** a preview is requested, **Then** 400; **given** a missing
   engine or book tier on the channel, **Then** 409 naming the missing tier.
6. **Given** an unknown or expired preview token, or an asset path outside the package (`..`), **When** it is
   requested, **Then** 404.

---

### User Story 5 - A seeded CMS for manual testing (Priority: P2)

A tester runs the API with mock data and signs in as each role. Every SPA screen (inventory with icons, uploads,
slugs, languages, manifests incl. all-development, publishing, tokens, users) shows meaningful data, and every seeded
language pack can be previewed.

**Why this priority**: the second-pass manual test needs data on every screen.

**Independent Test**: start the server, sign in as each role, and confirm that every seeded lang item's preview loads
and every seeded icon is served.

**Acceptance Scenarios**:

1. **Given** the mock data, **When** each seeded content item is looked up in the object store, **Then** a valid ZIP
   exists for it, and a PNG exists for every item with an icon.
2. **Given** each seeded language pack, **When** it is previewed on the channel where all its tiers exist, **Then** the
   entry page loads and shows the engine, book and language it was built from.
3. **Given** one test account per role (admin, user, contributor), **When** each signs in, **Then** they get their
   role (accounts are listed in the quickstart).

### Edge Cases

- Fields arrive after the file in the multipart body: validation happens after the body is parsed. The file sits in a
  temporary file until then and is deleted if validation fails.
- The client disconnects mid-upload: the temporary file is deleted and the idempotency claim is released.
- A ZIP whose entries try to escape the package (`../`, absolute paths): those entries are ignored when previewing.
- A ZIP that inflates to more than 512 MB or holds more than 20 000 files: the preview is refused with 409.
- Uploading a lang pack when the uploader is not on the allowlist cannot happen (all upload callers are signed in);
  a bearer token's owner is the uploader.
- Superseded clean-up removes the stored ZIPs and icons of the deleted versions too.
- Two uploads for the same tile in parallel get consecutive versions (the mock serialises version allocation).

## Requirements *(mandatory)*

### Functional Requirements

**Uploads**

- **FR-001**: The system MUST accept uploads at `POST /api/content-items` as `multipart/form-data`, with a required
  `file` and `kind` (`engine` | `core` | `lang`), `engineSlug`, and kind-specific fields (`bookSlug`, `langCode`,
  `versionNotes`, engine settings, `bookTitle`, `icon`), from any signed-in role (session or bearer).
- **FR-002**: Uploaded files MUST be streamed to temporary storage with a 200 MB limit and never held in memory whole;
  over the limit → 413, not multipart → 415, not a ZIP (magic bytes) → 400, icon not a PNG or over 2 MB → 400.
- **FR-003**: Every upload MUST land in `development` as the next version of its logical item and record the uploader.
- **FR-004**: Uploads MUST follow the reservation rules: the engine slug is reserved; lang and core uploads need an
  initialized engine; core-level engines need a reserved book slug for core and lang uploads; two-tier engines refuse
  a book.
- **FR-005**: The first engine upload MUST create the engine from its settings (title and URL template required).
  Later engine uploads by editors update the given settings; contributors MUST get 403 when they send any engine
  setting for an initialized engine or a different title for an existing book.
- **FR-006**: Language uploads MUST name a known language; an icon (optional) is stored with the item.
- **FR-007**: After a successful upload the system MUST reconcile the all-development manifest and schedule a rebuild.
  After a language upload it MUST also add the tile to the uploader's auto-add manifest (the rules in User Story 1).
  Failing to auto-add MUST NOT fail the upload.
- **FR-008**: The response MUST be `{ item, autoAddedTo, deduped }`: 201 + `Location` for a new item, 200 for an
  idempotent replay.
- **FR-009**: An `Idempotency-Key` header (1–200 visible ASCII characters) MUST be claimed before the body is read.
  Its outcomes are described in User Story 3. A failed attempt MUST release its claim and delete anything it stored.

**Object storage**

- **FR-010**: All blobs (ZIPs, icons) MUST go through an `ObjectStore` port with in-memory and local-directory mock
  implementations, selectable without code changes, so real buckets (B-LATER-3) can replace them.
- **FR-011**: Superseded clean-up MUST also delete the stored objects of the deleted versions (best effort; failures
  are logged, not returned).

**Icons and preview**

- **FR-012**: `GET /api/content-items/{id}/icon` MUST serve the stored PNG to signed-in callers (404 without an icon).
- **FR-013**: `POST /api/content-items/{id}/previews` MUST resolve the ZIP set for a lang item on the requested channel
  (default development; engine and book from the channel's active versions, language = the clicked item) and return
  the preview info with an unguessable token, valid for 30 minutes.
- **FR-014**: `GET /api/previews/{token}/` and `GET /api/previews/{token}/{path}` MUST serve the extracted package
  without a session (the token is the capability), with a CSP that sandboxes scripts into an opaque origin, `nosniff`,
  `no-store`, and framing allowed only by the CMS origin.
- **FR-015**: Extraction MUST apply later ZIPs over earlier ones, ignore entries escaping the package, refuse packages
  over 512 MB inflated or 20 000 files, find the shallowest `index.html`, rewrite root-relative paths in it, and patch
  webpack `publicPath` in root-level and `static/js/` bundles (the POC's device transforms, minus the device-only
  guard).

**Contract and data**

- **FR-016**: `docs/openapi.yaml` and the SPA mapping table MUST cover the new operations, so all 44 `CmsApi` members
  are mapped. The contract test MUST understand named wildcards (`*path` ↔ `{path}`).
- **FR-017**: The mock data MUST include a valid ZIP for every seeded content item, a PNG icon for every seeded
  language pack, and packages that render a visible page in preview, so every SPA screen has data. There is one test
  account per role.

### Key Entities

- **Content item** (changed): adds `storageKey` and `iconStorageKey` (internal; `hasIcon` is derived).
- **Upload**: kind, target slugs, file (temporary path, size, original name), optional icon, settings, uploader,
  idempotency key.
- **Idempotency claim**: key, fingerprint (kind + target), state (`pending` | `done`), item id, claimed time (stale
  claims older than 15 minutes may be taken over).
- **Preview**: token, item id, channel, ZIP set, expiry; its extracted files are cached per ZIP set.
- **Stored object**: key, bytes, content type.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All 44 SPA `CmsApi` members map to a documented endpoint (0 pending).
- **SC-002**: A retried upload with the same key never produces a second version or a second stored object (0 in the
  scenario suite).
- **SC-003**: A 200 MB upload completes without the server's memory use growing by more than the size of one stream
  buffer per request (no whole-file buffering in the HTTP layer).
- **SC-004**: Every seeded language pack can be previewed and every seeded icon is served (100%).
- **SC-005**: No preview response carries the session cookie's privileges: preview pages run sandboxed, with an
  opaque origin, in 100% of preview responses.
- **SC-006**: Typecheck, lint, tests (coverage ≥ 80%) and build pass at every task commit.

## Assumptions

- The mock object store keeps blobs in memory (tests) or under `OBJECT_STORE_DIR` (development, default
  `data/objects`, git-ignored). Real GCS/R2 stores, the isolation guard and CDN are B-LATER-3/4.
- Seeded item sizes stay realistic (MB values) for the inventory even though the seeded ZIPs are tiny. Preview reports
  the item sizes.
- Pack warming, device-facing pack/ZIP routes and `/api/manifest` stay out (M4); the MCP chunked upload stays out
  (M5).
- Preview tokens and extracted previews live in process memory (one instance). A multi-instance deployment needs a
  shared or signed token store (noted for B-LATER-4).
- Version notes are optional (default `""`, ≤ 2000 characters, trimmed).
