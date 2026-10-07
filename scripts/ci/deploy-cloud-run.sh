#!/usr/bin/env bash
# Deploys the image in <workspace-dir>/image-ref, by digest, to the Cloud Run service $CLOUD_RUN_SERVICE with the
# committed settings in deploy/<env>.env.yaml, then checks that the service's access matches <access> and writes
# its URL to <workspace-dir>/service-url. Run gcp-auth.sh first.
#
#   deploy-cloud-run.sh <test|prod> <private|public> <max-instances> <workspace-dir>
set -euo pipefail
script_dir=$(dirname "${BASH_SOURCE[0]}")
. "$script_dir/lib.sh"

usage='usage: deploy-cloud-run.sh <test|prod> <private|public> <max-instances> <workspace-dir>'
[[ $# -eq 4 ]] || die "$usage"
env=$1
access=$2
max_instances=$3
workspace=$4
[[ $max_instances =~ ^[1-9][0-9]*$ ]] || die "$usage"
env_file="deploy/$env.env.yaml"

# 1. Safety rules first (mock sign-in only on a private service, never in prod): nothing reaches GCP if they fail.
bash "$script_dir/check-deploy-env.sh" "$env_file" "$env" "$access"

require_env AR_REPO CLOUD_RUN_SERVICE GOOGLE_COMPUTE_REGION RUNTIME_SERVICE_ACCOUNT CIRCLE_SHA1
[[ $CIRCLE_SHA1 =~ ^[0-9a-f]{40}$ ]] || die "CIRCLE_SHA1 is not a commit hash: $CIRCLE_SHA1"

# 2. Only an image pinned by digest, in this environment's registry.
[[ -f $workspace/image-ref ]] || die "$workspace/image-ref not found: publish-image or promote-image must run first"
image_ref=$(<"$workspace/image-ref")
[[ $image_ref == "$AR_REPO/api@"* || $image_ref == "$AR_REPO/api:"* ]] ||
  die "image $image_ref is not in $AR_REPO/api"
[[ ${image_ref#"$AR_REPO/api@"} =~ ^sha256:[0-9a-f]{64}$ ]] ||
  die "image $image_ref must be pinned by digest ($AR_REPO/api@sha256:...)"

if [[ $access == private ]]; then
  access_flag=--no-allow-unauthenticated
else
  access_flag=--allow-unauthenticated
fi

# 3. Deploy. --env-vars-file replaces every environment variable, so the committed file is the whole configuration.
#    The startup probe allows 2 minutes (24 x 5 s) for /health/ready; the liveness probe checks /health/live.
gcloud run deploy "$CLOUD_RUN_SERVICE" \
  --image="$image_ref" \
  --region="$GOOGLE_COMPUTE_REGION" \
  --platform=managed \
  --service-account="$RUNTIME_SERVICE_ACCOUNT" \
  --port=3000 \
  --cpu=1 \
  --memory=1Gi \
  --timeout=300 \
  --min-instances=0 \
  --max-instances="$max_instances" \
  --env-vars-file="$env_file" \
  --startup-probe=httpGet.path=/health/ready,httpGet.port=3000,periodSeconds=5,timeoutSeconds=3,failureThreshold=24 \
  --liveness-probe=httpGet.path=/health/live,httpGet.port=3000,periodSeconds=30,timeoutSeconds=3,failureThreshold=3 \
  --labels="managed-by=circleci,commit-sha=$CIRCLE_SHA1" \
  "$access_flag" \
  --quiet

# 4. gcloud only prints a warning when it cannot change the service's IAM policy (roles/run.developer cannot), so
#    check what is really there.
invokers=$(gcloud run services get-iam-policy "$CLOUD_RUN_SERVICE" --region="$GOOGLE_COMPUTE_REGION" \
  --flatten='bindings[].members' --filter='bindings.role=roles/run.invoker' --format='value(bindings.members)')
anyone=no
all_users=no
while IFS= read -r member; do
  case $member in
    allUsers) anyone=yes all_users=yes ;;
    allAuthenticatedUsers) anyone=yes ;;
  esac
done <<<"$invokers"
if [[ $access == private && $anyone == yes ]]; then
  die "$CLOUD_RUN_SERVICE can be called without signing in (allUsers or allAuthenticatedUsers has" \
    "roles/run.invoker), but it must be private. A project owner must remove that binding:" \
    "gcloud run services remove-iam-policy-binding $CLOUD_RUN_SERVICE --region=$GOOGLE_COMPUTE_REGION" \
    "--member=allUsers --role=roles/run.invoker"
fi
if [[ $access == public && $all_users == no ]]; then
  die "$CLOUD_RUN_SERVICE is not public. A project owner must run once:" \
    "gcloud run services add-iam-policy-binding $CLOUD_RUN_SERVICE --region=$GOOGLE_COMPUTE_REGION" \
    "--member=allUsers --role=roles/run.invoker"
fi

# 5. The service now runs exactly this image; hand its URL to the smoke test.
deployed=$(gcloud run services describe "$CLOUD_RUN_SERVICE" --region="$GOOGLE_COMPUTE_REGION" \
  --format='value(spec.template.spec.containers[0].image)')
[[ $deployed == "$image_ref" ]] || die "the service runs $deployed, expected $image_ref"
url=$(gcloud run services describe "$CLOUD_RUN_SERVICE" --region="$GOOGLE_COMPUTE_REGION" --format='value(status.url)')
[[ $url == https://* ]] || die "could not read the service URL (got '$url')"
printf '%s\n' "$url" >"$workspace/service-url"
echo "Deployed $image_ref to $url ($access)"
