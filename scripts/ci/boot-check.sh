#!/usr/bin/env bash
# Builds the server and proves the built artefact boots (constitution Principle VI; spec 074): starts
# `node dist/server.js` on the in-memory data source, with the image's NODE_ENV=production, waits until /health/live
# and then /health/ready answer 200, requires it to be still running, stops it with SIGTERM and requires a clean exit (0)
# within BOOT_CHECK_STOP_SECONDS (else SIGKILL and fail). Run from the repository root after `npm ci`; the gates job
# runs it in place of a plain `npm run build`, so CI still builds once.
#
#   boot-check.sh
#
# Settings: BOOT_CHECK_PORT (default 5719), BOOT_CHECK_TIMEOUT_SECONDS (default 60, for both paths together; the
# check gives up after at least that many seconds and less than one more), BOOT_CHECK_STOP_SECONDS (default 15: how
# long the server has to exit after SIGTERM).
set -euo pipefail
script_dir=$(dirname "${BASH_SOURCE[0]}")
. "$script_dir/lib.sh"
# dist/server.js, docs/game-developer-spec and data/ are read relative to the repository root.
cd "$script_dir/../.."

[[ $# -eq 0 ]] || die 'usage: boot-check.sh (settings: BOOT_CHECK_PORT, BOOT_CHECK_TIMEOUT_SECONDS, BOOT_CHECK_STOP_SECONDS)'
port=${BOOT_CHECK_PORT:-5719}
timeout=${BOOT_CHECK_TIMEOUT_SECONDS:-60}
stop_timeout=${BOOT_CHECK_STOP_SECONDS:-15}
[[ $port =~ ^[1-9][0-9]*$ ]] || die "BOOT_CHECK_PORT must be a positive integer: $port"
((${#port} <= 5 && port <= 65535)) || die "BOOT_CHECK_PORT must be a port number (1 to 65535): $port"
[[ $timeout =~ ^[1-9][0-9]*$ ]] || die "BOOT_CHECK_TIMEOUT_SECONDS must be a positive integer: $timeout"
[[ $stop_timeout =~ ^[1-9][0-9]*$ ]] || die "BOOT_CHECK_STOP_SECONDS must be a positive integer: $stop_timeout"

npm run build

tmp=$(mktemp -d)
server_pid=''
stop_error=''

# Stops the server: it must still be running, then gets SIGTERM and $stop_timeout seconds to exit with 0 (else
# SIGKILL). Returns 1 with the reason in $stop_error when any of that fails.
stop_server() {
  local pid=$server_pid status=0 stop_deadline
  server_pid=''
  if ! kill -0 "$pid" 2>/dev/null; then
    wait "$pid" 2>/dev/null || true
    stop_error='the server had already exited before it was stopped'
    return 1
  fi
  kill -TERM "$pid" 2>/dev/null || true
  stop_deadline=$((SECONDS + stop_timeout))
  while kill -0 "$pid" 2>/dev/null; do
    if ((SECONDS > stop_deadline)); then
      kill -KILL "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      stop_error="the server did not stop within ${stop_timeout}s of SIGTERM"
      return 1
    fi
    sleep 0.1
  done
  wait "$pid" || status=$?
  if ((status != 0)); then
    stop_error="the server did not shut down cleanly (exit $status)"
    return 1
  fi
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
# SECONDS counts whole seconds: failing only once it is past the deadline waits at least $timeout seconds.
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
    ((SECONDS <= deadline)) || fail "$path did not answer 200 within ${timeout}s (last status $code)"
    sleep 0.5
  done
}

wait_for /health/live
wait_for /health/ready

stop_server || fail "$stop_error"
echo 'boot check passed'
