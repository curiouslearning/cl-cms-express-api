#!/usr/bin/env bash
# Deploys the image in <workspace-dir>/image-ref, by digest, to the Cloud Run service $CLOUD_RUN_SERVICE with the
# committed settings in deploy/<env>.env.yaml. Run gcp-auth.sh first.
#
#   deploy-cloud-run.sh <development|test|prod> <private|public> <max-instances> <workspace-dir>
#
# development behaves as test (spec 014): the superseded check applies, and only prod deploys an older commit.
#
# The new revision only gets traffic once everything is checked:
#   1. the env file passes the safety rules (check-deploy-env.sh);
#   2. an existing service's IAM policy already matches <access> (roles/run.developer cannot change it, so a
#      mismatch would otherwise go live);
#   3. an existing service is deployed with --no-traffic; the new revision must be the latest ready one and run
#      exactly the image digest; the IAM policy is checked again; then traffic moves to that revision;
#   4. after the move the IAM policy is checked once more.
# A first deploy (no service yet) creates the service private (--no-allow-unauthenticated is the safe default).
#
# Later commits win in test: when the revision serving an existing test service was deployed from a later commit
# (its commit-sha label is a descendant of $CIRCLE_SHA1), this pipeline is superseded. The deploy is skipped and the
# job succeeds. Prod is different: an approved release tag always deploys, even an older commit, because that is how
# prod is rolled back. The job then logs "Rolling back from <serving revision> (<sha>) to <sha>".
#
# Writes <workspace-dir>/deploy-status ("deployed" or "superseded"), and on a deploy the service URL and the revision
# name to <workspace-dir>/service-url and <workspace-dir>/revision (empty files when superseded, so the job can
# always persist them). smoke-test.sh and mark-tested.sh do nothing for a superseded deploy.
set -euo pipefail
script_dir=$(dirname "${BASH_SOURCE[0]}")
. "$script_dir/lib.sh"

usage='usage: deploy-cloud-run.sh <development|test|prod> <private|public> <max-instances> <workspace-dir>'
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
service=$CLOUD_RUN_SERVICE
region=$GOOGLE_COMPUTE_REGION

# Only an image pinned by digest, in this environment's registry.
[[ -f $workspace/image-ref ]] || die "$workspace/image-ref not found: publish-image or promote-image must run first"
image_ref=$(<"$workspace/image-ref")
[[ $image_ref == "$AR_REPO/api@"* || $image_ref == "$AR_REPO/api:"* ]] ||
  die "image $image_ref is not in $AR_REPO/api"
