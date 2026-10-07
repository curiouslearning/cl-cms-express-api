# Tasks: CircleCI pipeline to Cloud Run

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[contracts/pipeline.md](contracts/pipeline.md), [quickstart.md](quickstart.md)

One commit per task (constitution VIII). typecheck, lint and test:coverage pass before each commit. Scenarios are
written first and seen to fail (Red) inside each task.

- [X] T001 [US2, US3] Deploy env files and the safety check.
  - **Red first**: `src/shared/runtime/__tests__/deploy-env.service.feature`:
    - each env file only sets variables the API reads, never `PORT`, every value quoted;
    - the test file loads through `loadEnv`, with the cms.md §7.13 values (FR-006);
    - the prod file does not start the API in mock mode (`loadEnv` refuses it);
    - `check-deploy-env.sh` accepts test/private, refuses test/public, refuses prod with mock sign-in (both
      accesses), refuses `NODE_ENV` ≠ `production`, an unquoted value, a duplicate key, `PORT`, a malformed line,
      a missing `AUTH_PROVIDER` treated as mock, and `ALLOW_MOCK_AUTH: "1"` treated as mock.
  - **Add**: `deploy/test.env.yaml`, `deploy/prod.env.yaml`, `scripts/ci/lib.sh`, `scripts/ci/check-deploy-env.sh`.
  - **Done.** Red: all 18 scenarios failed (no env files, no script). Green: 18/18. Shared helper
    `test/support/bash.ts` runs a script under `bash` with only the environment a scenario gives it.
- [X] T002 [US2, US3] GCP scripts: `gcp-auth.sh`, `publish-image.sh`, `deploy-cloud-run.sh`, `smoke-test.sh`,
  `promote-image.sh`.
  - **Red first**: `src/shared/runtime/__tests__/deploy-scripts.service.feature`, running the scripts under `bash`
    with a stub `gcloud`/`curl` on `PATH`:
    - every `scripts/ci/*.sh` passes `bash -n`, starts with `set -euo pipefail` and never enables `set -x`;
    - `deploy-cloud-run.sh test private` calls `gcloud run deploy` with the digest, region, runtime account, port,
      CPU, memory, timeout, instances, env file, both probes and `--no-allow-unauthenticated`, then writes
      `service-url`;
    - it refuses a tag reference, an image outside `$AR_REPO/api`, a public test deploy and any prod deploy today,
      without calling `gcloud run deploy`;
    - a private deploy fails when the IAM policy grants `allUsers` the invoker role;
    - a missing context variable is named and fails before any `gcloud` call;
    - `gcp-auth.sh` without `CIRCLE_OIDC_TOKEN` says the job needs a context;
    - `smoke-test.sh private` passes on 200 + unauthenticated 403, fails when the unauthenticated call gets 200, and
      fails after retries on 503.
  - **Done.** Red: 15 of 16 scenarios failed (the static one passed on the T001 scripts). Green: 16/16. shellcheck
    v0.11.0 (`-x`) reports nothing on `scripts/ci/*.sh`. Stub `gcloud`, `docker` and `curl` live in a temporary `bin/`
    put first on `PATH`; no network is used.
- [X] T003 [US1, US2, US3] `.circleci/config.yml` and CI test results.
  - **Red first**: `src/shared/runtime/__tests__/pipeline.service.feature`:
    - `version: 2.1`, no orbs, images and remote Docker pinned to exact versions;
    - `gates` steps in order, npm cache on `package-lock.json`, JUnit results stored, no context, no filter;
    - test jobs only on `main`, with `cl-cms-test`, chained `gates` → `publish-image` → `deploy-test` →
      `smoke-test-test`, the P3 `migrate-test` placeholder present;
    - prod jobs only on `/^v\d+\.\d+\.\d+$/` tags and no branch, `hold-prod` approval first, then `cl-cms-prod` jobs;
    - every job that runs a GCP script uses a context and logs in first.
  - **Add**: `.circleci/config.yml`; `jest-junit` dev dependency; `reports/` in `.gitignore`.
  - **Verify**: `circleci config validate` (CLI v1.2.0, checksum-verified, outside the repo).
  - **Done.** Red: 5/5 scenarios failed (no config). Green: 5/5. `circleci config validate`: "Config file at
    ".circleci/config.yml" is valid."; `circleci config process` shows the tag filters on all four prod jobs and the
    `main` filter on the three test deploy jobs. `jest-junit` 17 adds no `npm audit` finding (25 before and after,
    all pre-existing in the jest-cucumber tree) and writes `reports/junit/junit.xml` (558 test cases).
- [X] T004 [US4] Docs: `docs/deploy.md` (pipeline, jobs, context variables, IAM roles per identity, pins, promotion,
  troubleshooting, what is unverified); README pointer; `env.README.md` production column points to
  `deploy/*.env.yaml`. `CLAUDE.md` is not changed by the agent (proposed text goes to the report).
  - **Done.** `docs/deploy.md` also lists the one role cms.md §7.6 lacks
    (`roles/iam.serviceAccountOpenIdTokenCreator` for the test deployer on itself) and the one-time `allUsers`
    binding a public service needs, because `roles/run.developer` cannot set IAM policies.
- [X] T005 [US1–US4] Verify from a clean state and record the results in `quickstart.md`: all gates, `bash -n`,
  `circleci config validate`, YAML parse, and a local `docker build` if Docker is available.
  - **Done.** Results are in `quickstart.md`. Docker is not installed here, so the image build is left to `gates`.
