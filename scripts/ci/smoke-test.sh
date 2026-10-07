#!/usr/bin/env bash
# Calls /health/ready on the service URL in <workspace-dir>/service-url until it answers 200 (cold starts are
# retried). For a private service the call carries a Google identity token for the deployer, and an unauthenticated
# call must be refused. Run gcp-auth.sh first.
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
attempts=${SMOKE_ATTEMPTS:-12}
delay=${SMOKE_DELAY_SECONDS:-5}

[[ -f $workspace/service-url ]] || die "$workspace/service-url not found: the deploy job must run first"
url=$(<"$workspace/service-url")
[[ $url == https://* ]] || die "not a service URL: $url"

umask 077
tmp=$(mktemp -d)
body="$tmp/body"
auth=()
if [[ $access == private ]]; then
  require_env OIDC_SERVICE_ACCOUNT_EMAIL
  # An identity token for the deployer with the service URL as audience, from the IAM Credentials API. The deployer
  # needs iam.serviceAccounts.getOpenIdToken on itself (roles/iam.serviceAccountOpenIdTokenCreator; docs/deploy.md).
  # Tokens reach curl through header files, never on a command line.
  printf 'Authorization: Bearer %s\n' "$(gcloud auth print-access-token)" >"$tmp/access-header"
  token_api="https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${OIDC_SERVICE_ACCOUNT_EMAIL}:generateIdToken"
  response=$(curl -fsS -X POST -H "@$tmp/access-header" -H 'Content-Type: application/json' \
    --data "{\"audience\":\"$url\",\"includeEmail\":true}" "$token_api") ||
    die "could not get an identity token for $OIDC_SERVICE_ACCOUNT_EMAIL" \
      "(it needs roles/iam.serviceAccountOpenIdTokenCreator on itself; see docs/deploy.md)"
  id_token=$(sed -n 's/.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' <<<"$response")
  [[ -n $id_token ]] || die "the generateIdToken response has no token"
  printf 'Authorization: Bearer %s\n' "$id_token" >"$tmp/id-header"
  auth=(-H "@$tmp/id-header")
fi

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
