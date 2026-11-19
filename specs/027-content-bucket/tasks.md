# Tasks: Public content bucket for the test environment

**Jira**: [CLT-203](https://curiouslearning.atlassian.net/browse/CLT-203)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/settings.md](contracts/settings.md), [quickstart.md](quickstart.md)

4 task commits across 2 pull requests, each pull request revertable on its own. Built on the defaults of spec.md
"Needs Miguel" (A: `legacyObjectReader`; B: agent posts the results; C: `ping.txt` stays; D: relative keys per 026).

- **[API]** tasks (T001, T002): `cl-cms-express-api`, implemented by `express-api-dev` in
  `.ai-workspace/cl-cms-express-api-clt203`, branch `feature/CLT-203-content-bucket`. One commit per task, subject
  `feat(content-bucket): <TaskID> <summary> (CLT-203)`, body `Spec: specs/027-content-bucket/tasks.md#<TaskID>` and
  `Refs: CLT-203`. `npm run typecheck`, `npm run lint` and `npm run test:coverage` pass before each commit; scenarios
  are written first and seen to fail (Red). No scenario needs a database, Docker or Google Cloud. QA's end-to-end tests
  cover these two tasks only.
- **[Tofu]** tasks (TF01, TF02): `cl-cms-infra-tofu`, implemented later by `devops` in its own worktree
  `.ai-workspace/cl-cms-infra-tofu-clt203` (new branch off `origin/main`; the main checkout has an uncommitted
  `.gitignore` change that is not ours). One commit per task, `<type>(<scope>): <TaskID> <summary>`, gates from that
  repository's `CLAUDE.md` green at each commit. Never `tofu plan`/`apply`. `devops` opens the tofu pull request, so
  Miguel gets two pull request links. The tofu tasks are tracked here; the orchestrator ticks them from devops's
  report.
- **[Ops]** task (OP01): Miguel, by hand, with the agent posting the results.

Order: TF01/TF02 and T001/T002 can be built in parallel, but on test the **infrastructure goes live first** (merge +
apply), then the API (plan.md "Rollout and back-out").

## Phase 1: API settings (US3, US4)

- [X] T001 [API] [US3] [US4] Content settings and start-up checks (FR-009..FR-012, FR-014, FR-015; AC5, AC6).
  - **Red first** in `src/config/__tests__/env.feature` (+ steps as needed):
    - `gcs` driver with `GCS_CMS_BUCKET` set, no `GCS_CONTENT_BUCKET` → fails naming `GCS_CONTENT_BUCKET`; the same
      with it set to `""`;
    - `gcs`, bucket set, no `CONTENT_PUBLIC_BASE_URL` → fails naming `CONTENT_PUBLIC_BASE_URL`;
    - `gcs`, `GCS_CONTENT_BUCKET` = `GCS_CMS_BUCKET` → fails naming `GCS_CONTENT_BUCKET`;
    - `gcs`, base `http://storage.googleapis.com/b/` → fails (https only); `not a url` → fails; with `?x=1` or `#a`
      → fails;
    - `gcs`, base `https://storage.cloud.google.com/cl-cms-test-content/` → fails naming `CONTENT_PUBLIC_BASE_URL`;
    - `gcs`, bucket `cl-cms-test-content`, base `https://storage.googleapis.com/cl-cms-prod-content/` → fails; base
      `https://storage.googleapis.com/cl-cms-test-content/static/` → fails (path must be exactly `/<bucket>/`); base
      `https://cdn.example.org/content/` → loads (other hosts are not path-checked);
    - base `https://storage.googleapis.com/cl-cms-test-content` and `...content///` → loaded as `...content/`;
    - empty environment → loads, both content settings unset; `contentConfigOf` gives
      `{ storeConfig: { driver: 'local', dir: 'data/content' }, publicBaseUrl: undefined }`;
    - `local` driver with `GCS_CONTENT_BUCKET=x` and no base → loads; with base `ftp://x/` → fails;
    - `contentConfigOf` with `gcs` → `{ storeConfig: { driver: 'gcs', bucket }, publicBaseUrl }`;
    - `loadObjectStoreConfig` with `gcs`, `GCS_CMS_BUCKET` and no content settings → still loads (db scripts, R10);
    - the server entry with `gcs` and a missing content setting logs one `start-up failed` line and exits 1 (reuse the
      existing `loadEnvOrExit` steps).
  - **Red first** in `src/config/__tests__/env-docs.feature`: a scenario "The content settings are read and documented
    (spec 027)": `GCS_CONTENT_BUCKET` and `CONTENT_PUBLIC_BASE_URL` are variables the server reads.
  - **Red first** in `src/shared/runtime/__tests__/vm-env.service.feature`: the fill-in table gains
    `GCS_CONTENT_BUCKET = example-content` and `CONTENT_PUBLIC_BASE_URL = https://storage.googleapis.com/example-content/`.
  - **Change**: `src/config/env.ts` (two keys in `envShape`, refines in `envSchema`, `contentConfigOf`, the
    `data/content` constant); `.env.example` (two annotated lines: purpose, required, default, example, secret),
    `env.README.md` (table rows; the VM gets the values from OpenTofu, never a committed file; the fixed local folder),
    `deploy/test-vm.env.example` (two placeholders), `README.md` (storage paragraph: the second store and its folder).

## Phase 2: API wiring (US4)

- [X] T002 [API] [US4] A second object store for content (FR-013; technical note of the ticket). Depends on T001.
  - **Red first** `src/shared/storage/__tests__/content-store.service.feature` (+ `.steps.ts`):
    - mock repositories have a `contentObjects` store that is empty and separate from `objects` (a key written to one is
      not in the other);
    - `createLocalObjectStore(<temp folder>)` used as the content store writes `static/ping.txt` into that folder and
      not into the uploads store's folder (the test passes the temporary folder directly; there is no setting);
    - `createConfiguredObjectStore(contentConfigOf(env).storeConfig)` with the `gcs` driver opens the bucket named by
      `GCS_CONTENT_BUCKET` (fake `openBucket`, no network).
  - **Change**: `src/shared/data/repositories.ts` (`contentObjects: ObjectStore`, empty memory store in both factories);
    `src/server.ts` (override `contentObjects` with the configured store; no seed).
  - Known gaps, not fixed here (CLT-204): content key rule and optional `Cache-Control` on put (spec.md "Notes for
    downstream tickets").

## Phase 2b: QA findings on T001 (2026-11-18)

- [X] T003 [API] [US3] A trailing-dot host must not get past the address checks (FR-010; QA).
  - **Red first** in `src/config/__tests__/env.feature`, outline "The gcs driver refuses missing or mismatched content
    settings": `https://storage.googleapis.com./cl-cms-prod-content/` fails naming `CONTENT_PUBLIC_BASE_URL` (bucket
    mismatch); `https://storage.cloud.google.com./cl-cms-test-content/` fails naming `storage.cloud.google.com`.
  - **Change**: `src/config/env.ts`: strip trailing dots from the host name before comparing it with
    `storage.googleapis.com` and `storage.cloud.google.com`.

- [X] T004 [API] [US3] Store the base address normalised and refuse credentials in it (FR-011; QA).
  - **Red first** in `src/config/__tests__/env.feature`: `https://user:pw@storage.googleapis.com/cl-cms-test-content/`
    and `https://user@cdn.example.org/` fail naming `CONTENT_PUBLIC_BASE_URL` (gcs and local); `HTTPS://Storage.GoogleAPIs.com:443/cl-cms-test-content`
    loads as `https://storage.googleapis.com/cl-cms-test-content/`; `https://cdn.example.org/a/../content` loads as
    `https://cdn.example.org/content/`.
  - **Change**: `src/config/env.ts`: refuse a username or password; keep `new URL(value).href` (lower-case host,
    default port dropped, dot segments resolved) with exactly one trailing `/`. FR-011 and contracts/settings.md
    wording.

- [X] T005 [QA/CI] Make the "apply that waits too long" scenario deterministic (PR #17 CI `test-db`).
  - **Found**: `library.upsert.busy.mcp.feature` sends an `en` and an `es` apply at once and then asserted the `en`
    count. Which apply reaches the gate first is up to timing (each call does its own reads before the gate), so it
    failed whenever `es` won: measured 1/10 on `main` (0b6a203) and 1/10 on this branch. Not caused by this feature.
  - **Change**: the scenario now checks both, whichever wins: the applied upsert's language gained 1 syllable and the
    refused one's language gained none (counts taken before the apply). Same strength, no ordering assumption; no
    skip, no longer timeout. `test/support/mcp-steps.ts` and the feature file.

## Phase 3: Infrastructure (US1, US2): `cl-cms-infra-tofu`, devops agent

- [X] TF01 [Tofu] [US1] [US2] Content bucket, IAM, CORS and the two VM settings (FR-001..FR-007; AC1..AC6). Done in cl-cms-infra-tofu ebc4800 (PR #15).
  - **Red first** `modules/cms-vm/tests/content-bucket.tftest.hcl` (new; `mock_provider "google"`; picked up by
    `scripts/ci/check-tofu.sh` automatically). Assert only values known at plan time:
    - bucket name is `<project_id>-content`, `uniform_bucket_level_access = true`,
      `public_access_prevention = "inherited"`, versioning disabled;
    - one CORS rule: origin `["*"]`, methods `GET` and `HEAD` only;
    - `allUsers` has exactly `roles/storage.legacyObjectReader` (Needs Miguel A) on it; the VM account has
      `roles/storage.objectUser`; no other IAM member on the content bucket;
    - the uploads bucket keeps `public_access_prevention = "enforced"` and versioning on;
    - the `cl-cms-config` metadata contains `GCS_CONTENT_BUCKET=<project_id>-content` and
      `CONTENT_PUBLIC_BASE_URL=https://storage.googleapis.com/<project_id>-content/` (sorted keys, trailing newline).
      `CL_CMS_HOST` in that value comes from `google_compute_address.this`, unknown at plan under the mock: use
      `override_resource` on it with a fixed `address`, or `command = apply` for this run.
  - **Change**: `modules/cms-vm/storage.tf` (bucket + two IAM members, next to `uploads`), `modules/cms-vm/vm.tf`
    (`local.cms_config`), `modules/cms-vm/outputs.tf` and `envs/test/outputs.tf` (`content_bucket`,
    `content_public_base_url`); `README.md` codified table and `docs/PREREQUISITES-vm.md` as they apply (including the
    two organisation policies that can block `allUsers`). No `imports.tf` change (all resources are new).
  - **Gates**: `bash scripts/ci/check-tofu.sh` (fmt, validate, tests).

- [X] TF02 [Tofu] [US3] Pass the settings to the API (FR-006, FR-008). Independent of TF01 (with `:-` the stack
  deploys whether or not the metadata has the keys). Done in cl-cms-infra-tofu af170c8 (PR #15).
  - **Red first**: extend `scripts/check-stack.sh` (or its tests) so it fails unless `stack/compose.yaml`'s
    `x-api-environment` passes `GCS_CONTENT_BUCKET` and `CONTENT_PUBLIC_BASE_URL`, and `stack/api.env` still cannot set
    them (they stay outside `ALLOWED_API_VARS`).
  - **Change**: `stack/compose.yaml` (`GCS_CONTENT_BUCKET: ${GCS_CONTENT_BUCKET:-}`,
    `CONTENT_PUBLIC_BASE_URL: ${CONTENT_PUBLIC_BASE_URL:-}`, with a comment pointing to research R9);
    `stack/local/lib.sh` (`OWNED_VARS` += the two names); `stack/README.md` (one line). No local content volume and no
    `compose.local.yaml` change: the local API uses its fixed `data/content`.
  - **Gates**: `bash -n` + shellcheck on the touched scripts, `bash scripts/check-stack.sh`,
    `bash scripts/ci/test-ci.sh`.

## Phase 4: Rollout (not code)

- [ ] OP01 [Ops] Miguel, following [quickstart.md](quickstart.md) (AC3, AC7, AC8):
  1. merge the tofu pull request (this redeploys test; harmless before the apply);
  2. `cd envs/test`, `tofu plan`: exactly `3 to add, 1 to change, 0 to destroy` and no mention of `uploads`, else stop;
     then `tofu apply`;
  3. run the checks: VM metadata, versioning off, IAM listing, `ping.txt` 200, CORS header, uploads object 401/403, anonymous listing 401/403;
  4. paste the output to the agent, which posts the results comment on CLT-203 (template in quickstart.md);
  5. merge the API pull request;
  6. the pin pull request (opened by the API's pipeline) merges and deploys; `deploy-test` is green and
     `/health/ready` answers 200.

  Never pin the API before step 2.

## Traceability

| Ticket AC | Covered by |
| --- | --- |
| AC1 bucket, uniform access, public read, no versioning | TF01 (read role per Needs Miguel A), OP01 step 3 |
| AC2 uploads private and unchanged | TF01 (test asserts uploads settings), OP01 step 3 (`curl` 401/403) |
| AC3 VM account objectUser, nobody else | TF01, OP01 step 3 (IAM listing) |
| AC4 CORS GET/HEAD any origin | TF01, OP01 step 3 |
| AC5 two settings, refuse to start with `gcs`, local folder | T001, T002, TF01, TF02 |
| AC6 no cross-environment writes | TF01 (name from project, IAM), TF02 (not settable in `api.env`), T001 (checks R5) |
| AC7 plan shows only intended changes | OP01 step 2 |
| AC8 `curl` 200 public, uploads refused, noted on ticket | OP01 steps 3-4 |
