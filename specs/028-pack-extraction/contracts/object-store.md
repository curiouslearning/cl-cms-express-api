# Contract: object store changes (`src/shared/storage/`)

Internal TypeScript interface (no HTTP). Existing callers that pass no options behave exactly as today.

```ts
export interface PutOptions {
  /** Stored as object metadata (GCS `cacheControl`; memory keeps it; local ignores it). */
  cacheControl?: string;
  /** Create-only: refuse with ObjectExistsError when the key exists (GCS ifGenerationMatch: 0; local `wx`). */
  ifAbsent?: boolean;
}

export interface ObjectStore {
  putFile: (key: string, filePath: string, contentType: string, options?: PutOptions) => Promise<PutResult>;
  putBytes: (key: string, bytes: Uint8Array, contentType: string, options?: PutOptions) => Promise<PutResult>;
  /** New: streams `source` into the object; size is the bytes that went through. */
  putStream: (key: string, source: Readable, contentType: string, options?: PutOptions) => Promise<PutResult>;
  get: (key: string) => Promise<StoredObject | undefined>; // StoredObject gains `cacheControl?: string`
  delete: (key: string) => Promise<void>;
  exists: (key: string) => Promise<boolean>;
}

/** Thrown by an ifAbsent put when the key (or, on the local driver, a case variant of it) already exists. */
export class ObjectExistsError extends Error {
  constructor(readonly key: string, readonly existingKey: string = key);
}

export type ObjectKeyRule = (key: string) => void; // throws on an invalid key
export interface ObjectStoreOptions { assertKey?: ObjectKeyRule } // default: assertObjectKey (unchanged)

createMemoryObjectStore(seed?: ObjectSeed, options?: ObjectStoreOptions): ObjectStore;
createLocalObjectStore(dir: string, seed?: ObjectSeed, options?: ObjectStoreOptions): ObjectStore;
createGcsObjectStore(bucket: GcsBucket, options?: ObjectStoreOptions): ObjectStore;
createConfiguredObjectStore(config, { seed?, openBucket?, assertKey? }): Promise<ObjectStore>;
```

Behaviour per driver:

| | memory | local | GCS |
| --- | --- | --- | --- |
| `ifAbsent` exists check | `Map.has` | `open(..., 'wx')` for file and `.type` sidecar; plus case-variant check per path segment | `preconditionOpts: { ifGenerationMatch: 0 }`; 412 → `ObjectExistsError` |
| `cacheControl` | kept, returned by `get` | ignored | `metadata.cacheControl`; returned by `get` |
| checksum | `sha256:` | `sha256:` | `md5:` from the upload response |
| failed stream | nothing stored | partial file and sidecar removed (only if this call created them) | non-resumable upload: no object |

`GcsFile.createWriteStream` options grow to
`{ contentType, resumable: false, metadata?: { cacheControl?: string }, preconditionOpts?: { ifGenerationMatch: number } }`
and `getMetadata` returns `cacheControl` too (the fake bucket in tests implements both).

Key rules:

- `assertObjectKey` (uploads store, default): unchanged, `^[a-z0-9][a-z0-9/_.-]*$`, no `.`/`..`/empty segment.
- `assertContentKey` (content store, exported by `src/features/v2-format`): `static/` followed by the spec 026 pack
  file path rule (`PACK_FILE_PATH_PATTERN`). Accepts `static/packs/AbC-1/files/Sprites/Ñandú 1.png`,
  `static/icons/<id>.png`, `static/ping.txt`; refuses `../x`, `static//x`, `static/a\b`, `other/x`.
