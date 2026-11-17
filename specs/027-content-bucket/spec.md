# Feature Specification: Public content bucket for the test environment

**Feature Branch**: `feature/CLT-203-content-bucket`

**Created**: 2026-11-17

**Status**: Approved by Miguel 2026-11-18 (defaults A–D)

**Jira**: [CLT-203](https://curiouslearning.atlassian.net/browse/CLT-203)

**Input**: CLT-203 (T2 of the manifest v2 plan). "As the publisher, I want a public, read-only content bucket in the
test environment, so that the test-track app can download v2 files, packs and icons, while raw uploads stay private."

## Overview

Today the test environment (GCP project `cl-cms-test`) has one CMS bucket, `cl-cms-test-uploads`. It holds the raw
uploads (ZIPs, icons, phonics audio) and blocks all public access. The v2 files defined in spec 026
(`static/v2/index.json`, `static/v2/languages/<code>.json`, `static/packs/<id>/...`, `static/icons/<id>.png`) must be
readable by the app without credentials, while the raw uploads must stay private.

This feature adds a second bucket, `cl-cms-test-content`, that anyone can read, and tells the API about it. It does not
write any v2 file: that comes in CLT-204 (T3) and CLT-209 (T7). A CDN and an HTTPS domain come in CLT-216 (T15); until
then the app reads straight from `https://storage.googleapis.com/cl-cms-test-content/`.

The work is **4 task commits across 2 pull requests**, each pull request revertable on its own:

- **Infrastructure** (`cl-cms-infra-tofu`, 2 commits: TF01, TF02). The `devops` agent builds it later and opens its
  pull request. It covers the bucket, who can read and write it, CORS, and passing the bucket's name and public
  address to the API on the test VM.
- **API** (`cl-cms-express-api`, this repository, 2 commits: T001, T002). It adds two new settings, checked at
  start-up, a fixed local folder that stands in for the bucket during development, and a second object store that the
  later tickets will write through.

Miguel gets two pull request links, one per repository. The infrastructure goes live first (merge, then apply), and
the API follows.

## Needs Miguel

**Decided by Miguel on 2026-11-18: the default of every item (A–D).** Plan and tasks are built on them; the
alternatives below are kept for the record.

- **A. Decided**: `roles/storage.legacyObjectReader` (read, no list), knowingly different from AC1.
- **B. Decided**: Miguel pastes his check output; the agent posts the CLT-203 comment with the quickstart template.
- **C. Decided**: `static/ping.txt` stays as a standing health check.
- **D. Decided**: relative keys, as settled by spec 026; open details go to CLT-204.

The options as they were presented:


- **A. Who can read the bucket anonymously.**
  - **Default**: `allUsers` gets `roles/storage.legacyObjectReader`. Anyone can read a file whose name they know, but
    nobody can list the bucket. **This differs from AC1**, which names `roles/storage.objectViewer`.
  - **Alternative**: `roles/storage.objectViewer`, as the ticket says. Anyone can also list every object name (pack ids,
    language codes). Those names are in the public index anyway.
- **B. How the AC8 results reach Jira.**
  - **Default**: Miguel runs the checks in [quickstart.md](quickstart.md) and pastes his output to the agent. The agent
    posts the comment on CLT-203 using the template in quickstart.md.
  - **Alternative**: Miguel posts the comment himself.
- **C. `static/ping.txt`.**
  - **Default**: keep it in the bucket after the check, as a standing health check (a `curl` anyone can run).
    Consequence: the bucket is never empty, so reverting TF01 always needs the file removed first (see back-out order
    in plan.md).
  - **Alternative**: delete it after the check.
- **D. What the v2 files contain: relative keys.** Settled by spec 026, not a new decision. The files hold
  bucket-relative keys such as `static/icons/<id>.png`, never a bucket URL; the app adds the base address. Details
  that are still open (the content key rule and URL encoding) are left for CLT-204 (see "Notes for downstream
  tickets").

## Clarifications

### Session 2026-11-17

Decided before this spec (recorded in research.md R1 and R2, not reopened):

- A separate public bucket, not a public `static/` folder inside the uploads bucket. With uniform bucket-level access,
  Cloud Storage cannot make only one prefix public, and the raw ZIPs must stay private.
- For now the app uses the direct `storage.googleapis.com` address. When CLT-216 adds the CDN, only the public base
  address changes; the app needs a new test build, nothing else.

Orchestrator decisions after review (not reopened):

- Exactly the ticket's two settings. The local driver uses a fixed folder, `data/content`; there is no setting for it.
- `CONTENT_PUBLIC_BASE_URL` is required with the `gcs` driver, as the ticket says.
- T002 (the second object store) stays, with its interface gaps recorded for CLT-204.

Agent decisions, open for review (research.md R4 to R11 give the reasons):

- The public base address always ends with exactly one `/`, so `<base>` + `static/ping.txt` is a valid address.
- With the `gcs` driver the API also refuses to start when the content bucket is the uploads bucket, when the base
  address is not `https`, when it is on `storage.cloud.google.com`, or when a `storage.googleapis.com` address is not
  exactly `/<GCS_CONTENT_BUCKET>/`.
- With the `local` driver, `CONTENT_PUBLIC_BASE_URL` is optional. Serving local content over HTTP is not part of this
  feature.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The test app downloads content without credentials (Priority: P1)

A tester runs the test-track build of the app. It downloads `static/v2/index.json`, a pack file or an icon from the
test content bucket over HTTPS with no sign-in and no key. A web build of the app can do the same from any origin.

**Why this priority**: this is the reason for the ticket. Without a public bucket the v2 app has nowhere to read from.

**Independent Test**: after the infrastructure change is applied, put a file `static/ping.txt` in the bucket by hand and
request it with `curl -I` without credentials.

**Acceptance Scenarios**:

1. **Given** the infrastructure change is applied and `static/ping.txt` exists in the content bucket, **When** anyone
   requests `https://storage.googleapis.com/cl-cms-test-content/static/ping.txt` without credentials, **Then** the
   answer is `200`.
2. **Given** the same file, **When** a browser page on any origin requests it with `GET` or `HEAD`, **Then** the
   response carries `access-control-allow-origin: *` and the browser hands the file to the page.
3. **Given** a file in the content bucket is replaced, **When** it is read again, **Then** only the new copy exists (no
   old versions are kept). Verified by the TF01 test (versioning off in the plan) and, after apply, by
   `gcloud storage buckets describe` (quickstart step 3).
4. **Given** default A, **When** someone asks for the bucket's object list without credentials, **Then** the request is
   refused.

---

### User Story 2 - Raw uploads stay private and only the API writes content (Priority: P1)

The content team uploads ZIPs and icons through the CMS. Those raw files must never become public. Only the API
running on the test VM may write to the content bucket; this change grants write access to no one else.

**Why this priority**: a public raw upload or an unexpected writer would be a security and child-privacy problem.

**Independent Test**: read the `tofu plan` output and the bucket IAM policy after apply; request an existing object of
the uploads bucket without credentials.

**Acceptance Scenarios**:

1. **Given** the change is applied, **When** someone requests an existing object of `cl-cms-test-uploads` without
   credentials, **Then** the answer is `401` or `403` (a `200` is a failure).
2. **Given** the change is applied, **When** the uploads bucket's settings and IAM are compared with before, **Then**
   nothing changed.
3. **Given** the change is applied, **When** the content bucket's IAM policy is listed, **Then** this change added
   exactly two members: `allUsers` with the read role (default A) and the VM's service account as object user.

---

### User Story 3 - The API knows where content goes and refuses a bad setup (Priority: P1)

An operator deploys the API on the test VM. The API learns the content bucket and its public base address from
settings that OpenTofu writes for that environment. If either is missing, or they point somewhere they should not,
the API stops at start-up with a one-line message instead of starting half-configured.

**Why this priority**: the later tickets (T3, T7) write v2 files through this setting. A wrong bucket would publish
test content where the production app reads, or expose it at the wrong address.

**Independent Test**: start the API with `OBJECT_STORE_DRIVER=gcs` and different combinations of the two settings; it
exits 1 with a message naming the setting, or starts.

**Acceptance Scenarios**:

1. **Given** `OBJECT_STORE_DRIVER=gcs` and `GCS_CONTENT_BUCKET` unset or empty, **When** the API starts, **Then** it
   logs one `start-up failed` line naming `GCS_CONTENT_BUCKET` and exits 1.
2. **Given** `OBJECT_STORE_DRIVER=gcs` and `CONTENT_PUBLIC_BASE_URL` unset or empty, **When** the API starts, **Then**
   it fails the same way naming `CONTENT_PUBLIC_BASE_URL`.
3. **Given** `OBJECT_STORE_DRIVER=gcs`, `GCS_CMS_BUCKET=cl-cms-test-uploads` and
   `GCS_CONTENT_BUCKET=cl-cms-test-uploads`, **When** the API starts, **Then** it refuses: the content bucket must not
   be the uploads bucket.
4. **Given** `GCS_CONTENT_BUCKET=cl-cms-test-content` and
   `CONTENT_PUBLIC_BASE_URL=https://storage.googleapis.com/cl-cms-prod-content/`, **When** the API starts, **Then**
   it refuses: the base address names a different bucket. The same for
   `https://storage.googleapis.com/cl-cms-test-content/static/` (the path must be exactly `/<bucket>/`).
5. **Given** `CONTENT_PUBLIC_BASE_URL=http://storage.googleapis.com/cl-cms-test-content/` with the `gcs` driver,
   **When** the API starts, **Then** it refuses: the address must be `https`.
6. **Given** `CONTENT_PUBLIC_BASE_URL=https://storage.cloud.google.com/cl-cms-test-content/`, **When** the API starts
   with the `gcs` driver, **Then** it refuses: that host needs a Google sign-in and the app cannot use it.
7. **Given** `CONTENT_PUBLIC_BASE_URL=https://storage.googleapis.com/cl-cms-test-content` (no trailing `/`), **When**
   the configuration loads, **Then** the API uses `https://storage.googleapis.com/cl-cms-test-content/`.
8. **Given** the database scripts (`db:migrate` and friends) run with the `gcs` driver and no content settings,
   **When** they start, **Then** they are not blocked: they never write content.

---

### User Story 4 - A developer works on content without a bucket (Priority: P2)

A developer runs the API on a laptop with the default `local` driver. Content goes to the fixed folder `data/content`,
separate from the uploads folder, so later tickets can be developed and tested without Google Cloud.

**Why this priority**: needed for development of T3/T7, but nothing writes content yet.

**Independent Test**: start the API with an empty environment; it starts, and the folder `data/content` exists.

**Acceptance Scenarios**:

1. **Given** an empty environment, **When** the API starts, **Then** it starts without any content setting and uses
   the folder `data/content`.
2. **Given** the local driver, **When** content is written, **Then** it goes to `data/content`, never to
   `OBJECT_STORE_DIR`.
3. **Given** the local driver, **When** the configuration loads, **Then** `GCS_CONTENT_BUCKET` is ignored and no Google
   Cloud client is created.

### Edge Cases

- **An organisation policy blocks public access.** Two policies can make the apply fail on the `allUsers` grant:
  `storage.publicAccessPrevention` (enforced public access prevention) and `iam.allowedPolicyMemberDomains` (domain
  restricted sharing, which refuses `allUsers`). Miguel believes the organisation allows public buckets; the first
  apply confirms it. If it fails, request an exception; do not work around it in code.
- The bucket name `cl-cms-test-content` is taken by someone else (bucket names are global): the apply fails and the
  name needs a decision. Not expected.
- **The new API image is pinned on the VM before the infrastructure change is applied.** The API refuses to start, and
  the deploy rolls back to the previous stack. Evidence: `cl-cms-infra-tofu/scripts/deploy-vm.sh` rolls back when
  `stack.sh release` fails (line 237, which waits for healthy containers) and when the `/health/ready` smoke check
  fails (lines 245-260). Users keep the previous API. Still: never pin the API before the apply.
- The infrastructure pull request is merged before it is applied: merging redeploys test automatically, and that is
  harmless. The API image in use does not read the new settings, and the stack passes them empty.
- A bucket name that is well-formed and matches the address, but does not exist or is not writable, passes start-up;
  it fails at the first write (CLT-204). The API does not call Google Cloud at start-up.
- Public objects get Cloud Storage's default `Cache-Control` (`public, max-age=3600`). Files that change in place, such
  as `index.json`, must set their own header when written. That is for CLT-204/CLT-209 (see notes below).
- A URL built as `<base>/static/...` with the trailing-slash base gives `//static/...`, which Cloud Storage reads as an
  object whose name starts with `/` (404). Join with `<base>static/...`.

## Requirements *(mandatory)*

Each requirement names the repository that delivers it: **[Tofu]** = `cl-cms-infra-tofu`, **[API]** = this repository.

### Functional Requirements

- **FR-001** [Tofu] (AC1): the test environment has a bucket `<project>-content` (`cl-cms-test-content`) in the same
  location as the uploads bucket, with uniform bucket-level access on, public access prevention `inherited` and object
  versioning off.
- **FR-002** [Tofu] (AC1, Needs Miguel A): `allUsers` can read the content bucket's objects:
  `roles/storage.legacyObjectReader` by default (read, no list); `roles/storage.objectViewer` if Miguel picks the
  alternative.
- **FR-003** [Tofu] (AC2): the uploads bucket, its IAM and the Cloud Build bucket are unchanged.
- **FR-004** [Tofu] (AC3): the VM's service account has `roles/storage.objectUser` on the content bucket. The change
  grants write access to no other account.
- **FR-005** [Tofu] (AC4): the content bucket's CORS allows `GET` and `HEAD` from any origin.
- **FR-006** [Tofu] (AC5, AC6): the VM's settings (`cl-cms-config` metadata) carry `GCS_CONTENT_BUCKET` (the bucket's
  name) and `CONTENT_PUBLIC_BASE_URL` (`https://storage.googleapis.com/<bucket>/`), both computed by OpenTofu from
  the environment's own bucket resource. The stack passes them to the API and the migrate container. They are never set
  in a committed file (`stack/api.env` stays limited to its allow-list).
- **FR-007** [Tofu]: the module and the test environment output the bucket name (`content_bucket`) and the public base
  address (`content_public_base_url`). That output is the single source of the base address: the API gets it through
  the metadata, and the app's test build uses the same value.
- **FR-008** [Tofu]: the local stack (`stack/local`) keeps working unchanged in behaviour: it uses the local driver, so
  content lands in the API container's fixed `data/content` folder (no extra volume; nothing writes content yet). A
  value of the two settings exported in the developer's shell is ignored, like the other stack-owned variables.
- **FR-009** [API] (AC5): the API reads `GCS_CONTENT_BUCKET` and `CONTENT_PUBLIC_BASE_URL`. Empty means unset. With
  `OBJECT_STORE_DRIVER=gcs`, a missing value stops start-up with a message naming the setting.
  `CONTENT_PUBLIC_BASE_URL` is required with `gcs` because later code builds public links from it: the "published at"
  links, the CLT-209 publish report, and the CLT-216 cache purge.
- **FR-010** [API] (AC6): with the `gcs` driver, start-up also stops when:
  - `GCS_CONTENT_BUCKET` equals `GCS_CMS_BUCKET`;
  - `CONTENT_PUBLIC_BASE_URL` is not an absolute `https` address;
  - its host is `storage.cloud.google.com`;
  - its host is `storage.googleapis.com` and its path, after normalisation, is not exactly `/<GCS_CONTENT_BUCKET>/`.

  Other hosts (a CDN, CLT-216) are not path-checked. The virtual-host form `<bucket>.storage.googleapis.com` is not
  checked either.
- **FR-011** [API]: `CONTENT_PUBLIC_BASE_URL` is refused when it has a query, a fragment, or a user name or password
  (credentials would leak into every public link). It is stored normalised (lower-case host, default port dropped, dot
  segments resolved) with exactly one trailing `/` (QA, T004).
- **FR-012** [API] (AC5): with the `local` driver, content lives in the fixed folder `data/content` (relative to the
  working directory, like the default `OBJECT_STORE_DIR`). The bucket setting is ignored; the base address is optional
  but, when set, must be an absolute `http(s)` address.
- **FR-013** [API]: the server builds a second object store for content (`contentObjects`) from these settings, next to
  the uploads store. Nothing in this feature writes to it. Its interface gaps for v2 writes are recorded below.
- **FR-014** [API]: the database scripts keep their own, smaller check and do not require the content settings.
- **FR-015** [API]: `.env.example`, `env.README.md`, `deploy/test-vm.env.example` and `README.md` describe the new
  settings; the existing documentation tests keep them in step with the code.

### Operational acceptance (not code)

- **OP-001** (AC7): `tofu plan` for `envs/test` shows exactly `3 to add, 1 to change, 0 to destroy`: the bucket, the two
  IAM members, and an in-place update of the VM (its metadata). The metadata diff is hidden as sensitive, so the
  metadata is checked after apply with `gcloud compute instances describe`. Miguel applies through the existing flow.
- **OP-002** (AC3, AC8): after apply, Miguel runs the checks in quickstart.md: `ping.txt` gives `200` without
  credentials, the CORS header is present, an existing uploads object gives `401`/`403`, and the IAM listing shows the
  two expected members. The results go on the ticket (Needs Miguel B).

### Testing scope

- The QA agent's end-to-end tests can only cover the API side: the start-up checks of User Story 3 and the local
  folder of User Story 4. The infrastructure (User Stories 1 and 2) is verified by the TF01 plan test and by OP-001 and
  OP-002, done by Miguel against the real project.

### Key Entities

- **Content bucket**: public, read-only for everyone, written only by the VM's service account. Holds only files meant
  for the app (`static/...`).
- **Uploads bucket**: private, unchanged. Holds raw uploads.
- **Content settings**: bucket name and public base address, set per environment by OpenTofu; a fixed local folder for
  development.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: a file in the content bucket is downloadable with no credentials (HTTP 200) from the public address.
- **SC-002**: an anonymous request to an existing uploads object returns `401` or `403` after apply.
- **SC-003**: the API with the `gcs` driver never starts with a missing or mismatched content setting (every case in
  User Story 3 exits 1 with a message naming the setting).
- **SC-004**: the test plan shows 3 to add, 1 to change, 0 to destroy, and nothing else.
- **SC-005**: a developer can run the API and its tests with no Google Cloud access, as today.

## Assumptions

- Only the test environment exists in OpenTofu (`envs/test`, `envs/bootstrap`). There is no production environment
  that the new required setting could break; production (CLT-217, T16) will get its own bucket the same way.
- The test API runs on the VM stack (`stack/compose.yaml`), which takes per-environment values from the VM metadata.
- Project owners keep their project-wide access; "no other account gets write access" means this change grants none.
- `cl-cms-test-content` is free as a global bucket name.

## Notes for downstream tickets

- **Interface gap in `contentObjects` (CLT-204 must close it).** The store reuses the uploads store's interface, which
  is not yet enough for v2 writes:
  - `assertObjectKey` (`src/shared/storage/object-store.ts`, `^[a-z0-9][a-z0-9/_.-]*$`) refuses keys that spec 026
    allows: pack file paths may contain upper case, spaces and non-ASCII characters, and item ids may contain upper
    case. CLT-204 must add a content key rule that follows 026. With the local driver, watch case-insensitive disks
    (macOS, Windows): two keys that differ only in case would be the same file.
  - `putBytes` / `putFile` cannot set `Cache-Control`. CLT-204 must add an optional `Cache-Control` on put.
- **Cache-Control** on files that change in place (`index.json`, language files) belongs to CLT-204/CLT-209. All
  content writes go through `contentObjects`.
- **Join rule for public URLs**: `CONTENT_PUBLIC_BASE_URL` + key. Keys never start with `/`. Each path segment is
  percent-encoded (spaces and non-ASCII in pack paths), the `/` between segments is not.
- **Readers of `CONTENT_PUBLIC_BASE_URL`**: the "published at" links, the CLT-209 publish report and the CLT-216 cache
  purge. Its single source is the tofu output `content_public_base_url`, which the app's test build also uses.
- **CDN switch (CLT-216)**: change the value in OpenTofu first (apply, the API picks it up on the next deploy), then
  rebuild the app with the new base. The CDN host skips the bucket-name check (FR-010). The direct
  `storage.googleapis.com` address stays public behind a CDN; closing it is a tofu-only change.
- **Production (CLT-217)**: the bucket location is `upper(var.region)` in `modules/cms-vm/storage.tf`, same as the
  uploads bucket; prod gets the region of its own environment, decide it there.
- **`static/ping.txt`** stays in the bucket (Needs Miguel C); CLT-204/CLT-209 must not delete it when cleaning up.

## Out of Scope

- CDN, custom domain, cache purge (CLT-216, T15); production (CLT-217, T16).
- Writing any object to the content bucket (CLT-204, T3; CLT-209, T7), and the `Cache-Control` of those objects.
- Serving the local content folder over HTTP.
- Any change to `cl-cms-app` or the Expo app.
