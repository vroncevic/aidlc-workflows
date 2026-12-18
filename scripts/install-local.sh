#!/usr/bin/env bash
# Build and install a native local `aidlc` binary + all harness runtimes
# (including `antigravity`) from this fork into ~/.local/bin and
# ~/.local/share/aidlc using AI-DLC's official offline release installer.
#
# Usage:
#   scripts/install-local.sh               # rebuild binary (all 60 gates), package, and install
#   scripts/install-local.sh --skip-build  # reuse existing build/binaries/native/aidlc

set -euo pipefail

SCRIPT_PATH="$(readlink -f "${BASH_SOURCE[0]}")"
REPO_ROOT="$(cd "$(dirname "$SCRIPT_PATH")/.." && pwd)"

SKIP_BUILD=0

usage() {
  cat <<'EOF'
Usage: scripts/install-local.sh [options]

Builds the native `aidlc` binary from this checkout, packages a local release
bundle (all harnesses including `antigravity` + plugins), and installs it via
AI-DLC's official offline installer into:
  - ${AIDLC_BIN_DIR:-$HOME/.local/bin}/aidlc
  - ${AIDLC_INSTALL_ROOT:-${XDG_DATA_HOME:-$HOME/.local/share}/aidlc}

Options:
  --skip-build   Reuse existing build/binaries/native/aidlc without recompiling
  -h, --help     Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-build) SKIP_BUILD=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if ! command -v bun >/dev/null 2>&1; then
  echo "ERROR: bun is required to build and package aidlc locally." >&2
  exit 1
fi

cd "$REPO_ROOT"

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  echo "==> Compiling native aidlc binary and running full runtime gate suite..."
  bun scripts/build-binaries.ts
elif [[ ! -x "$REPO_ROOT/build/binaries/native/aidlc" ]]; then
  echo "ERROR: --skip-build passed but build/binaries/native/aidlc does not exist." >&2
  exit 1
fi

echo "==> Packaging local release bundle in build/release/..."
bun scripts/package-release.ts

# Local self-built fork releases have no GitHub Actions Sigstore attestation;
# install.sh --offline requires the file's presence while checksums.txt verifies
# every binary and runtime archive byte-for-byte.
printf '{"localForkBuild":true}\n' > "$REPO_ROOT/build/release/aidlc-release.intoto.jsonl"

echo "==> Installing native aidlc via official offline installer..."
AIDLC_GH_BIN=/nonexistent sh "$REPO_ROOT/build/release/install.sh" \
  --from "$REPO_ROOT/build/release" \
  --offline

echo ""
echo "==> Verifying installed aidlc:"
"${AIDLC_BIN_DIR:-$HOME/.local/bin}/aidlc" version
"${AIDLC_BIN_DIR:-$HOME/.local/bin}/aidlc" system versions list
