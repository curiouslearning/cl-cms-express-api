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

## QA follow-up (2026-10-07, QA result "PASS WITH ISSUES"; TL decisions included)

- [X] T006 [US2, US3] `check-deploy-env.sh` fails closed (QA 2, 3).
  - `AUTH_PROVIDER`: missing or exactly `mock` means mock sign-in on; exactly `google` (planned, B-LATER-2) means off;
    any other value (`Mock`, ` mock`, `""`, ...) is refused as invalid. `ALLOW_MOCK_AUTH`: missing, `false` or `0` means
    off; `true` or `1` means on; anything else is refused.
  - Keys: only an allowlist of variables the API reads (`ENV_KEYS` minus `PORT` and `ENV_FILE`); `PORT` and any
    `K_*` refused. A scenario keeps the script's allowlist equal to `src/config/env.ts`, and its provider list
    covering every provider the API accepts.
  - **Done.** Red: 13 of 34 scenarios failed (fail-open values, unknown keys, `K_*`, missing lists). Green: 34/34.
- [X] T007 [US2] Scenarios: `gcp-auth.sh` names each missing context variable before calling gcloud (QA 9).
  - **Done.** Test-only task: `gcp-auth.sh` already behaved this way, so the 5 new scenarios passed at once (no Red to observe). Mutation check: deleting the `require_env` line made all 5 fail.
- [X] T008 [US2] `publish-image.sh`: remove its temporary Docker config on exit; scenarios for missing context
  variables and an empty digest (QA 4, 9).
  - **Done.** Red: the two publish scenarios that check for leftover temporary files failed. Green: 24/24 in the script feature.
- [X] T009 [US2, US3] `deploy-cloud-run.sh`: access is checked before the new revision serves (QA 1, 7, 9).
  - An existing service whose IAM policy does not match the requested access is refused before deploying.
  - An existing service is deployed with `--no-traffic`; the new revision must be the latest ready one and run
    exactly the image digest; the IAM policy is checked again; then traffic moves to that revision
    (`update-traffic --to-revisions=<revision>=100`), and the IAM policy is checked once more.
  - A first deploy (no service yet) is created private by `--no-allow-unauthenticated`.
  - The revision name goes to the workspace (`revision`) for the smoke test.
  - Scenarios: pre-deploy refusal (private/public mismatch), `allAuthenticatedUsers` on a private service, a public
    deploy without `allUsers`, first deploy without `--no-traffic`, a revision running another image.
  - **Done.** Red: 7 deploy scenarios failed on the old script (no pre-deploy check, no `--no-traffic`, no revision checks, no traffic move). Green: 31/31 in the script feature. `--to-revisions=<revision>=100` is used instead of `--to-latest`, so traffic goes to the revision that was checked even if another deploy created a newer one.
- [X] T010 [US2] `smoke-test.sh` (QA 4, 5, 7, 9): the access token is read into a variable first; token files are
  removed on exit; when the workspace has `revision`, the revision serving 100% must be it (a later pipeline may have
  deployed since). Scenarios: retry then success, 401 accepted, public path without a token, `generateIdToken`
  failure, missing context variables, superseded revision.
  - **Done.** Red: 6 smoke scenarios failed (no revision check, no access-token message, token files left behind, missing-variable checks). Green: 40/40 in the script feature.
- [X] T011 [US3] Enforce "tested in test" and harden promotion (QA 4, 6, 8, 9).
  - `mark-tested.sh` tags the image `tested-<commit sha>` in the test registry after `smoke-test-test` passes.
  - `promote-image.sh` copies only the image tagged `tested-<commit sha>`, verifies the destination digest before
    adding the release tag, and cleans its temporary files on exit. crane moves to `install-crane.sh` (pinned,
    checksum-verified), so the promotion can be tested with a stub `crane`.
  - Scenarios: happy path (copy, verify, then tag), digest mismatch (no release tag), missing tested tag, missing
    context variables, crane checksum mismatch, `mark-tested.sh` happy path. Promotion is run from a fixture
    directory whose `deploy/prod.env.yaml` has mock sign-in off.
  - **Done.** Red: 6 script scenarios (promotion happy path, missing tested tag, digest mismatch, `mark-tested.sh` x2, crane checksum) and the pipeline chain scenario failed. Green: 49/49 script scenarios, 5/5 pipeline scenarios; `circleci config validate` passes. Included here so the commit works on its own: the `mark-tested` job after `smoke-test-test`, the crane install step in `promote-image`, and the deploy job now persists `revision` (the T009 smoke check reads it; T009 forgot to hand it on).
- [X] T012 [US1, US2, US3] Config (QA 7, 8): `serial-group` for the test deploy jobs and the prod deploy jobs;
  `mark-tested` job after `smoke-test-test`; crane install step in `promote-image`; approval comment says anyone can
  approve but the restricted-context jobs fail for non-members.
  - **Done.** Red: the serial-group scenario failed. Green: 6/6 pipeline scenarios; `circleci config validate` passes. `circleci config process` shows each job takes the group lock separately, so two pipelines can still alternate between jobs. The smoke test's revision check (T010) catches that: a superseded smoke test fails, and `mark-tested` then does not run for it. (`mark-tested` and the crane step were wired in T011.)
