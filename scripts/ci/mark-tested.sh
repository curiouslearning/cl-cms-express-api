#!/usr/bin/env bash
# After smoke-test-test passes: tags the image in <workspace-dir>/image-ref as $AR_REPO/api:tested-$CIRCLE_SHA1 in
# the test registry. promote-image.sh only releases images with that tag, so prod only gets what test ran and
# smoke-tested. Run gcp-auth.sh first (test context).
#
#   mark-tested.sh <workspace-dir>
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[[ $# -eq 1 ]] || die 'usage: mark-tested.sh <workspace-dir>'
workspace=$1

# A deploy job that was superseded by a later commit deployed nothing: its image was not smoke-tested, so it is not marked.
[[ -f $workspace/deploy-status ]] || die "$workspace/deploy-status not found: the deploy job must run first"
deploy_status=$(<"$workspace/deploy-status")
case $deploy_status in
  superseded)
    echo "The deploy was superseded by a later commit; not marking this image tested."
    exit 0
    ;;
  deployed) ;;
  *) die "unknown deploy status in $workspace/deploy-status: $deploy_status" ;;
esac
require_env AR_REPO CIRCLE_SHA1
[[ $CIRCLE_SHA1 =~ ^[0-9a-f]{40}$ ]] || die "CIRCLE_SHA1 is not a commit hash: $CIRCLE_SHA1"

[[ -f $workspace/image-ref ]] || die "$workspace/image-ref not found: publish-image must run first"
image_ref=$(<"$workspace/image-ref")
[[ $image_ref == "$AR_REPO/api@"* && ${image_ref#"$AR_REPO/api@"} =~ ^sha256:[0-9a-f]{64}$ ]] ||
  die "image $image_ref must be pinned by digest ($AR_REPO/api@sha256:...)"

tested="$AR_REPO/api:tested-$CIRCLE_SHA1"
gcloud artifacts docker tags add "$image_ref" "$tested" --quiet
echo "Marked $image_ref as $tested"