[[ ${image_ref#"$AR_REPO/api@"} =~ ^sha256:[0-9a-f]{64}$ ]] ||
  die "image $image_ref must be pinned by digest ($AR_REPO/api@sha256:...)"

# Fails unless the service's invoker bindings match the requested access. $1 says when the check runs.
check_access() {
  local when=$1 invokers member anyone=no all_users=no
  invokers=$(gcloud run services get-iam-policy "$service" --region="$region" \
    --flatten='bindings[].members' --filter='bindings.role=roles/run.invoker' --format='value(bindings.members)')
  while IFS= read -r member; do
    case $member in
      allUsers) anyone=yes all_users=yes ;;
      allAuthenticatedUsers) anyone=yes ;;
    esac
  done <<<"$invokers"
  if [[ $access == private && $anyone == yes ]]; then
    die "$when: $service can be called without signing in (allUsers or allAuthenticatedUsers has" \
      "roles/run.invoker), but it must be private. A project owner must remove that binding:" \
      "gcloud run services remove-iam-policy-binding $service --region=$region" \
      "--member=allUsers --role=roles/run.invoker (or --member=allAuthenticatedUsers)"
  fi
  if [[ $access == public && $all_users == no ]]; then
    die "$when: $service is not public. A project owner must run once:" \
      "gcloud run services add-iam-policy-binding $service --region=$region" \
      "--member=allUsers --role=roles/run.invoker"
  fi
}

# Exits 0 (skipping the deploy) when the serving revision comes from a later commit than this pipeline's.
# In test, exits 0 (skipping the deploy) when the serving revision comes from a later commit. In prod, only logs a
# rollback to an older commit, and never stops the deploy.
skip_if_superseded() {
  local serving serving_sha status
  serving=$(gcloud run services describe "$service" --region="$region" \
    --flatten='status.traffic[]' --filter='status.traffic.percent=100' --format='value(status.traffic.revisionName)')
  [[ -n $serving ]] || return 0
  serving_sha=$(gcloud run revisions describe "$serving" --region="$region" --format='value(metadata.labels.commit-sha)')
  if [[ ! $serving_sha =~ ^[0-9a-f]{40}$ ]]; then
    echo "Note: $serving has no commit-sha label, so its commit cannot be compared; deploying."
    return 0
  fi
  [[ $serving_sha != "$CIRCLE_SHA1" ]] || return 0
  if ! git cat-file -e "$serving_sha^{commit}" 2>/dev/null && ! git fetch --quiet origin "$serving_sha"; then
    if [[ $env == prod ]]; then
      echo "Note: cannot fetch commit $serving_sha (served by $serving) to compare it; deploying the approved release."
      return 0
    fi
    die "cannot fetch commit $serving_sha (served by $serving) to compare it with $CIRCLE_SHA1;" \
      "refusing to deploy what may be an older commit"
  fi
  status=0
  git merge-base --is-ancestor "$CIRCLE_SHA1" "$serving_sha" || status=$?
  if [[ $env == prod ]]; then
    case $status in
      0) echo "Rolling back from $serving ($serving_sha) to $CIRCLE_SHA1: the approved release is an older commit." ;;
      1) ;;
      *) echo "Note: git merge-base failed ($status) comparing $CIRCLE_SHA1 with $serving_sha; deploying the approved release." ;;
    esac
    return 0
  fi
  case $status in
    0)
      echo "Superseded: $service already serves $serving ($serving_sha), a later commit than $CIRCLE_SHA1." \
        "Skipping the deploy; the smoke test and mark-tested skip too."
      printf 'superseded\n' >"$workspace/deploy-status"
      : >"$workspace/service-url"
      : >"$workspace/revision"
      exit 0
      ;;
    1) ;;
    *) die "git merge-base failed ($status) comparing $CIRCLE_SHA1 with $serving_sha" ;;
  esac
}

# 2. An existing service: in test, skip when a later commit already serves it (in prod, log a rollback); then require
#    the right access before anything new is deployed.
existing=$(gcloud run services list --region="$region" --filter="metadata.name=$service" --format='value(metadata.name)')
traffic_args=()
if [[ -n $existing ]]; then
  skip_if_superseded
  check_access 'before deploying'
  traffic_args=(--no-traffic)
fi

if [[ $access == private ]]; then
  access_flag=--no-allow-unauthenticated
else
  access_flag=--allow-unauthenticated
fi

# 3. Deploy. --env-vars-file replaces every environment variable, so the committed file is the whole configuration.
#    The startup probe allows 2 minutes (24 x 5 s) for /health/ready; the liveness probe checks /health/live.
gcloud run deploy "$service" \
  --image="$image_ref" \
  --region="$region" \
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
  "${traffic_args[@]}" \
  "$access_flag" \
  --quiet

revision=$(gcloud run services describe "$service" --region="$region" --format='value(status.latestCreatedRevisionName)')
ready=$(gcloud run services describe "$service" --region="$region" --format='value(status.latestReadyRevisionName)')
[[ -n $revision ]] || die "could not read the new revision of $service"
[[ $revision == "$ready" ]] || die "revision $revision is not ready (latest ready: ${ready:-none})"
revision_image=$(gcloud run revisions describe "$revision" --region="$region" --format='value(spec.containers[0].image)')
[[ $revision_image == "$image_ref" ]] ||
  die "revision $revision runs $revision_image, expected $image_ref (did another deploy run at the same time?)"

if [[ -n $existing ]]; then
  check_access 'before moving traffic'
  gcloud run services update-traffic "$service" --region="$region" --to-revisions="$revision=100" --quiet
fi

# 4. What is live now.
check_access 'after deploying'
url=$(gcloud run services describe "$service" --region="$region" --format='value(status.url)')
[[ $url == https://* ]] || die "could not read the service URL (got '$url')"
printf '%s\n' "$url" >"$workspace/service-url"
printf '%s\n' "$revision" >"$workspace/revision"
printf 'deployed\n' >"$workspace/deploy-status"
echo "Deployed $image_ref as $revision to $url ($access)"
