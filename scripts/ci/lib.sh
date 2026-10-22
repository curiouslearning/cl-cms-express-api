#!/usr/bin/env bash
# Shared helpers for scripts/ci/*.sh. Source it (`. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"`); don't run it.
set -euo pipefail

# Prints an error to stderr and exits 1.
die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

# Fails, naming every missing one, unless all the given environment variables are set and non-empty.
require_env() {
  local name
  local missing=()
  for name in "$@"; do
    [[ -n ${!name:-} ]] || missing+=("$name")
  done
  if ((${#missing[@]} > 0)); then
    die "missing environment variable(s): ${missing[*]}. Set them in the job's CircleCI context or GitHub environment (see docs/deploy.md)."
  fi
}
