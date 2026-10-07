#!/usr/bin/env bash
# Installs crane (go-containerregistry), pinned and checksum-verified, into <dir>. Nothing is installed when the
# download does not match the pinned SHA-256.
#
#   install-crane.sh <dir>
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[[ $# -eq 1 ]] || die 'usage: install-crane.sh <dir>'
dest=$1

# From the release's checksums.txt (go-containerregistry_Linux_x86_64.tar.gz).
crane_version=v0.22.1
crane_sha256=0ab7a1d6932a213aed964ce97666c3077fe691c8606413674a8b3e0b9ec4cda0

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/crane.tar.gz" \
  "https://github.com/google/go-containerregistry/releases/download/$crane_version/go-containerregistry_Linux_x86_64.tar.gz"
echo "$crane_sha256  $tmp/crane.tar.gz" | sha256sum --check --strict --quiet - ||
  die "crane $crane_version download does not match its pinned checksum; nothing installed"
tar -xzf "$tmp/crane.tar.gz" -C "$tmp" crane
mkdir -p "$dest"
install -m 0755 "$tmp/crane" "$dest/crane"
echo "Installed crane $crane_version in $dest"
