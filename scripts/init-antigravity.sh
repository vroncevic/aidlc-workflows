#!/usr/bin/env bash
# scripts/init-antigravity.sh — Bootstrap the native Antigravity AI-DLC harness
# from this repository into any target project directory.
#
# Usage:
#   aidlc-agy-init [target-project-dir]
#   scripts/init-antigravity.sh [target-project-dir]
#
# Uses the packaged `dist/antigravity/` projection from this fork (building it
# automatically via `bun scripts/package.ts antigravity` if missing).

set -euo pipefail

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
fi

SCRIPT_PATH="$(readlink -f "${BASH_SOURCE[0]}")"
REPO_ROOT="$(CDPATH= cd -- "$(dirname -- "$SCRIPT_PATH")/.." && pwd)"
AIDLC_REPO="${AIDLC_SOURCE_REPO:-$REPO_ROOT}"
TARGET_DIR="${1:-$PWD}"

# Resolve bun (PATH or ~/.bun/bin/bun)
BUN_BIN=""
if command -v bun >/dev/null 2>&1; then
  BUN_BIN="$(command -v bun)"
elif [ -x "$HOME/.bun/bin/bun" ]; then
  BUN_BIN="$HOME/.bun/bin/bun"
else
  echo "ERROR: bun is required. Install it with: curl -fsSL https://bun.sh/install | bash" >&2
  exit 1
fi

if [ ! -d "$AIDLC_REPO/harness/antigravity" ] || [ ! -f "$AIDLC_REPO/scripts/package.ts" ]; then
  echo "ERROR: AI-DLC antigravity harness not found in $AIDLC_REPO (set AIDLC_SOURCE_REPO)." >&2
  exit 1
fi

DIST_DIR="$AIDLC_REPO/dist/antigravity"
if [ ! -f "$DIST_DIR/.aidlc/tools/data/stage-graph.json" ] || [ ! -f "$DIST_DIR/.agents/hooks.json" ]; then
  echo "Packaging native antigravity harness from $AIDLC_REPO..."
  (cd "$AIDLC_REPO" && "$BUN_BIN" scripts/package.ts antigravity)
fi

mkdir -p "$TARGET_DIR"
TARGET_DIR="$(CDPATH= cd -- "$TARGET_DIR" && pwd)"

echo "Initializing AI-DLC (native antigravity harness) in: $TARGET_DIR"

# 1. Copy compiled .aidlc/ engine runtime
rm -rf "$TARGET_DIR/.aidlc"
cp -R "$DIST_DIR/.aidlc" "$TARGET_DIR/.aidlc"

# 2. Seed aidlc/ workspace record & memory layer (preserving existing intents/memory)
if [ ! -d "$TARGET_DIR/aidlc" ]; then
  cp -R "$DIST_DIR/aidlc" "$TARGET_DIR/aidlc"
else
  mkdir -p "$TARGET_DIR/aidlc/spaces/default/memory/phases"
  [ -f "$TARGET_DIR/aidlc/active-space" ] || cp "$DIST_DIR/aidlc/active-space" "$TARGET_DIR/aidlc/active-space"
  for f in org.md team.md project.md; do
    [ -f "$TARGET_DIR/aidlc/spaces/default/memory/$f" ] || cp "$DIST_DIR/aidlc/spaces/default/memory/$f" "$TARGET_DIR/aidlc/spaces/default/memory/$f"
  done
  for f in ideation.md inception.md construction.md operation.md; do
    [ -f "$TARGET_DIR/aidlc/spaces/default/memory/phases/$f" ] || cp "$DIST_DIR/aidlc/spaces/default/memory/phases/$f" "$TARGET_DIR/aidlc/spaces/default/memory/phases/$f"
  done
fi

# 3. Copy native .agents/ skills, rules, and hooks.json (clean up legacy POC hook wrapper if present)
rm -rf "$TARGET_DIR/.agents/hooks" "$TARGET_DIR/.agents/skills/aidlc"
mkdir -p "$TARGET_DIR/.agents/skills" "$TARGET_DIR/.agents/rules"
cp "$DIST_DIR/.agents/hooks.json" "$TARGET_DIR/.agents/hooks.json"
cp "$DIST_DIR/.agents/rules/aidlc.md" "$TARGET_DIR/.agents/rules/aidlc.md"
cp -R "$DIST_DIR/.agents/skills/." "$TARGET_DIR/.agents/skills/"

# 4. Install root integration files safely & idempotently (.gitignore, .gitattributes, AGENTS.md)
append_managed_block() {
  local src="$1"
  local dst="$2"
  local signature="$3"
  if [ ! -f "$dst" ]; then
    cp "$src" "$dst"
  elif ! grep -qF "$signature" "$dst"; then
    printf '\n' >> "$dst"
    cat "$src" >> "$dst"
  fi
}

append_managed_block "$DIST_DIR/.gitignore" "$TARGET_DIR/.gitignore" "aidlc/active-space"
append_managed_block "$DIST_DIR/.gitattributes" "$TARGET_DIR/.gitattributes" "aidlc/"
append_managed_block "$DIST_DIR/AGENTS.md" "$TARGET_DIR/AGENTS.md" "AI-DLC"

# Ensure bun is on PATH for non-interactive shells via ~/.local/bin if available
if [ -d "$HOME/.local/bin" ] && [ ! -e "$HOME/.local/bin/bun" ] && [ -x "$HOME/.bun/bin/bun" ]; then
  ln -s "$HOME/.bun/bin/bun" "$HOME/.local/bin/bun"
fi

echo ""
echo "PASS: AI-DLC (native antigravity harness) initialized in $TARGET_DIR"
echo "  Engine:    .aidlc/"
echo "  Skills:    .agents/skills/ (orchestrator + stage/scope/session runners)"
echo "  Hooks:     .agents/hooks.json -> .aidlc/hooks/aidlc-antigravity-adapter.ts"
echo "  Rules:     .agents/rules/aidlc.md + AGENTS.md"
echo "  State:     aidlc/"
echo ""
echo "Next steps:"
echo "  1. Open $TARGET_DIR in Antigravity IDE / Antigravity 2.0"
echo "  2. Run: /aidlc --doctor"
echo "  3. Start work: /aidlc classic \"Describe what you want to build\""
