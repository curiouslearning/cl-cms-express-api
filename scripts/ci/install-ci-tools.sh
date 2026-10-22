#!/usr/bin/env bash
# Installs the CI's checking tools, pinned and checksum-verified, into <dir> (Linux x86_64 runners; spec 014, as
# cl-cms-app spec 011 research R10). Nothing is installed from a download whose SHA-256 differs from the pin. The one
# place these versions live.
#
#   bash scripts/ci/install-ci-tools.sh <dir> <shellcheck|actionlint|zizmor>...
#
# To update: take the new release's linux x86_64 asset and its SHA-256 from the release page (or checksums file), at
# least two weeks after it was published, and change the three values of that tool below.

set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[ "$#" -ge 2 ] || die 'usage: install-ci-tools.sh <dir> <shellcheck|actionlint|zizmor>...'
dest=$1
shift
mkdir -p "$dest"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# install NAME URL SHA256 PATH_IN_ARCHIVE
install_tool() {
  local name=$1 url=$2 sha=$3 member=$4 archive
  archive="$tmp/$(basename "$url")"
  curl -fsSL --retry 3 -o "$archive" "$url"
  echo "$sha  $archive" | sha256sum --check --strict --quiet - ||
    die "$name download does not match its pinned checksum; nothing installed"
  tar -xf "$archive" -C "$tmp" "$member"
  install -m 0755 "$tmp/$member" "$dest/$name"
  printf 'Installed %s: %s\n' "$name" "$("$dest/$name" --version 2>&1 | head -n 2 | tr '\n' ' ')"
}

for tool in "$@"; do
  case $tool in
    shellcheck)
      install_tool shellcheck \
        https://github.com/koalaman/shellcheck/releases/download/v0.11.0/shellcheck-v0.11.0.linux.x86_64.tar.xz \
        8c3be12b05d5c177a04c29e3c78ce89ac86f1595681cab149b65b97c4e227198 shellcheck-v0.11.0/shellcheck
      ;;
    actionlint)
      install_tool actionlint \
        https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz \
        8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8 actionlint
      ;;
    zizmor)
      install_tool zizmor \
        https://github.com/zizmorcore/zizmor/releases/download/v1.30.1/zizmor-x86_64-unknown-linux-gnu.tar.gz \
        e65324f4430c2717591937edcec90ccbefaf14c174f8ec9415e03ca875b46e1a zizmor
      ;;
    *) die "unknown tool '$tool' (expected shellcheck, actionlint or zizmor)" ;;
  esac
done
