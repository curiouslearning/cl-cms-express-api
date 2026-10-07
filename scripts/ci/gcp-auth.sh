#!/usr/bin/env bash
# Logs gcloud in to Google Cloud without a key: CircleCI's OIDC token is exchanged through Workload Identity
# Federation and the deployer account ($OIDC_SERVICE_ACCOUNT_EMAIL) is impersonated.
#
# CircleCI only issues CIRCLE_OIDC_TOKEN to jobs that use a context, and the GCP provider only trusts tokens that carry
# the environment's context ID, so every job that runs this must use cl-cms-test or cl-cms-prod. See docs/deploy.md.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[[ -n ${CIRCLE_OIDC_TOKEN:-} ]] ||
  die "CIRCLE_OIDC_TOKEN is not set: the job must use a CircleCI context (cl-cms-test or cl-cms-prod)"
require_env GOOGLE_PROJECT_ID GOOGLE_PROJECT_NUMBER OIDC_WIP_ID OIDC_WIP_PROVIDER_ID OIDC_SERVICE_ACCOUNT_EMAIL

gcloud --version | sed -n 1p

# A private directory for the token and the credential config. gcloud re-reads the token file whenever it refreshes
# its access token, so both stay for the rest of the job; the job's container is discarded afterwards.
umask 077
cred_dir=$(mktemp -d)
token_file="$cred_dir/oidc-token"
cred_file="$cred_dir/credentials.json"
printf '%s' "$CIRCLE_OIDC_TOKEN" >"$token_file"

provider="projects/${GOOGLE_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${OIDC_WIP_ID}/providers/${OIDC_WIP_PROVIDER_ID}"
gcloud iam workload-identity-pools create-cred-config "$provider" \
  --service-account="$OIDC_SERVICE_ACCOUNT_EMAIL" \
  --credential-source-file="$token_file" \
  --output-file="$cred_file"
gcloud auth login --cred-file="$cred_file" --quiet
gcloud config set project "$GOOGLE_PROJECT_ID" --quiet

# Fail here, rather than in a later step, if the token exchange or the impersonation is refused.
gcloud auth print-access-token >/dev/null
echo "Logged in to $GOOGLE_PROJECT_ID as $OIDC_SERVICE_ACCOUNT_EMAIL"
