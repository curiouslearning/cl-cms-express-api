#!/usr/bin/env bash
# Prod release: copies the image that main published to the test registry for this commit
# ($SOURCE_AR_REPO/api:$CIRCLE_SHA1) into the prod registry, by digest, without rebuilding. Tags it with the commit
# and the release tag, checks the digest did not change, and writes $AR_REPO/api@<digest> to
# <workspace-dir>/image-ref. Run gcp-auth.sh first (prod context; the prod deployer may read the test registry).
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

# crane (go-containerregistry), pinned and checksum-verified.
crane_version=v0.22.1
crane_sha256=0ab7a1d6932a213aed964ce97666c3077fe691c8606413674a8b3e0b9ec4cda0
umask 077
tmp=$(mktemp -d)
curl -fsSL -o "$tmp/crane.tar.gz" \
  "https://github.com/google/go-containerregistry/releases/download/$crane_version/go-containerregistry_Linux_x86_64.tar.gz"
echo "$crane_sha256  $tmp/crane.tar.gz" | sha256sum --check --strict -
tar -xzf "$tmp/crane.tar.gz" -C "$tmp" crane
crane="$tmp/crane"

# Registry logins with a short-lived access token, in a private Docker config for this script only.
DOCKER_CONFIG="$tmp/docker"
export DOCKER_CONFIG
mkdir -p "$DOCKER_CONFIG"
for host in $(printf '%s\n' "${SOURCE_AR_REPO%%/*}" "${AR_REPO%%/*}" | sort -u); do
  gcloud auth print-access-token | "$crane" auth login "$host" --username oauth2accesstoken --password-stdin
done

source_image="$SOURCE_AR_REPO/api:$CIRCLE_SHA1"
digest=$("$crane" digest "$source_image") ||
  die "$source_image not found: only commits that main published to test can be released"
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || die "unexpected digest for $source_image: $digest"

"$crane" copy "$SOURCE_AR_REPO/api@$digest" "$AR_REPO/api:$CIRCLE_SHA1"
if [[ -n ${CIRCLE_TAG:-} ]]; then
  "$crane" tag "$AR_REPO/api:$CIRCLE_SHA1" "$CIRCLE_TAG"
fi
copied=$("$crane" digest "$AR_REPO/api:$CIRCLE_SHA1")
[[ $copied == "$digest" ]] || die "the digest changed during the copy ($digest became $copied)"

mkdir -p "$workspace"
printf '%s\n' "$AR_REPO/api@$digest" >"$workspace/image-ref"
echo "Promoted $source_image to $AR_REPO/api@$digest"
