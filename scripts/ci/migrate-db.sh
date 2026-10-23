#!/usr/bin/env bash
# Applies the database migrations of the checked-out commit to the Cloud SQL database an environment's committed env
# file names, before the deploy (spec 014, research R3; deploy runbook §3.2). Only `db:migrate`: seeds and resets are
# never run here, and the API refuses them on Cloud SQL anyway.
#
#   migrate-db.sh <env-file>        # deploy/<env>.env.yaml; npm ci must have run (tsx is a dev dependency)
#
# Reads CLOUD_SQL_CONNECTION_NAME, DB_IAM_USER, DB_NAME and CLOUD_SQL_IP_TYPE from the file (KEY: "value" lines, the
# format check-deploy-env.sh enforces). Without CLOUD_SQL_CONNECTION_NAME (a mock environment) it skips. Connects
# through the Cloud SQL connector with IAM auth as the account in GOOGLE_APPLICATION_CREDENTIALS: the runtime account,
# which owns the tables (runbook §2.2). DATABASE_URL is removed and no .env file is read, so nothing but the env file
# chooses the target.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[[ $# -eq 1 ]] || die 'usage: migrate-db.sh <env-file>'
file=$1
[[ -f $file ]] || die "$file: no such file"

# The value of KEY in the env file (its last assignment), or nothing.
value_of() {
  sed -n -E "s/^$1: \"([^\"\\\\]*)\"[[:space:]]*\r?\$/\1/p" "$file" | tail -n 1
}

connection=$(value_of CLOUD_SQL_CONNECTION_NAME)
if [[ -z $connection ]]; then
  echo "$file names no Cloud SQL instance (CLOUD_SQL_CONNECTION_NAME): no migrations to run"
  exit 0
fi
db_user=$(value_of DB_IAM_USER)
db_name=$(value_of DB_NAME)
ip_type=$(value_of CLOUD_SQL_IP_TYPE)
[[ -n $db_user && -n $db_name ]] || die "$file sets CLOUD_SQL_CONNECTION_NAME but not both DB_IAM_USER and DB_NAME"
require_env GOOGLE_APPLICATION_CREDENTIALS
[[ -r $GOOGLE_APPLICATION_CREDENTIALS ]] ||
  die "GOOGLE_APPLICATION_CREDENTIALS names $GOOGLE_APPLICATION_CREDENTIALS, which can't be read"

echo "Migrating database $db_name on $connection as $db_user"
migrate_env=(
  -u DATABASE_URL
  "ENV_FILE=.env.migrate-db-reads-no-file"
  "CLOUD_SQL_CONNECTION_NAME=$connection"
  "DB_IAM_USER=$db_user"
  "DB_NAME=$db_name"
)
if [[ -n $ip_type ]]; then migrate_env+=("CLOUD_SQL_IP_TYPE=$ip_type"); fi
env "${migrate_env[@]}" npm run db:migrate
