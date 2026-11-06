#!/usr/bin/env bash
# After publish-image on main: asks cl-cms-infra-tofu to deploy this image to test. Clones that repository's main and
# runs ITS scripts/ci/propose-pin.sh, which opens (or updates) the pull request "chore(stack): pin api <sha> for test";
# it auto-merges once the infra checks pass, and that merge is what deploys test (cl-cms-infra-tofu
# docs/ENV-PIPELINE.md). Needs the repository variable INFRA_REPO (owner/name) and the test Environment secret INFRA_REPO_TOKEN,
# which git reads through an askpass helper (never on a command line, never printed). GITHUB_SHA is the commit main
# built (set by GitHub Actions).
#
#   request-test-deploy.sh <workspace-dir>
set -euo pipefail
# shellcheck source=scripts/ci/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[[ $# -eq 1 ]] || die 'usage: request-test-deploy.sh <workspace-dir>'
workspace=$1
require_env INFRA_REPO INFRA_REPO_TOKEN GITHUB_SHA
[[ $INFRA_REPO =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die "INFRA_REPO must be owner/name (got '$INFRA_REPO')"
[[ $GITHUB_SHA =~ ^[0-9a-f]{40}$ ]] || die "GITHUB_SHA is not a commit hash: $GITHUB_SHA"
[[ -f $workspace/image-ref ]] || die "$workspace/image-ref not found: publish-image must run first"
image_ref=$(<"$workspace/image-ref")

umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# shellcheck disable=SC2016 # expanded by the helper, from its environment, not here
printf '#!/bin/sh\nprintf "%%s" "$INFRA_REPO_TOKEN"\n' >"$tmp/askpass"
chmod 700 "$tmp/askpass"
GIT_ASKPASS="$tmp/askpass" GIT_TERMINAL_PROMPT=0 git clone -q --depth 1 --branch "${INFRA_BASE:-main}" \
  "https://x-access-token@github.com/$INFRA_REPO.git" "$tmp/infra"
cd "$tmp/infra"
SOURCE_REPO=${GITHUB_REPOSITORY:-cl-cms-express-api} bash scripts/ci/propose-pin.sh api "$image_ref" "$GITHUB_SHA"
