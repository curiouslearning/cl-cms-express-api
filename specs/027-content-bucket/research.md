# Research and decisions: public content bucket (spec 027, CLT-203)

## Decided before this spec (not reopened)

### R1. A separate public bucket, not a public prefix in the uploads bucket

- **Decision**: a new bucket `<project>-content` for everything the app reads (`static/...`). The uploads bucket stays
  private.
- **Why**: under uniform bucket-level access, Cloud Storage grants access per bucket, not per prefix. Making `static/`
  public inside the uploads bucket would make the raw ZIPs public too.
- **Rejected**: fine-grained ACLs per object (deprecated pattern, easy to get wrong, one bad write leaks a ZIP).

### R2. P1 uses the direct `storage.googleapis.com` address

- **Decision**: `CONTENT_PUBLIC_BASE_URL = https://storage.googleapis.com/<bucket>/` until CLT-216 (T15) adds a CDN
  and HTTPS domain.
- **Readers**: the "published at" links, the CLT-209 publish report and the CLT-216 cache purge. The single source is
  the tofu output `content_public_base_url`; the API gets it through the VM metadata and the app's test build uses the
  same value.
- **CDN switch**: change the value in OpenTofu first, then rebuild the app. The direct address stays public behind the
  CDN; closing it later is a tofu-only change.

## Decided by the orchestrator after review (not reopened)

### R3. No setting for the local folder: fixed `data/content`

- **Decision**: the `local` driver keeps content in the fixed folder `data/content` (relative to the working directory,
  like the default `OBJECT_STORE_DIR` `data/objects`). There is no `CONTENT_STORE_DIR` setting. The API has exactly
  the ticket's two new settings.
- **Why**: back to the ticket's "two new settings"; nothing writes content yet, so no one needs to move the folder.
  A separate folder still keeps content apart from raw uploads, like the two buckets, so `db:reset` (which clears local
  phonics files under `OBJECT_STORE_DIR`) never touches content.
- **Testing**: the T002 test passes a temporary folder straight to `createLocalObjectStore`; it does not need a
  setting.
- **Rejected earlier draft**: an optional `CONTENT_STORE_DIR` setting.

## Agent decisions (open for review)

### R4. The base address ends with exactly one `/`

- **Decision**: the loader removes trailing slashes and adds one; query and fragment are refused. Later code builds
  `base + key`.
- **Join rule** (for CLT-204 and later): keys never start with `/`; each path segment is percent-encoded, the `/`
  between segments is not.
- **Why**: the ticket's example has a trailing `/` (`https://storage.googleapis.com/<bucket>/`). `PUBLIC_API_BASE`
  does the opposite (no trailing slash), but there paths start with `/api`; content keys start without `/`
  (`static/v2/index.json`, spec 026 path rules).
- **Found in the ticket**: AC8 writes `curl -I <base>/static/ping.txt`. With the trailing-slash base that is
  `.../cl-cms-test-content//static/ping.txt`, which Cloud Storage reads as an object named `/static/ping.txt` (404).
  The quickstart uses `<base>static/ping.txt`.

### R5. Extra start-up checks with the `gcs` driver (AC6)

- **Decision**: besides "both settings present", the API refuses to start when:
  1. `GCS_CONTENT_BUCKET` equals `GCS_CMS_BUCKET` (would publish into the private bucket, or expose raw uploads at the
     public address);
  2. `CONTENT_PUBLIC_BASE_URL` is not `https` (a public bucket and the later CDN are always HTTPS);
  3. the host is `storage.cloud.google.com` (that address needs a Google sign-in; the app cannot use it);
  4. the host is `storage.googleapis.com` and the path, after normalisation, is not exactly `/<GCS_CONTENT_BUCKET>/`
     (the app would read from one bucket while the API writes to another, for example the address pointing at prod).
- **Not checked**: other hosts (a CDN in CLT-216, whose path does not name the bucket) and the virtual-host form
  `<bucket>.storage.googleapis.com`.
- **Limit**: the API does not call Google Cloud at start-up. A well-formed name that does not exist, or that the VM
  cannot write, fails only at the first write (CLT-204).
- **How AC6 is met as a whole**:
  - the bucket name is computed by OpenTofu from the environment's own project (`${var.project_id}-content`) and written
    into that environment's VM metadata; `stack.sh render` takes it from there only;
  - `stack/api.env` (committed) cannot set it: `scripts/check-stack.sh` allows only a fixed list of variables there;
  - the VM's service account gets write access to its own environment's content bucket only, so even a wrong name in
    the setting cannot write into another environment's bucket (IAM refuses it).

### R6. Anonymous read role (Needs Miguel A)

- **Default**: `allUsers` gets `roles/storage.legacyObjectReader` (`storage.objects.get` only): read a known object,
  no listing. This differs from AC1.
- **Alternative**: `roles/storage.objectViewer`, as AC1 says. It also grants `storage.objects.list`, so anyone can list
  every object name. The names (pack ids, language codes) are in the public index anyway.
- **Why the default**: least privilege; the app never lists, it reads the index.

### R7. CORS rule

- **Decision**: one rule: origin `*`, methods `GET` and `HEAD`, response headers `Content-Type`, `Content-Length` and
  `ETag` exposed to pages, `max_age_seconds = 3600`. A request with an `Origin` header gets
  `access-control-allow-origin: *`.
- **Why**: AC4. The app's web build and any test page can fetch files; nobody can write through CORS.

### R8. Bucket lifecycle and protection

