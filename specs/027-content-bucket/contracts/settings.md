# Contract: content settings between OpenTofu and the API (spec 027)

No HTTP endpoint changes. This is the contract between `cl-cms-infra-tofu` (writer) and the API (reader).

## Written by OpenTofu into the VM metadata `cl-cms-config` (test)

```text
CONTENT_PUBLIC_BASE_URL=https://storage.googleapis.com/cl-cms-test-content/
GCS_CONTENT_BUCKET=cl-cms-test-content
```

Both values are computed from `google_storage_bucket.content` of that environment; no committed file sets them. The
same values are the tofu outputs `content_bucket` and `content_public_base_url`; the latter is the single source of
the base address, also for the app's test build. `stack/compose.yaml` passes them to the `api` service and the
`migrate` container (`${VAR:-}`).

## Read by the API

Exactly two settings. The local folder is fixed (`data/content`), not a setting.

| Setting | `OBJECT_STORE_DRIVER=gcs` | `OBJECT_STORE_DRIVER=local` |
| --- | --- | --- |
| `GCS_CONTENT_BUCKET` | required; not equal to `GCS_CMS_BUCKET` | ignored (content goes to `data/content`) |
| `CONTENT_PUBLIC_BASE_URL` | required; absolute `https`; no query/fragment; no user name or password; host `storage.cloud.google.com` refused; on host `storage.googleapis.com` the path is exactly `/<GCS_CONTENT_BUCKET>/`; stored normalised (lower-case host, default port dropped, dot segments resolved) with one trailing `/` | optional; absolute `http(s)` when set, no query/fragment, no user name or password; stored normalised with one trailing `/` |

Other hosts (a CDN, CLT-216) and `<bucket>.storage.googleapis.com` are not path-checked.

Readers of `CONTENT_PUBLIC_BASE_URL` (later tickets): the "published at" links, the CLT-209 publish report, the
CLT-216 cache purge. Join rule: base + key; keys never start with `/`; each path segment is percent-encoded.

On a broken rule the server logs one `start-up failed` line naming the setting and exits 1 (the existing
`loadEnvOrExit` behaviour). The db scripts do not check these settings.

## API compatibility

- An API image older than this change ignores both values.
- An API image with this change and the `gcs` driver refuses to start until both values are present and consistent.
- `cl-cms-app` is not affected: no endpoint changes.
