#!/usr/bin/env bash
# Builds the API image, pushes $AR_REPO/api:$CIRCLE_SHA1 and writes the pushed image's reference by digest
# ($AR_REPO/api@sha256:...) to <workspace-dir>/image-ref for the deploy job. Run gcp-auth.sh first.
#
#   publish-image.sh <workspace-dir>
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[[ $# -eq 1 ]] || die 'usage: publish-image.sh <workspace-dir>'
workspace=$1
require_env AR_REPO CIRCLE_SHA1

registry=${AR_REPO%%/*}
image="$AR_REPO/api:$CIRCLE_SHA1"

# Registry login with a short-lived access token, kept in a private Docker config for this script only and removed
# when it exits.
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
DOCKER_CONFIG="$tmp/docker"
export DOCKER_CONFIG
mkdir -p "$DOCKER_CONFIG"
gcloud auth print-access-token | docker login --username oauth2accesstoken --password-stdin "https://$registry"

# linux/amd64 is what Cloud Run runs. Without provenance attestations the push is a single image manifest, so the
# digest recorded below is the image itself.
docker build --platform linux/amd64 --provenance=false \
  --label "org.opencontainers.image.revision=$CIRCLE_SHA1" \
  --label "org.opencontainers.image.source=${CIRCLE_REPOSITORY_URL:-}" \
  --tag "$image" .
docker push "$image"

# The registry, not the local daemon, is the source of truth for the digest.
digest=$(gcloud artifacts docker images describe "$image" --format='value(image_summary.digest)')
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || die "could not read the digest of $image (got '$digest')"

mkdir -p "$workspace"
printf '%s\n' "$AR_REPO/api@$digest" >"$workspace/image-ref"
echo "Published $AR_REPO/api@$digest"
