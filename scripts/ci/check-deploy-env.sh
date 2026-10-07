#!/usr/bin/env bash
# Checks a deploy env file (deploy/<env>.env.yaml) before it reaches Cloud Run. Runs before every deploy and before
# a prod image promotion; needs no GCP access.
#
#   check-deploy-env.sh <env-file> <test|prod> <private|public>
#
# Format: blank lines, comments, or KEY: "value" (gcloud's --env-vars-file needs string values). No duplicate keys,
# no keys Cloud Run sets itself (PORT, K_*), NODE_ENV must be "production".
# Safety rules (spec 007, FR-007). Mock sign-in is ON when AUTH_PROVIDER is "mock" or missing (the API's default),
# or ALLOW_MOCK_AUTH is "true"/"1". Then:
#   - the service must be deployed private (mock sign-in trusts a request header);
#   - a prod deploy is never allowed.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage='usage: check-deploy-env.sh <env-file> <test|prod> <private|public>'
[[ $# -eq 3 ]] || die "$usage"
file=$1
env=$2
access=$3
case $env in test | prod) ;; *) die "$usage" ;; esac
case $access in private | public) ;; *) die "$usage" ;; esac
[[ -f $file ]] || die "$file: no such file"

declare -A values=()
line_re='^([A-Z][A-Z0-9_]*): "([^"\]*)"[[:space:]]*$'
ignored_re='^[[:space:]]*(#.*)?$'
line_no=0
while IFS= read -r line || [[ -n $line ]]; do
  line_no=$((line_no + 1))
  line=${line%$'\r'}
  [[ $line =~ $ignored_re ]] && continue
  [[ $line =~ $line_re ]] || die "$file:$line_no: expected KEY: \"value\" (value quoted), got: $line"
  key=${BASH_REMATCH[1]}
  value=${BASH_REMATCH[2]}
  [[ -z ${values[$key]+set} ]] || die "$file:$line_no: duplicate key $key"
  case $key in
    PORT | K_SERVICE | K_REVISION | K_CONFIGURATION) die "$file:$line_no: $key is set by Cloud Run; remove it" ;;
  esac
  values[$key]=$value
done <"$file"

[[ ${values[NODE_ENV]-} == production ]] ||
  die "$file: NODE_ENV must be \"production\" (development mode allows mock sign-in without ALLOW_MOCK_AUTH)"

auth_provider=${values[AUTH_PROVIDER]-mock}
allow_mock=${values[ALLOW_MOCK_AUTH]-false}
mock_auth=off
if [[ $auth_provider == mock || $allow_mock == true || $allow_mock == 1 ]]; then
  mock_auth=on
fi
setting="AUTH_PROVIDER=$auth_provider, ALLOW_MOCK_AUTH=$allow_mock"

if [[ $mock_auth == on && $env == prod ]]; then
  die "$file: mock sign-in is on ($setting); it is never allowed in prod"
fi
if [[ $mock_auth == on && $access != private ]]; then
  die "$file: mock sign-in is on ($setting), so the service must be deployed private, not $access"
fi

echo "$file: OK for $env ($access access, mock sign-in $mock_auth)"
