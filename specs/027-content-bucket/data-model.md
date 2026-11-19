# Data model: public content bucket (spec 027)

No database tables. The "data" is configuration and two buckets.

## Buckets (test environment)

| Bucket | Public | Versioning | Writers (granted by OpenTofu) | Holds |
| --- | --- | --- | --- | --- |
| `cl-cms-test-uploads` (unchanged) | no (`enforced`) | on, 30-day noncurrent cleanup | VM account (`objectUser`) | raw uploads: ZIPs, icons, phonics audio |
| `cl-cms-test-content` (new) | read by `allUsers` (`legacyObjectReader` by default, Needs Miguel A; `inherited`) | off | VM account (`objectUser`) | files for the app: `static/v2/...`, `static/packs/...`, `static/icons/...` (spec 026), and `static/ping.txt` (Needs Miguel C) |

Object keys in the content bucket start with `static/` (spec 026 path rules) and never with `/`. A public address is
`CONTENT_PUBLIC_BASE_URL` + key, each segment percent-encoded, for example
`https://storage.googleapis.com/cl-cms-test-content/` + `static/v2/index.json`.

## Loaded configuration (API)

`Env` gains, after `loadEnv()`:

| Field | Type | Notes |
| --- | --- | --- |
| `GCS_CONTENT_BUCKET` | `string \| undefined` | set when the driver is `gcs` |
| `CONTENT_PUBLIC_BASE_URL` | `string \| undefined` | ends with exactly one `/`; set when the driver is `gcs` |

`contentConfigOf(env)` gives `{ storeConfig, publicBaseUrl }`: `storeConfig` is `{ driver: 'gcs', bucket }` or
`{ driver: 'local', dir: 'data/content' }` (fixed folder).

`Repositories.contentObjects: ObjectStore`: the content store (empty in-memory by default; the configured store in the
server).
