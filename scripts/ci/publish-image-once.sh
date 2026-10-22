#!/usr/bin/env bash
# Builds and publishes the API image for $GITHUB_SHA only once (spec 014, research R2): when $AR_REPO/api:$GITHUB_SHA
# is already in the registry (an earlier attempt of this release's test deploy pushed it), writes that image's
# reference by digest to <workspace-dir>/image-ref and builds nothing; otherwise runs publish-image.sh. Either way the
# deploy uses one digest per commit. Run the auth action and setup-gcloud first.
#
#   publish-image-once.sh <workspace-dir>
set -euo pipefail
script_dir=$(dirname "${BASH_SOURCE[0]}")
. "$script_dir/lib.sh"

[[ $# -eq 1 ]] || die 'usage: publish-image-once.sh <workspace-dir>'
workspace=$1
require_env AR_REPO GITHUB_SHA
[[ $GITHUB_SHA =~ ^[0-9a-f]{40}$ ]] || die "GITHUB_SHA is not a commit hash: $GITHUB_SHA"
image="$AR_REPO/api:$GITHUB_SHA"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if digest=$(gcloud artifacts docker images describe "$image" --format='value(image_summary.digest)' 2>"$tmp/error"); then
  [[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || die "could not read the digest of $image (got '$digest')"
  mkdir -p "$workspace"
  printf '%s\n' "$AR_REPO/api@$digest" >"$workspace/image-ref"
  echo "Reusing $AR_REPO/api@$digest: $image is already published, so nothing is rebuilt"
  exit 0
fi
# Only "not found" means "build it"; any other error (permissions, network) stops here.
grep -qiE 'not[ _]?found' "$tmp/error" ||
  die "could not look up $image: $(head -c 500 "$tmp/error")"
echo "$image is not published yet: building it"
bash "$script_dir/publish-image.sh" "$workspace"
