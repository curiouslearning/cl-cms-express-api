#!/usr/bin/env bash
# Prod release: copies the image that main published AND smoke-tested in test for this commit
# ($SOURCE_AR_REPO/api:tested-$CIRCLE_SHA1, set by mark-tested.sh) into the prod registry, by digest, without
# rebuilding. Checks the copied digest, then adds the release tag, and writes $AR_REPO/api@<digest> to
# <workspace-dir>/image-ref. Run gcp-auth.sh and install-crane.sh first (prod context; the prod deployer may read
# the test registry).
#
#   promote-image.sh <workspace-dir>
set -euo pipefail
script_dir=$(dirname "${BASH_SOURCE[0]}")
. "$script_dir/lib.sh"

[[ $# -eq 1 ]] || die 'usage: promote-image.sh <workspace-dir>'
workspace=$1

# Fail before copying anything if the prod deploy would be refused anyway (today: mock sign-in).
bash "$script_dir/check-deploy-env.sh" deploy/prod.env.yaml prod public

require_env SOURCE_AR_REPO AR_REPO CIRCLE_SHA1
[[ $CIRCLE_SHA1 =~ ^[0-9a-f]{40}$ ]] || die "CIRCLE_SHA1 is not a commit hash: $CIRCLE_SHA1"
command -v crane >/dev/null || die "crane is not on PATH: run scripts/ci/install-crane.sh first"

# Registry logins with a short-lived access token, in a private Docker config removed when the script exits.
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
DOCKER_CONFIG="$tmp/docker"
export DOCKER_CONFIG
mkdir -p "$DOCKER_CONFIG"
for host in $(printf '%s\n' "${SOURCE_AR_REPO%%/*}" "${AR_REPO%%/*}" | sort -u); do
  access_token=$(gcloud auth print-access-token) || die "could not get an access token (did gcp-auth.sh run?)"
  printf '%s' "$access_token" | crane auth login "$host" --username oauth2accesstoken --password-stdin
  unset access_token
done

tested="$SOURCE_AR_REPO/api:tested-$CIRCLE_SHA1"
digest=$(crane digest "$tested") ||
  die "$tested not found: only commits whose image passed smoke-test-test on main can be released"
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || die "unexpected digest for $tested: $digest"

destination="$AR_REPO/api:$CIRCLE_SHA1"
crane copy "$SOURCE_AR_REPO/api@$digest" "$destination"
copied=$(crane digest "$destination")
[[ $copied == "$digest" ]] || die "the digest changed during the copy ($digest became $copied); no release tag added"

if [[ -n ${CIRCLE_TAG:-} ]]; then
  crane tag "$AR_REPO/api@$digest" "$CIRCLE_TAG"
fi

mkdir -p "$workspace"
printf '%s\n' "$AR_REPO/api@$digest" >"$workspace/image-ref"
echo "Promoted $tested to $AR_REPO/api@$digest"
