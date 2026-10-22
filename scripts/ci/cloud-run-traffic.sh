#!/usr/bin/env bash
# Records the revision serving all traffic before a deploy, and moves traffic back to it when something after the deploy
# failed (spec 014, research R4). Run the auth action and setup-gcloud first.
#
#   cloud-run-traffic.sh before <workspace-dir>     # before deploy-cloud-run.sh: <workspace-dir>/previous-revision
#   cloud-run-traffic.sh rollback <workspace-dir>   # after a failure
#
# rollback reads what deploy-cloud-run.sh wrote (deploy-status, revision). It does nothing when nothing was deployed
# (no deploy-status, "superseded"), or when the previous revision already serves. It moves traffic only while the
# revision this job deployed still serves all of it, then checks the previous revision serves. It exits 0 when the
# previous revision serves at the end (or nothing was deployed), non-zero when it can't get there: a first deploy (no
# previous revision), another deploy serving, or gcloud refusing. The job stays failed either way.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage='usage: cloud-run-traffic.sh <before|rollback> <workspace-dir>'
[[ $# -eq 2 ]] || die "$usage"
verb=$1
workspace=$2
case $verb in before | rollback) ;; *) die "$usage" ;; esac
require_env CLOUD_RUN_SERVICE GOOGLE_COMPUTE_REGION
service=$CLOUD_RUN_SERVICE
region=$GOOGLE_COMPUTE_REGION
revision_re='^[a-z][a-z0-9-]*$'

# The revision serving 100% of traffic (as smoke-test.sh:44-50), or nothing when there is no service or no single one.
serving_revision() {
  local existing
  existing=$(gcloud run services list --region="$region" --filter="metadata.name=$service" --format='value(metadata.name)')
  [[ -n $existing ]] || return 0
  gcloud run services describe "$service" --region="$region" \
    --flatten='status.traffic[]' --filter='status.traffic.percent=100' --format='value(status.traffic.revisionName)'
}

case $verb in
  before)
    mkdir -p "$workspace"
    previous=$(serving_revision)
    [[ -z $previous || $previous =~ $revision_re ]] || die "unexpected revision name '$previous'"
    printf '%s\n' "$previous" >"$workspace/previous-revision"
    echo "Serving before the deploy: ${previous:-nothing (no service, or no revision with all traffic)}"
    ;;
  rollback)
    if [[ ! -f $workspace/deploy-status ]]; then
      echo "Nothing was deployed (no $workspace/deploy-status); nothing to roll back."
      exit 0
    fi
    deploy_status=$(<"$workspace/deploy-status")
    case $deploy_status in
      superseded)
        echo "The deploy was superseded; nothing of this run serves, nothing to roll back."
        exit 0
        ;;
      deployed) ;;
      *) die "unknown deploy status in $workspace/deploy-status: $deploy_status" ;;
    esac
    [[ -f $workspace/previous-revision ]] ||
      die "$workspace/previous-revision not found: run 'cloud-run-traffic.sh before' before deploying"
    previous=$(<"$workspace/previous-revision")
    [[ -n $previous ]] || die "nothing to roll back to: $service had no revision serving all traffic before this deploy"
    [[ $previous =~ $revision_re ]] || die "unexpected previous revision '$previous'"
    [[ -f $workspace/revision ]] || die "$workspace/revision not found: deploy-cloud-run.sh writes it with deploy-status"
    deployed=$(<"$workspace/revision")
    serving=$(serving_revision)
    if [[ $serving == "$previous" ]]; then
      echo "$service already serves the previous revision $previous; nothing to roll back."
      exit 0
    fi
    [[ $serving == "$deployed" ]] ||
      die "$service serves ${serving:-no single revision}, which is neither this deploy ($deployed) nor the previous" \
        "revision ($previous): another deploy is serving, so it is left alone"
    echo "Rolling back $service from $deployed to $previous"
    gcloud run services update-traffic "$service" --region="$region" --to-revisions="$previous=100" --quiet
    serving=$(serving_revision)
    [[ $serving == "$previous" ]] || die "after the rollback $service serves ${serving:-no single revision}, not $previous"
    echo "Rolled back: $service serves $previous again"
    ;;
esac
