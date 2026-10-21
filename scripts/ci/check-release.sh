#!/usr/bin/env bash
# Checks that a `Deploy release` run may deploy VERSION to ENVIRONMENT, before any credential is issued (spec 014;
# the same checks as cl-cms-app spec 011 research R3, R9). Run from the repository checkout (actions/checkout fetch-depth 0).
#
#   bash scripts/ci/check-release.sh <test|production> <vX.Y.Z>
#
# Every environment: VERSION is vX.Y.Z; the run was started on that tag (GITHUB_REF = refs/tags/VERSION), so the
# environment's tag rule and the WIF condition see the tag; the checked-out commit is the tag's; the tag's commit is on
# origin/main (only released commits deploy).
# production also: the newest GitHub deployment to `test` for that commit has the status `success` (it ran and passed
# its smoke test there). Reads it with `gh api` (GH_TOKEN with deployments: read, GITHUB_REPOSITORY).
# Prints the commit, and writes `sha=<commit>` to $GITHUB_OUTPUT when that is set.

set -euo pipefail

. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage='usage: check-release.sh <test|production> <vX.Y.Z>'
[ "$#" -eq 2 ] || die "$usage"
environment=$1
version=$2
case $environment in test | production) ;; *) die "$usage" ;; esac
[[ $version =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "version '$version' is not vX.Y.Z"
require_env GITHUB_REF

[ "$GITHUB_REF" = "refs/tags/$version" ] ||
  die "this run is on $GITHUB_REF; start 'Deploy release' from the tag $version (Use workflow from → Tags → $version)"

sha=$(git rev-parse --verify --quiet "refs/tags/${version}^{commit}") || die "tag $version not found in this checkout"
head=$(git rev-parse HEAD)
[ "$head" = "$sha" ] || die "the checkout is at $head, not at tag $version ($sha)"

if ! git rev-parse --verify --quiet refs/remotes/origin/main > /dev/null; then
  git fetch --quiet --no-tags origin '+refs/heads/main:refs/remotes/origin/main' || die 'could not fetch main from origin'
fi
git merge-base --is-ancestor "$sha" refs/remotes/origin/main ||
  die "tag $version ($sha) is not on main: only commits released from main are deployed"
printf 'Release %s is commit %s, on main\n' "$version" "$sha"

if [ "$environment" = 'production' ]; then
  require_env GITHUB_REPOSITORY GH_TOKEN
  deployment=$(gh api "repos/${GITHUB_REPOSITORY}/deployments?environment=test&sha=${sha}&per_page=1" --jq '.[0].id // ""') ||
    die 'could not read the test deployments from GitHub'
  [ -n "$deployment" ] || die "$version ($sha) was never deployed to test: deploy it there first"
  [[ $deployment =~ ^[0-9]+$ ]] || die "unexpected deployment id '$deployment'"
  state=$(gh api "repos/${GITHUB_REPOSITORY}/deployments/${deployment}/statuses?per_page=1" --jq '.[0].state // ""') ||
    die "could not read the status of test deployment $deployment"
  [ "$state" = 'success' ] ||
    die "the newest test deployment of $version ($deployment) is '${state:-without a status}', not success: it must pass in test first"
  printf 'Test deployment %s of %s: success\n' "$deployment" "$version"
fi

if [ -n "${GITHUB_OUTPUT:-}" ]; then printf 'sha=%s\n' "$sha" >> "$GITHUB_OUTPUT"; fi
