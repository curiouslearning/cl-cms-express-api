# Implementation Plan: Public content bucket for the test environment

**Branch**: `feature/CLT-203-content-bucket` | **Date**: 2026-11-17 | **Spec**: [spec.md](spec.md) | **Jira**:
[CLT-203](https://curiouslearning.atlassian.net/browse/CLT-203)

## Summary

4 task commits across 2 pull requests, each pull request revertable on its own. Built on the defaults of spec.md
"Needs Miguel" (A: `legacyObjectReader`; B: agent posts the results; C: `ping.txt` stays; D: relative keys per 026).

- **[Tofu] `cl-cms-infra-tofu`** (TF01, TF02; the `devops` agent, worktree `.ai-workspace/cl-cms-infra-tofu-clt203`,
  opens its own pull request): a public bucket `cl-cms-test-content` next to the uploads bucket, anonymous read
  (`legacyObjectReader`), the VM's account as the only writer, CORS for `GET`/`HEAD`, and two new keys in the VM's
  `cl-cms-config` metadata that the stack passes to the API.
- **[API] `cl-cms-express-api`** (T001, T002; the `express-api-dev` agent, this worktree): the settings
  `GCS_CONTENT_BUCKET` and `CONTENT_PUBLIC_BASE_URL` (required with the `gcs` driver, cross-checked), the fixed local
  folder `data/content`, and a second object store `contentObjects`.

Nothing writes content yet. Infrastructure goes live first, then the API (research R9).

## Technical Context

**Language/Version**: [API] TypeScript (strict), Node.js >= 22. [Tofu] OpenTofu (HCL), Bash, Docker Compose.
**Primary Dependencies**: [API] Zod 4, `@google-cloud/storage` (existing). [Tofu] `google` provider (existing). No new
dependency in either repository.
**Storage**: Google Cloud Storage (new bucket); fixed local folder `data/content` for development.
**Testing**: [API] Jest + jest-cucumber scenarios. [Tofu] `tofu test` with a mock provider, `scripts/check-stack.sh`,
shellcheck (the repository's existing gates).
**Target Platform**: the test VM stack in `cl-cms-test`; developer laptops (local driver).
**Constraints**: no `tofu plan`/`apply` by agents (tofu repo hard rule); `npm test` needs no Google Cloud access.
**Testing scope**: QA end-to-end tests cover only the API start-up checks and the local folder; the infrastructure is
verified by the TF01 test and by Miguel's checks (OP01).

## Constitution Check (cl-cms-express-api)

- I. Feature-Driven: no feature folder; the change is shared infrastructure (`src/config/`, `src/shared/storage`,
  `src/shared/data/repositories.ts`), with no feature-specific logic. PASS.
- II. Strict types: the new settings are in the Zod schema; the content config reuses `ObjectStoreConfig`. No `any`.
  PASS.
- III. BDD/test-first: scenarios in `src/config/__tests__/env.feature`, `env-docs.feature`,
  `src/shared/runtime/__tests__/vm-env.service.feature` and a storage scenario, written first and seen red. No API or
  repository scenarios: no route or repository changes (Complexity Tracking). PASS with justification.
- IV. Validated boundaries: environment variables parsed by Zod in `loadEnv()`, failing fast with one line. PASS.
- V. Persistence: no tables, no migration. `contentObjects` is swapped like `objects`. N/A / PASS.
- VI. Green build: typecheck, lint, `test:coverage` at each commit; `npm run build` unaffected. PASS.
- VII. Simplicity: reuses `createConfiguredObjectStore`; no new dependency; exactly the ticket's two settings. PASS.
- VIII. Atomic commits: two API tasks, one commit each; T002 can be reverted alone, T001 alone after T002. PASS.

The tofu repository has its own constitution (`cl-cms-infra-tofu/.specify/memory/constitution.md`); the `devops`
agent checks it when implementing TF01 and TF02 (one commit per task, gates green at each commit, no apply).

## Design

### [API] Configuration (`src/config/env.ts`)

New keys in `envShape` (optional at the shape level, empty means unset, like `GCS_CMS_BUCKET`):

| Setting | Driver | Rule |
| --- | --- | --- |
| `GCS_CONTENT_BUCKET` | `gcs` | required; must differ from `GCS_CMS_BUCKET` |
| `CONTENT_PUBLIC_BASE_URL` | `gcs`: required, `https` only; `local`: optional, `http(s)` | absolute URL, no query or fragment; normalised to one trailing `/`; host `storage.cloud.google.com` refused with `gcs`; on host `storage.googleapis.com` the path must be exactly `/<GCS_CONTENT_BUCKET>/` |

The local folder is the constant `data/content` (no setting). The cross-field rules go into `envSchema` as refines
next to `needsBucket` (one message each, `path` = the setting). `objectStoreShape` / `loadObjectStoreConfig` (db
scripts) stay unchanged (research R10). New export: `contentConfigOf(env)` returning
`{ storeConfig: ObjectStoreConfig, publicBaseUrl: string | undefined }` (`{ driver: 'gcs', bucket }` or
`{ driver: 'local', dir: 'data/content' }`). `ENV_KEYS` picks the new keys up from the shape automatically.

### [API] Second object store

`Repositories.contentObjects: ObjectStore`: `createMemoryObjectStore()` (empty) in `createMockRepositories` and
`createPostgresRepositories`. `src/server.ts` overrides it with
`createConfiguredObjectStore(contentConfigOf(env).storeConfig)` (no seed). No Dockerfile change: the image's `data`
folder is already owned by `node`, so `data/content` is created at start-up. Interface gaps for v2 writes (key rule,
`Cache-Control`) are left to CLT-204 (spec.md "Notes for downstream tickets").

### [Tofu] Bucket and IAM (`modules/cms-vm/storage.tf`)

- `google_storage_bucket.content`: `name = "${var.project_id}-content"`, `location = upper(var.region)`, labels,
  `uniform_bucket_level_access = true`, `public_access_prevention = "inherited"`, `versioning { enabled = false }`,
  one `cors` block (origin `*`, methods `GET`/`HEAD`, response headers `Content-Type`/`Content-Length`/`ETag`,
  `max_age_seconds = 3600`).
- `google_storage_bucket_iam_member.content_public`: `allUsers`, `roles/storage.legacyObjectReader` (Needs Miguel A;
  `roles/storage.objectViewer` if he picks the alternative).
- `google_storage_bucket_iam_member.vm_content`: the VM account, `roles/storage.objectUser`.
- No `imports.tf` entries: everything is new.

### [Tofu] Settings to the API

- `modules/cms-vm/vm.tf` `local.cms_config`: `GCS_CONTENT_BUCKET = google_storage_bucket.content.name`,
  `CONTENT_PUBLIC_BASE_URL = "https://storage.googleapis.com/${google_storage_bucket.content.name}/"`. Both pass
  `stack.sh render`'s line check (no quotes, `$` or backticks).
- Outputs: `content_bucket` and `content_public_base_url` in `modules/cms-vm/outputs.tf` and `envs/test/outputs.tf`.
  `content_public_base_url` is the single source of the base address (also for the app's test build).
- `stack/compose.yaml` `x-api-environment`: `GCS_CONTENT_BUCKET: ${GCS_CONTENT_BUCKET:-}` and
  `CONTENT_PUBLIC_BASE_URL: ${CONTENT_PUBLIC_BASE_URL:-}` (research R9: `:-`, not `:?`).
- Local stack: no content volume and no new setting (the API's local driver uses its fixed `data/content`); only
  `stack/local/lib.sh` adds the two names to `OWNED_VARS`, so a value exported in the developer's shell is ignored.

### [Tofu] Plan-time testing

`modules/cms-vm/tests/content-bucket.tftest.hcl` asserts only values known at plan time. `cl-cms-config` includes
`CL_CMS_HOST`, derived from `google_compute_address.this.address`, which is unknown at plan under a mock provider. For
the metadata assertions, either `override_resource` on `google_compute_address.this` with a fixed `address`, or a
`run` with `command = apply` under the mock provider.

### Expected `tofu plan` (AC7)

`3 to add, 1 to change, 0 to destroy`: the bucket, the two IAM members, and an in-place update of
`google_compute_instance.this` (metadata `cl-cms-config` only). The metadata diff is shown as sensitive (it contains
`FIREBASE_WEB_API_KEY`), so after apply the metadata is checked with `gcloud compute instances describe`. Anything
else in the plan, or any mention of the uploads bucket, is a defect: stop, do not apply.

## Rollout and back-out (research R9)

Rollout: (1) merge the tofu pull request (this redeploys test automatically; harmless before the apply); (2) `tofu
plan` + `tofu apply` in `envs/test`; (3) checks (quickstart step 3); (4) results on Jira; (5) merge the API pull
request; (6) its pin pull request, opened by the API's pipeline, merges itself once checks pass and deploys. Never pin
the API before step 2: the API would refuse to start and the deploy would roll back (`deploy-vm.sh` lines 237,
245-260).

Back-out (the reverse): (1) revert the API pin; (2) revert the API pull request; (3) revert the tofu pull request
(TF02, then TF01) and apply. The TF01 apply fails while the bucket has objects (`force_destroy = false`; with default C
`static/ping.txt` is always there). That is intended: emptying the public bucket is a deliberate manual step.

## Project Structure

```text
specs/027-content-bucket/  spec.md plan.md research.md data-model.md quickstart.md contracts/settings.md tasks.md checklists/

cl-cms-express-api (this repo, API pull request)
  src/config/env.ts                                   # T001
  src/config/__tests__/env.feature, env.steps.ts      # T001
  src/config/__tests__/env-docs.feature               # T001
  src/shared/runtime/__tests__/vm-env.service.feature # T001 (placeholders for the two settings)
  .env.example, env.README.md, README.md, deploy/test-vm.env.example   # T001
  src/shared/data/repositories.ts                     # T002
  src/shared/storage/__tests__/content-store.service.feature/.steps.ts # T002
  src/server.ts                                       # T002

cl-cms-infra-tofu (devops agent, separate worktree and pull request)
  modules/cms-vm/storage.tf, vm.tf, outputs.tf        # TF01
  modules/cms-vm/tests/content-bucket.tftest.hcl      # TF01 (new; mock provider)
  envs/test/outputs.tf                                # TF01
  stack/compose.yaml, stack/local/lib.sh, scripts/check-stack.sh   # TF02
  README.md, stack/README.md, docs/PREREQUISITES-vm.md (as they apply)  # TF01/TF02
```

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected |
| --- | --- | --- |
| No `*.api.feature` / `*.repository.feature` (Principle III) | No route and no repository changes; configuration and wiring only | Adding a route only to test it (YAGNI, VII) |
| `contentObjects` wired before anything writes to it (T002) | The ticket's technical note asks for the second store; orchestrator decision to keep it, with its interface gaps recorded for CLT-204 | Leave wiring to T3 |