- [X] T013 [US4] Docs and spec text: `docs/deploy.md` (pre-deploy check, no-traffic rollout, tested tag, approval
  wording, roles), spec FR-007/FR-008/FR-011 and `contracts/pipeline.md` brought in line.
  - **Done.** Docs-only. `docs/deploy.md` also gains two items under "Not yet proven": the no-traffic rollout fields and `docker tags add`.

## QA re-verification follow-up (2026-10-07, "PASS WITH ISSUES"; TL decisions included)

Record (R3): the deploy job's `persist_to_workspace` of `revision`, needed by T010's smoke check, landed in T011
(`965f63f`), not T010. History is not rewritten; T011's note says so.

- [X] T014 [US2, US3] `smoke-test.sh` requires `<workspace>/revision` (non-empty) instead of skipping the revision
  check when it is missing (R2). Both deploy jobs write it, so no flag is needed. Scenario: missing revision fails.
  - **Done.** Red: the new scenario failed (the check was skipped and the health call ran). Green: 50/50 script scenarios. The workspace step used by the other smoke scenarios now writes the revision too, as a deploy job does.
- [X] T015 [US2, US3] Never roll back to an older commit (R1).
  - `deploy-cloud-run.sh`: for an existing service, read the `commit-sha` label of the revision serving 100% of
    traffic. If that commit is a strict descendant of `$CIRCLE_SHA1` (`git merge-base --is-ancestor`, fetching the
    commit when the checkout lacks it), skip the deploy: exit 0 and write `deploy-status` = `superseded`. Otherwise
    deploy and write `deploy-status` = `deployed`. An unreadable label deploys as before; a commit that cannot be
    fetched fails the job (safer than a possible rollback).
  - `smoke-test.sh` and `mark-tested.sh` read `deploy-status`: `superseded` → exit 0 without calling the service or
    tagging; missing or unknown → fail.
  - The deploy job persists `deploy-status` as well.
  - **Done.** Red: 9 script scenarios failed (no supersede check, no `deploy-status`). Green: 59/59 script and 6/6 pipeline scenarios. Skipped smoke tests and `mark-tested` exit 0 without calling the service or tagging, so a superseded pipeline is green but its image never becomes releasable. A git error other than "not an ancestor" fails the job.
- [X] T016 [US3] Provider sync test (R4): `src/config/env.ts` exports the `AUTH_PROVIDER` values it accepts; the
  scenario checks that every one of them is known to the safety check, and that the safety check only lists
  providers the session feature defines.
  - **Done.** Red: the renamed scenario failed (`CONFIG_AUTH_PROVIDERS` did not exist). Green: 34/34. `src/config/env.ts` now exports `CONFIG_AUTH_PROVIDERS` and uses it in its schema; behaviour is unchanged (still only `mock`). The script may also list `google` because the session feature defines it (planned, B-LATER-2).
- [X] T017 [US4] Docs (R1, R5): replace "in pipeline order" with what is guaranteed (no rollback to an older commit);
  state that the `tested-` tag guards against accidents, not against a member who can run jobs with the test
  context, and that the real prod gate is the restricted context plus the approver.
  - **Done.** Docs and comments only: `docs/deploy.md` (order across pipelines, `mark-tested` row, the `tested-` tag sentence), the config comment, and the workspace hand-off in `contracts/pipeline.md`.

## Final QA follow-up (2026-10-07; TL decisions included)

Record: T015's docs were split across `74a81d3` (T015) and `2aa77f9` (its "not yet proven" item for the revision
label). History is not rewritten.

- [X] T018 [US3] Prod always deploys an approved tag (the rollback path). The superseded-skip applies to `test` only.
  In `prod`, when the serving commit is a later one, the deploy goes ahead and logs
  "rolling back from <serving> to <sha>"; if the commit cannot be compared (fetch or git error), it logs that and
  deploys. Scenarios: prod deploying an older commit, prod re-running the same commit. `docs/deploy.md` states the
  behaviour next to the rollback procedure (in this commit).
  - **Done.** Red: the two prod scenarios with a later serving commit failed (prod skipped, or failed on the fetch). Green: 62/62 script scenarios; the prod re-run scenario passed before and after. `docs/deploy.md` (ordering guarantees and the rollback procedure) is in this commit.
- [X] T019 [US2] Missing scenarios: a serving revision without a `commit-sha` label deploys; a `git merge-base` error
  other than exit 1 fails the test deploy; an unknown `deploy-status` fails `smoke-test.sh` and `mark-tested.sh`.
  - **Done.** Test-only: the behaviour already existed, so the 4 new scenarios passed at once. To check they can fail, I temporarily broke the four code paths (no-label branch, git error branch, unknown status in both scripts); all 4 failed, and the scripts were restored unchanged.
