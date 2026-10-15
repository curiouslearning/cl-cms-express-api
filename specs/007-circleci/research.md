# Research: CircleCI pipeline to Cloud Run

## R1. GCP login: explicit `gcloud`, no orb

- **Decision**: `scripts/ci/gcp-auth.sh` writes `$CIRCLE_OIDC_TOKEN` to a file in a fresh `mktemp -d` directory
  (`umask 077`), runs `gcloud iam workload-identity-pools create-cred-config
  projects/$GOOGLE_PROJECT_NUMBER/locations/global/workloadIdentityPools/$OIDC_WIP_ID/providers/$OIDC_WIP_PROVIDER_ID
  --service-account=$OIDC_SERVICE_ACCOUNT_EMAIL --credential-source-file=<token file> --output-file=<cred file>`,
  then `gcloud auth login --cred-file=<cred file>` and `gcloud config set project $GOOGLE_PROJECT_ID`, and proves the
  login with `gcloud auth print-access-token > /dev/null`.
- **Rationale**: every step is visible in the log and in the repository; no dependence on orb parameter names. The
  context variable names are those cms.md §7.8.4 already asks the user to create.
- **Alternatives**: `circleci/gcp-cli` orb in OIDC mode (cms.md §3). Rejected only because its parameter names and
  defaults would have to be checked against a pinned version without a live run; nothing in the user's setup depends
  on the orb.
- `$CIRCLE_OIDC_TOKEN` (not `_V2`): its audience is the CircleCI organization ID, which is what the provider allows
  (`--allowed-audiences=$CIRCLECI_ORG_ID`, cms.md §7.7). CircleCI only issues it to jobs that use a context, and the
  provider's attribute condition requires the environment's context ID, so every GCP job uses the context.

## R2. Images and pins

- `cimg/node:22.23.3` (latest 22.x on Docker Hub, 2026-09-23) for `gates`.
- `cimg/gcp:2026.10.1` (2026-10-02) for GCP jobs. It is `cimg/deploy:2026.10-node` plus `google-cloud-cli` from
  Google's apt repository, so it has `gcloud`, the Docker CLI with buildx, `curl` and Node. The `gcloud` version is
  fixed by the image tag and printed by `gcp-auth.sh`.
- `setup_remote_docker` `version: docker29` (CircleCI's explicit Docker 29 tag; `default`/`edge` float).
- `crane` v0.22.1, `go-containerregistry_Linux_x86_64.tar.gz`, SHA-256
  `0ab7a1d6932a213aed964ce97666c3077fe691c8606413674a8b3e0b9ec4cda0` (from the release's `checksums.txt`).
- `docker build --platform linux/amd64 --provenance=false`: Cloud Run runs amd64, and without attestations the push
  is a single image manifest, so the recorded digest is the image itself.

## R3. Deploy options

- `gcloud run deploy` (GA) supports `--startup-probe` and `--liveness-probe` with `httpGet.path`, `httpGet.port`,
  `initialDelaySeconds`, `timeoutSeconds`, `periodSeconds`, `failureThreshold` (gcloud reference, checked
  2026-10-07). Used: startup on `/health/ready` every 5 s, 3 s timeout, 24 failures (2 minutes); liveness on
  `/health/live` every 30 s, 3 s timeout, 3 failures.
- `--env-vars-file` replaces all environment variables, so the committed file is the whole runtime configuration
  (apart from `PORT`, which `--port 3000` sets). Values must be strings, so the check requires quotes.
- `--no-allow-unauthenticated` / `--allow-unauthenticated` need `run.services.setIamPolicy` on an existing service,
  which `roles/run.developer` does not include; gcloud then only prints a warning and the deploy succeeds. The script
  therefore verifies the outcome with `gcloud run services get-iam-policy` (allowed by `roles/run.developer`) and
  fails if the policy does not match the requested access.
- `--labels=managed-by=circleci,commit-sha=<sha>` records what is running.

## R4. Identity token for the smoke test

- **Decision**: `POST https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/$OIDC_SERVICE_ACCOUNT_EMAIL:generateIdToken`
  with `{"audience": "<run.app URL>", "includeEmail": true}`, authorised by `gcloud auth print-access-token` (the
  deployer's own token, because the credential file impersonates it). The header is passed to `curl` from a file
  (`-H @file`), so the token is never on a command line.
- **Requirement**: the deployer needs `iam.serviceAccounts.getOpenIdToken` on itself:
  `roles/iam.serviceAccountOpenIdTokenCreator` granted to the deployer on the deployer account. This is not in
  cms.md §7.6; `docs/deploy.md` lists it.
- **Alternatives**: `gcloud auth print-identity-token --audiences=…`. Whether gcloud mints identity tokens from an
  external-account credential file with impersonation could not be confirmed without a live run, so the REST call
  (documented, deterministic) is used.
- A public service (prod after phase C) is smoke-tested without a token, so the prod deployer does not need this role.
- **Unverified until the first live run**: the whole of R4.

## R5. Promotion test → prod

- **Decision**: `crane digest $SOURCE_AR_REPO/api:$CIRCLE_SHA1`, `crane copy $SOURCE_AR_REPO/api@<digest>
  $AR_REPO/api:$CIRCLE_SHA1`, `crane tag … $CIRCLE_TAG`, then `crane digest` of the destination must equal the
  source. Registry login with `crane auth login <host> -u oauth2accesstoken --password-stdin` into a temporary
  `DOCKER_CONFIG`.
- **Changed by QA follow-up T011**: the source is `$SOURCE_AR_REPO/api:tested-$CIRCLE_SHA1` (set by `mark-tested.sh` after
  `smoke-test-test`), the destination digest is verified before the release tag is added, and crane is installed by
  `install-crane.sh` so the promotion can be tested with a stub.
- **Alternatives**: `gcloud artifacts docker tags add` (same repository only); `docker pull/tag/push` (needs remote
  Docker and may re-encode the manifest).

## R6. Publishing and the digest

- Registry login: `gcloud auth print-access-token | docker login -u oauth2accesstoken --password-stdin https://<host>`
  into a temporary `DOCKER_CONFIG`; no credential helper on `PATH` needed.
- Digest: `gcloud artifacts docker images describe $AR_REPO/api:$CIRCLE_SHA1 --format='value(image_summary.digest)'`,
  validated against `^sha256:[0-9a-f]{64}$`. The registry is the source of truth, not the local daemon.
- `publish-image` rebuilds the image rather than reusing the `gates` build: `gates` runs without a context (it also
  runs on branches), and moving a ~200 MB tarball through the workspace costs more than a cached rebuild.

## R7. Test results

- `npm run test:coverage -- --ci --reporters=default --reporters=jest-junit` with
  `JEST_JUNIT_OUTPUT_DIR=reports/junit`; `store_test_results` uploads it. Local runs are unchanged (the reporter is
  only named on the CI command line).
