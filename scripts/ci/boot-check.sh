#!/usr/bin/env bash
# Builds the server and proves the built artefact boots (constitution Principle VI; spec 074): starts
# `node dist/server.js` on the in-memory data source, with the image's NODE_ENV=production, waits until /health/live
# and then /health/ready answer 200, stops it with SIGTERM and requires a clean exit (0). Run from the repository root
# after `npm ci`; the gates job runs it in place of a plain `npm run build`, so CI still builds once.
#
#   boot-check.sh
#
# Settings: BOOT_CHECK_PORT (default 5719), BOOT_CHECK_TIMEOUT_SECONDS (default 60, for both paths together).
set -euo pipefail
script_dir=$(dirname "${BASH_SOURCE[0]}")
. "$script_dir/lib.sh"

[[ $# -eq 0 ]] || die 'usage: boot-check.sh (settings: BOOT_CHECK_PORT, BOOT_CHECK_TIMEOUT_SECONDS)'
port=${BOOT_CHECK_PORT:-5719}
timeout=${BOOT_CHECK_TIMEOUT_SECONDS:-60}
[[ $port =~ ^[1-9][0-9]*$ ]] || die "BOOT_CHECK_PORT must be a positive integer: $port"
[[ $timeout =~ ^[1-9][0-9]*$ ]] || die "BOOT_CHECK_TIMEOUT_SECONDS must be a positive integer: $timeout"

npm run build

tmp=$(mktemp -d)
server_pid=''

# Sends SIGTERM and returns the server's exit code.
stop_server() {
  local status=0
  kill -TERM "$server_pid" 2>/dev/null || true
  wait "$server_pid" || status=$?
  server_pid=''
  return "$status"
}

cleanup() {
  if [[ -n $server_pid ]]; then stop_server || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT

# Fails with the server's output (the EXIT trap then stops the server).
fail() {
  printf 'error: %s\n' "$*" >&2
  if [[ -s $tmp/server.log ]]; then
    printf -- '--- server output ---\n' >&2
    cat "$tmp/server.log" >&2
  fi
  exit 1
}

# The image's settings with mock sign-in allowed, the in-memory data source, uploads in the temporary folder, and no
# .env file (a developer's .env must not change what is checked).
ENV_FILE="$tmp/no.env" NODE_ENV=production DATA_SOURCE=mock AUTH_PROVIDER=mock ALLOW_MOCK_AUTH=true \
  MCP_ENABLED=true PORT="$port" OBJECT_STORE_DRIVER=local OBJECT_STORE_DIR="$tmp/objects" \
  node dist/server.js >"$tmp/server.log" 2>&1 &
server_pid=$!
deadline=$((SECONDS + timeout))

# Polls one path until it answers 200; fails when the server exits or the deadline passes.
wait_for() {
  local path=$1 code
  while :; do
    kill -0 "$server_pid" 2>/dev/null || fail "the server exited before $path answered 200"
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:$port$path") || true
    code=${code:-000}
    if [[ $code == 200 ]]; then
      echo "$path answered 200"
      return 0
    fi
    ((SECONDS < deadline)) || fail "$path did not answer 200 within ${timeout}s (last status $code)"
    sleep 0.5
  done
}

wait_for /health/live
wait_for /health/ready

status=0
stop_server || status=$?
[[ $status -eq 0 ]] || fail "the server did not shut down cleanly (exit $status)"
echo 'boot check passed'