- **Decision**: no versioning (AC1), no lifecycle rules, no `prevent_destroy`, `force_destroy` left at its default
  (`false`). Location `upper(var.region)`, like the uploads bucket (hard-coded that way in
  `modules/cms-vm/storage.tf`; matters for prod in CLT-217).
- **Why**: the content is generated from the CMS and can be published again; the uploads bucket (`prevent_destroy`)
  holds the only copy of raw content, this one does not. `force_destroy = false` makes a destroy fail while the bucket
  has objects, which is intended (see R9 back-out).

### R9. Rollout order, back-out order, and how the stack passes the settings

- **Facts found**: CI deploys `main`'s stack on every push to `main` in `cl-cms-infra-tofu` (`ci.yml`, job
  `deploy-test`). `tofu apply` is run by a person, separately. The API container gets its per-environment values from
  `stack/compose.yaml` (`x-api-environment`), which today uses `${VAR:?}` for each of them. The API pin pull request is
  opened by the API repository's pipeline after a merge to its `main` (`scripts/ci/propose-pin.sh`) and merges itself
  once its checks pass.
- **Decision**: pass the two new values with `${VAR:-}` (empty when missing), not `${VAR:?}`.
- **Why**: with `:?`, merging the infrastructure pull request before the apply would make the next deploy fail on the
  missing metadata. With `:-`, the order does not matter for the stack: the API image in use today ignores the values,
  and the new API image refuses to start with the `gcs` driver when they are empty (AC5).
- **What happens if the API is pinned too early** (verified in code): `scripts/deploy-vm.sh` rolls back when
  `stack.sh release` fails (line 237; release waits for healthy containers) and when the `/health/ready` smoke check
  fails (lines 245-260; `rollback_release` at line 184). The previous stack stays live.
- **Rollout order**: (1) merge the tofu pull request; (2) `tofu plan` + `tofu apply`; (3) checks; (4) results on
  Jira; (5) merge the API pull request; (6) its pin pull request deploys the new API. Never pin the API before step 2.
- **Back-out order** (the reverse): (1) revert the API pin (a pin pull request back to the previous digest); (2) revert
  the API pull request; (3) revert the tofu pull request (TF02, then TF01) and apply. The TF01 apply fails while the
  bucket has objects (`force_destroy = false`), which is intended: emptying the public bucket (including
  `static/ping.txt`) is a deliberate, manual step.

### R10. The database scripts do not need the content settings

- **Facts found**: `db:migrate`, `db:seed`, `db:reset` and `db:seed:ftm` load only `loadDatabaseConfig` and
  `loadObjectStoreConfig` (`src/shared/db/cli.ts`); the VM's one-off migrate container shares the API's environment.
- **Decision**: `loadObjectStoreConfig` keeps its current check. The content check lives only in the full server
  configuration (`loadEnv`). Migrations are never blocked by content settings.

### R11. A second object store, wired as `contentObjects`

- **Decision**: `Repositories` gains `contentObjects: ObjectStore` next to `objects` (an empty in-memory store for the
  mock and Postgres defaults); `src/server.ts` replaces it with the configured store (local folder or GCS bucket),
  built by the existing `createConfiguredObjectStore`. A helper `contentConfigOf(env)` returns
  `{ storeConfig, publicBaseUrl }`, so T3/T7 get both from one place.
- **Why**: `objects` is already "blob storage, swapped the same way" in that registry; a sibling keeps one pattern.
- **Not a ready seam yet**: the `ObjectStore` interface has two gaps for v2 writes, recorded in spec.md "Notes for
  downstream tickets": the key rule (`assertObjectKey`, `^[a-z0-9][a-z0-9/_.-]*$`) refuses keys spec 026 allows
  (upper case, spaces, non-ASCII), and puts cannot set `Cache-Control`. CLT-204 closes both.

## Facts checked against the ticket's technical notes

- `cl-cms-infra-tofu/modules/cms-vm/storage.tf`: correct; the uploads bucket, the Cloud Build bucket and their IAM are
  there. The uploads bucket has `versioning` on and `public_access_prevention = "enforced"`.
- `modules/cms-vm/vm.tf:11-14`: correct (`local.cms_config`, lines 6-15, written as `cl-cms-config` metadata at line
  126). **Not mentioned in the ticket**: the values reach the API container only through `stack/compose.yaml`
  (`x-api-environment`), and the local stack (`stack/local/compose.local.yaml`, `base.env`, `lib.sh`) mirrors it.
  `cl-cms-config` also holds `FIREBASE_WEB_API_KEY` from a sensitive variable, so the plan hides the metadata diff.
- `modules/cms-vm/outputs.tf`: correct; `envs/test/outputs.tf` should forward the new outputs.
- API `src/config/env.ts:47-50` (the `GCS_CMS_BUCKET` setting) and `297-385` (the refine rules, now lines 299-397):
  correct, slightly drifted.
- `src/shared/storage/object-store-config.ts`: `createConfiguredObjectStore(config)` already builds a store for any
  config; no new builder is needed.
- **Not mentioned in the ticket**: `deploy/test-vm.env.example` uses the `gcs` driver and is loaded by
  `src/shared/runtime/__tests__/vm-env.service.feature`; it must gain the two settings or that test fails.
  `src/config/__tests__/env-docs.feature` requires every new setting in `.env.example` and `env.README.md`.
- **Production**: OpenTofu has no production environment (only `envs/test` and `envs/bootstrap`), so the new required
  setting cannot break one. The local stack uses the `local` driver, so it does not need the settings either.
