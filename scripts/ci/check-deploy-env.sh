#!/usr/bin/env bash
# Checks a deploy env file (deploy/<env>.env.yaml) before it reaches Cloud Run. Runs before every deploy and before
# a prod image promotion; needs no GCP access.
#
#   check-deploy-env.sh <env-file> <development|test|prod> <private|public>
#
# development follows the test rules (spec 014): mock sign-in only on a private service; only prod has the prod rules.
#
# Format: blank lines, comments, or KEY: "value" (gcloud's --env-vars-file needs string values). No duplicate keys,
# only variables the API reads (allowed_keys), no secret (secret_keys: Secret Manager mounts them), nothing Cloud Run
# sets itself (PORT, K_*), NODE_ENV "production".
#
# Safety rules (spec 007, FR-007). The check fails closed: a sign-in setting it does not recognise is refused.
#   AUTH_PROVIDER    missing or "mock" -> mock sign-in ON; a real provider ("firebase") -> off; anything else refused.
#   ALLOW_MOCK_AUTH  missing, "false" or "0" -> off; "true" or "1" -> ON; anything else refused.
# Mock sign-in is ON if either says so. Then the service must be deployed private, and a prod deploy is never allowed.
#   CMS_DEPLOYMENT   "test" seeds test admins into the allowlist (MIGRATION.md M23): prod accepts only "production" or none.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

# Variables the API reads (src/config/env.ts ENV_KEYS) minus PORT (Cloud Run sets it), ENV_FILE (no file in the
# image) and the secrets below. Kept in step with the code by src/shared/runtime/__tests__/deploy-env.service.feature.
allowed_keys=(NODE_ENV OBJECT_STORE_DIR OBJECT_STORE_DRIVER GCS_CMS_BUCKET DATA_SOURCE CORS_ORIGINS PUBLIC_API_BASE TRUST_PROXY AUTH_PROVIDER ALLOW_MOCK_AUTH LOG_LEVEL RATE_LIMIT_ENABLED RATE_LIMIT_MAX RATE_LIMIT_AUTH_MAX SHUTDOWN_TIMEOUT_MS PG_POOL_MAX PG_POOL_IDLE_MS PG_POOL_CONNECT_TIMEOUT_MS FIREBASE_PROJECT_ID FIREBASE_WEB_API_KEY FIREBASE_AUTH_DOMAIN FIREBASE_TENANT_ID CMS_DEPLOYMENT DATABASE_PASSWORD_FILE CLOUD_SQL_CONNECTION_NAME DB_IAM_USER DB_NAME CLOUD_SQL_IP_TYPE)
# Variables the API reads that hold secrets: they come from Secret Manager, never from a committed env file.
secret_keys=(DATABASE_URL)
# Sign-in providers the API defines (src/features/session AUTH_PROVIDERS), split by whether they are mock sign-in.
mock_providers=(mock)
real_providers=(firebase)

usage='usage: check-deploy-env.sh <env-file> <development|test|prod> <private|public>'
[[ $# -eq 3 ]] || die "$usage"
file=$1
env=$2
access=$3
case $env in development | test | prod) ;; *) die "$usage" ;; esac
case $access in private | public) ;; *) die "$usage" ;; esac
[[ -f $file ]] || die "$file: no such file"

# True if $1 is exactly one of the remaining arguments.
one_of() {
  local item
  for item in "${@:2}"; do
    [[ $1 == "$item" ]] && return 0
  done
  return 1
}

declare -A values=()
line_re='^([A-Z][A-Z0-9_]*): "([^"\\]*)"[[:space:]]*$'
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
  [[ $key == PORT || $key == K_* ]] && die "$file:$line_no: $key is set by Cloud Run; remove it"
  one_of "$key" "${secret_keys[@]}" &&
    die "$file:$line_no: $key is a secret; mount it from Secret Manager, never in a deploy env file"
  one_of "$key" "${allowed_keys[@]}" ||
    die "$file:$line_no: $key is not a variable the API reads in Cloud Run (allowed: ${allowed_keys[*]})"
  values[$key]=$value
done <"$file"

[[ ${values[NODE_ENV]-} == production ]] ||
  die "$file: NODE_ENV must be \"production\" (development mode allows mock sign-in without ALLOW_MOCK_AUTH)"

mock_auth=off
if [[ -z ${values[AUTH_PROVIDER]+set} ]]; then
  auth_provider='(missing: the API defaults to mock)'
  mock_auth=on
else
  auth_provider=${values[AUTH_PROVIDER]}
  if one_of "$auth_provider" "${mock_providers[@]}"; then
    mock_auth=on
  elif ! one_of "$auth_provider" "${real_providers[@]}"; then
    die "$file: AUTH_PROVIDER must be one of: ${mock_providers[*]} ${real_providers[*]} (got \"$auth_provider\")"
  fi
fi

allow_mock=${values[ALLOW_MOCK_AUTH]-false}
case ${values[ALLOW_MOCK_AUTH]-false} in
  false | 0) ;;
  true | 1) mock_auth=on ;;
  *) die "$file: ALLOW_MOCK_AUTH must be one of: true 1 false 0 (got \"$allow_mock\")" ;;
esac
setting="AUTH_PROVIDER=$auth_provider, ALLOW_MOCK_AUTH=$allow_mock"

# Fails closed: in prod only the exact value "production" (or no line) passes; " test", "TEST", "" and the rest are
# refused, because the API seeds the test admins for "test" (MIGRATION.md M23).
if [[ $env == prod && -n ${values[CMS_DEPLOYMENT]+set} && ${values[CMS_DEPLOYMENT]} != production ]]; then
  die "$file: CMS_DEPLOYMENT must be exactly \"production\" in prod, or absent (got \"${values[CMS_DEPLOYMENT]}\"); \"test\" adds the test admins to the allowlist"
fi

if [[ $mock_auth == on && $env == prod ]]; then
  die "$file: mock sign-in is on ($setting); it is never allowed in prod"
fi
if [[ $mock_auth == on && $access != private ]]; then
  die "$file: mock sign-in is on ($setting), so the service must be deployed private, not $access"
fi

echo "$file: OK for $env ($access access, mock sign-in $mock_auth)"
