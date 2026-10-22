#!/usr/bin/env bash
# Builds the API image, pushes $AR_REPO/api:$GITHUB_SHA and writes the pushed image's reference by digest
# ($AR_REPO/api@sha256:...) to <workspace-dir>/image-ref for request-test-deploy. GITHUB_SHA, GITHUB_SERVER_URL and
# GITHUB_REPOSITORY are set by GitHub Actions; AR_REPO comes from the test Environment. Run the auth action and
# setup-gcloud first (publish-image-once.sh calls this).
#
#   publish-image.sh <workspace-dir>
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[[ $# -eq 1 ]] || die 'usage: publish-image.sh <workspace-dir>'
workspace=$1
require_env AR_REPO GITHUB_SHA GITHUB_SERVER_URL GITHUB_REPOSITORY
[[ $GITHUB_SHA =~ ^[0-9a-f]{40}$ ]] || die "GITHUB_SHA is not a commit hash: $GITHUB_SHA"

registry=${AR_REPO%%/*}
image="$AR_REPO/api:$GITHUB_SHA"

# Registry login with a short-lived access token, kept in a private Docker config for this script only and removed
# when it exits.
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
DOCKER_CONFIG="$tmp/docker"
export DOCKER_CONFIG
mkdir -p "$DOCKER_CONFIG"
gcloud auth print-access-token | docker login --username oauth2accesstoken --password-stdin "https://$registry"

# linux/amd64 is what the test VM runs. Without provenance attestations the push is a single image manifest, so the
# digest recorded below is the image itself.
docker build --platform linux/amd64 --provenance=false \
  --label "org.opencontainers.image.revision=$GITHUB_SHA" \
  --label "org.opencontainers.image.source=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" \
  --tag "$image" .
docker push "$image"

# The registry, not the local daemon, is the source of truth for the digest.
digest=$(gcloud artifacts docker images describe "$image" --format='value(image_summary.digest)')
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || die "could not read the digest of $image (got '$digest')"

mkdir -p "$workspace"
printf '%s\n' "$AR_REPO/api@$digest" >"$workspace/image-ref"
echo "Published $AR_REPO/api@$digest"
