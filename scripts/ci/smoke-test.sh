#!/usr/bin/env bash
# Calls /health/ready on the service URL in <workspace-dir>/service-url until it answers 200 (cold starts are
# retried). For a private service the call carries a Google identity token for the deployer, and an unauthenticated
# call must be refused. The revision serving all traffic must be the one in <workspace-dir>/revision (required),
# before and after the check, so a later pipeline's deploy is never tested in this one's name. Run gcp-auth.sh first.
#
#   smoke-test.sh <private|public> <workspace-dir>
#
# SMOKE_ATTEMPTS (default 12) and SMOKE_DELAY_SECONDS (default 5) tune the retries.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage='usage: smoke-test.sh <private|public> <workspace-dir>'
[[ $# -eq 2 ]] || die "$usage"
access=$1
workspace=$2
case $access in private | public) ;; *) die "$usage" ;; esac

# A deploy job that was superseded by a later commit deployed nothing: there is nothing of this pipeline to test.
[[ -f $workspace/deploy-status ]] || die "$workspace/deploy-status not found: the deploy job must run first"
deploy_status=$(<"$workspace/deploy-status")
case $deploy_status in
  superseded)
    echo "The deploy was superseded by a later commit; nothing to smoke-test."
    exit 0
    ;;
  deployed) ;;
  *) die "unknown deploy status in $workspace/deploy-status: $deploy_status" ;;
esac
attempts=${SMOKE_ATTEMPTS:-12}
delay=${SMOKE_DELAY_SECONDS:-5}

[[ -f $workspace/service-url ]] || die "$workspace/service-url not found: the deploy job must run first"
url=$(<"$workspace/service-url")
[[ $url == https://* ]] || die "not a service URL: $url"

[[ -f $workspace/revision ]] || die "$workspace/revision not found: the deploy job must hand on the revision it deployed"
revision=$(<"$workspace/revision")
[[ -n $revision ]] || die "$workspace/revision is empty: the deploy job must hand on the revision it deployed"
require_env CLOUD_RUN_SERVICE GOOGLE_COMPUTE_REGION
[[ $access == private ]] && require_env OIDC_SERVICE_ACCOUNT_EMAIL

# Fails unless the deployed revision still serves all traffic.
check_revision() {
  local serving
  serving=$(gcloud run services describe "$CLOUD_RUN_SERVICE" --region="$GOOGLE_COMPUTE_REGION" \
    --flatten='status.traffic[]' --filter='status.traffic.percent=100' --format='value(status.traffic.revisionName)')
  [[ $serving == "$revision" ]] ||
    die "$CLOUD_RUN_SERVICE serves ${serving:-no single revision}, not $revision: another deploy has replaced it"
}

# Token files live in a private directory removed when the script exits.
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
body="$tmp/body"
auth=()
if [[ $access == private ]]; then
  # An identity token for the deployer with the service URL as audience, from the IAM Credentials API. The deployer
  # needs iam.serviceAccounts.getOpenIdToken on itself (roles/iam.serviceAccountOpenIdTokenCreator; docs/deploy.md).
  # Tokens reach curl through header files, never on a command line.
  access_token=$(gcloud auth print-access-token) ||
    die "could not get an access token for $OIDC_SERVICE_ACCOUNT_EMAIL (did gcp-auth.sh run in this job?)"
  printf 'Authorization: Bearer %s\n' "$access_token" >"$tmp/access-header"
  unset access_token
  token_api="https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${OIDC_SERVICE_ACCOUNT_EMAIL}:generateIdToken"
  response=$(curl -fsS -X POST -H "@$tmp/access-header" -H 'Content-Type: application/json' \
    --data "{\"audience\":\"$url\",\"includeEmail\":true}" "$token_api") ||
    die "could not get an identity token for $OIDC_SERVICE_ACCOUNT_EMAIL" \
      "(it needs roles/iam.serviceAccountOpenIdTokenCreator on itself; see docs/deploy.md)"
  id_token=$(sed -n 's/.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' <<<"$response")
  unset response
  [[ -n $id_token ]] || die "the generateIdToken response has no token"
  printf 'Authorization: Bearer %s\n' "$id_token" >"$tmp/id-header"
  unset id_token
  auth=(-H "@$tmp/id-header")
fi

check_revision

status=000
for ((attempt = 1; attempt <= attempts; attempt++)); do
  status=$(curl -sS -o "$body" -w '%{http_code}' --max-time 20 "${auth[@]}" "$url/health/ready" || true)
  [[ $status == 200 ]] && break
  echo "attempt $attempt/$attempts: /health/ready answered $status"
  if ((attempt < attempts)); then sleep "$delay"; fi
done
if [[ $status != 200 ]]; then
  die "$url/health/ready did not answer 200 after $attempts attempts (last: $status)"
fi
echo "/health/ready: 200 $(cat "$body")"

if [[ $access == private ]]; then
  anonymous=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 "$url/health/ready" || true)
  case $anonymous in
    401 | 403) echo "Unauthenticated call refused ($anonymous): the service is private" ;;
    *) die "$url answered $anonymous to an unauthenticated call; a private service must refuse it (401/403)" ;;
  esac
fi

check_revision
echo "Checked revision $revision at $url"
