# Data model: Content uploads and assets (003)

`docs/openapi.yaml` is normative for every response shape. This file lists the port and record changes.

## 1. Object store (new port, `src/shared/storage/object-store.ts`)

```ts
interface StoredObject { bytes: Uint8Array; contentType: string }
interface ObjectStore {
  putFile(key: string, path: string, contentType: string): Promise<{ size: number }>; // moves/copies a temp file
  putBytes(key: string, bytes: Uint8Array, contentType: string): Promise<{ size: number }>;
  get(key: string): Promise<StoredObject | undefined>;
  delete(key: string): Promise<void>;          // idempotent
  exists(key: string): Promise<boolean>;
}
```
- Keys match `^[a-z0-9][a-z0-9/_.-]*$` with no `..` segment.
- Layout: `zips/<engine>[-<book>]-<kind>[-<lang>]-v<version>-<id8>.zip` and
  `icons/<engine>__<book|_>__<lang>-v<version>-<id8>.png`.
- Registered as `Repositories.objects`. Tests use `createMemoryObjectStore(seed)`, and development uses
  `createLocalObjectStore(OBJECT_STORE_DIR, seed)`.

## 2. Content item record (changed)

`ContentItemRecord` replaces `hasIcon: boolean` with:
| Field | Type | Notes |
|---|---|---|
| storageKey | string | key of the ZIP in the object store |
| iconStorageKey | string \| null | key of the PNG (lang items only) |

`hasIcon` in the response = `iconStorageKey !== null`; the public `ContentItem` shape is unchanged.

`ContentItemsRepository` **adds**:
- `insert(row): Promise<ContentItemRecord>`;
- `nextVersion(key: LogicalKeyParts): Promise<number>`, which is the highest version + 1 and is allocated atomically
  in the mock.

## 3. Upload claims (new port, content-items feature)

```ts
interface UploadClaim { key: string; owner: string; state: 'pending' | 'done'; itemId: string | null;
                        fingerprint: string | null; claimedAt: Date }
interface UploadClaimsRepository {
  claim(key: string, owner: string, now: Date): Promise<
    { status: 'claimed' } | { status: 'pending' } | { status: 'done'; itemId: string; fingerprint: string }>;
  complete(key: string, owner: string, itemId: string, fingerprint: string): Promise<void>;
  release(key: string, owner: string): Promise<void>;
}
```
A `pending` claim older than 15 minutes is treated as abandoned: `claim` takes it over for the new owner.

## 4. Engines repository (changed)

**Adds**:
- `upsertEngine(row: EngineRecord): Promise<EngineRecord>`;
- `upsertCore(row: CoreRecord): Promise<CoreRecord>`;
- `findCore(engineSlug, slug): Promise<CoreRecord | undefined>`.

Exposed to content-items through ports in `app.ts`.

## 5. Upload request (`POST /api/content-items`, multipart)

| Field | Kinds | Rules |
|---|---|---|
| `file` | all | required ZIP (magic `PK\x03\x04`), ≤ 200 MB |
| `kind` | all | `engine` \| `core` \| `lang` |
| `engineSlug` | all | content slug, reserved |
| `bookSlug` | core (required), lang (core-level engines only) | reserved core slug |
| `langCode` | lang (required) | known language |
| `icon` | lang | optional PNG (magic `\x89PNG`), ≤ 2 MB |
| `versionNotes` | all | optional, trimmed, ≤ 2000 |
| `title`, `urlTemplate`, `userType`, `hasCoreLevel` (`true`/`false`), `orientation` | engine | required title + urlTemplate on the first upload; contributors may not send any for an initialized engine |
| `bookTitle` | core | optional; contributors may not change an existing title |

Header `Idempotency-Key`: optional, 1–200 visible ASCII characters.

Response `UploadResult` = `{ item: ContentItem, autoAddedTo: string | null, deduped: boolean }`. It is 201 +
`Location: /api/content-items/{id}`, or 200 when replayed.

## 6. Preview (new feature `previews`)

```ts
interface PreviewZip { name: string; itemId: string; version: number; size: number; storageKey: string }
interface PreviewRecord { token: string; itemId: string; channel: Channel; zips: PreviewZip[]; cacheKey: string;
                          indexPath: string | null; createdAt: Date; expiresAt: Date }
interface PreviewsRepository {           // in-memory mock; tokens expire after 30 min
  insert(row: PreviewRecord): Promise<PreviewRecord>;
  findByToken(token: string, now: Date): Promise<PreviewRecord | undefined>;
}
```
Request `POST /api/content-items/{id}/previews` takes `{ channel?: 'development' | 'production' }`, and the
default is development.

Response `Preview` = `{ token, title, engineTitle, bookSlug | null, langCode, channel, orientation, entryQuery,
entryUrl, expiresAt, zips: [{ name, size }] }`:
- `entryUrl` = `/api/previews/{token}/` + `entryQuery`;
- `title` = `"<engine title> — <book title> — <language name>"` (or without the book).

Errors: 400 when the item is not a lang item. 409 when a tier is missing on the channel or the package is too large or
has no `index.html`. 404 for an unknown item.

## 7. Seed data (changed fixtures)

- Every seeded content item gets a `storageKey`, and every lang item an `iconStorageKey`.
- `contentItemBlobs()` returns the deterministic ZIP/PNG bytes for those keys, which seed both mock stores.
- Test accounts are unchanged (one per role): `admin@curiouslearning.org` (admin), `editor@curiouslearning.org`
  (user), `contributor@curiouslearning.org` (contributor).
