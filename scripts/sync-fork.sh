#!/usr/bin/env bash
# scripts/sync-fork.sh — Safe upstream sync helper for the Antigravity fork.
#
# Protections built in:
#   - Refuses to run on a dirty working tree or in-progress rebase/merge.
#   - Verifies upstream & origin remotes before doing anything.
#   - `--check` mode previews incoming commits and potential file overlaps read-only.
#   - Creates a local backup branch (`backup/pre-sync-<timestamp>`) before mutating.
#   - Fast-forwards `main` ONLY via `--ff-only` (never creates surprise merge commits on main).
#   - Updates the feature branch (`feat/antigravity-harness` by default) via rebase
#     (or `--merge`), then runs `bun scripts/package.ts antigravity --check` and `bun run typecheck`.
#   - NEVER pushes to `origin` unless `--push` is explicitly passed (and uses `--force-with-lease`).
#
# Usage:
#   scripts/sync-fork.sh --check                     # Preview incoming commits & file overlap
#   scripts/sync-fork.sh                             # Safe local sync (main ff + rebase feature + verify)
#   scripts/sync-fork.sh --merge                     # Sync feature branch with merge instead of rebase
#   scripts/sync-fork.sh --push                      # Also push main and feature branch to origin
#   scripts/sync-fork.sh --branch <name>             # Override feature branch (default: feat/antigravity-harness)

set -euo pipefail

UPSTREAM_REMOTE="upstream"
ORIGIN_REMOTE="origin"
MAIN_BRANCH="main"
FEATURE_BRANCH="feat/antigravity-harness"
MODE="rebase"
CHECK_ONLY=0
DO_PUSH=0
SKIP_VERIFY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --check|--dry-run)
      CHECK_ONLY=1
      shift
      ;;
    --merge)
      MODE="merge"
      shift
      ;;
    --rebase)
      MODE="rebase"
      shift
      ;;
    --push)
      DO_PUSH=1
      shift
      ;;
    --skip-verify)
      SKIP_VERIFY=1
      shift
      ;;
    --branch)
      FEATURE_BRANCH="${2:?--branch requires a branch name}"
      shift 2
      ;;
    -h|--help)
      sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "ERROR: Unknown option: $1 (try --help)" >&2
      exit 2
      ;;
  esac
done

REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

# 1. Verify remotes
if ! git remote get-url "$UPSTREAM_REMOTE" >/dev/null 2>&1; then
  echo "ERROR: Remote '$UPSTREAM_REMOTE' is not configured." >&2
  echo "  Add it with: git remote add upstream git@github.com:awslabs/aidlc-workflows.git" >&2
  exit 1
fi
if ! git remote get-url "$ORIGIN_REMOTE" >/dev/null 2>&1; then
  echo "ERROR: Remote '$ORIGIN_REMOTE' is not configured." >&2
  exit 1
fi

echo "Repository: $REPO_ROOT"
echo "  upstream: $(git remote get-url "$UPSTREAM_REMOTE")"
echo "  origin:   $(git remote get-url "$ORIGIN_REMOTE")"
echo "  feature:  $FEATURE_BRANCH (mode: $MODE)"
echo ""

# 2. Verify no in-progress rebase/merge
GIT_DIR="$(git rev-parse --git-dir)"
if [ -d "$GIT_DIR/rebase-merge" ] || [ -d "$GIT_DIR/rebase-apply" ] || [ -f "$GIT_DIR/MERGE_HEAD" ]; then
  echo "ERROR: A git rebase or merge is already in progress. Resolve or abort it first." >&2
  exit 1
fi

# 3. Verify clean working tree (unless --check)
if [ "$CHECK_ONLY" -eq 0 ]; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "ERROR: Working tree is not clean. Commit or stash your changes before syncing." >&2
    git status -sb
    exit 1
  fi
fi

# 4. Verify branches exist locally
if ! git show-ref --verify --quiet "refs/heads/$MAIN_BRANCH"; then
  echo "ERROR: Local branch '$MAIN_BRANCH' does not exist." >&2
  exit 1
fi
if ! git show-ref --verify --quiet "refs/heads/$FEATURE_BRANCH"; then
  echo "ERROR: Local feature branch '$FEATURE_BRANCH' does not exist." >&2
  exit 1
fi

# 5. Fetch upstream (and origin)
echo "Fetching $UPSTREAM_REMOTE/$MAIN_BRANCH..."
git fetch "$UPSTREAM_REMOTE" "$MAIN_BRANCH"
git fetch "$ORIGIN_REMOTE" "$MAIN_BRANCH" >/dev/null 2>&1 || true

BEHIND_COUNT="$(git rev-list --count "$MAIN_BRANCH..$UPSTREAM_REMOTE/$MAIN_BRANCH")"
AHEAD_MAIN="$(git rev-list --count "$UPSTREAM_REMOTE/$MAIN_BRANCH..$MAIN_BRANCH")"

echo "Main status vs $UPSTREAM_REMOTE/$MAIN_BRANCH: behind=$BEHIND_COUNT, ahead=$AHEAD_MAIN"
if [ "$AHEAD_MAIN" -ne 0 ]; then
  echo "ERROR: Local '$MAIN_BRANCH' has $AHEAD_MAIN commit(s) not in $UPSTREAM_REMOTE/$MAIN_BRANCH." >&2
  echo "  Keep '$MAIN_BRANCH' strictly identical to upstream/main; move local commits to '$FEATURE_BRANCH'." >&2
  exit 1
fi

if [ "$BEHIND_COUNT" -eq 0 ]; then
  echo "Already up to date with $UPSTREAM_REMOTE/$MAIN_BRANCH."
  exit 0
fi

# 6. Show incoming commits and overlapping files
echo ""
echo "Incoming commits ($BEHIND_COUNT):"
git log --oneline "$MAIN_BRANCH..$UPSTREAM_REMOTE/$MAIN_BRANCH" | head -n 30
if [ "$BEHIND_COUNT" -gt 30 ]; then
  echo "  ... ($((BEHIND_COUNT - 30)) more commits)"
fi

echo ""
echo "Checking file overlap between upstream changes and '$FEATURE_BRANCH':"
OVERLAP="$(comm -12 \
  <(git diff --name-only "$MAIN_BRANCH..$UPSTREAM_REMOTE/$MAIN_BRANCH" | sort -u) \
  <(git diff --name-only "$MAIN_BRANCH..$FEATURE_BRANCH" | sort -u) || true)"
if [ -n "$OVERLAP" ]; then
  echo "WARNING — potential conflict files touched on both sides:"
  echo "$OVERLAP" | sed 's/^/  - /'
else
  echo "No overlapping files detected — sync should apply cleanly."
fi

if [ "$CHECK_ONLY" -eq 1 ]; then
  echo ""
  echo "Check complete (--check mode made no local changes)."
  exit 0
fi

# 7. Create safety backup branch before touching refs
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_BRANCH="backup/pre-sync-$STAMP"
git branch "$BACKUP_BRANCH" "$FEATURE_BRANCH"
echo ""
echo "Created safety backup branch: $BACKUP_BRANCH"
echo "  (To roll back anytime: git checkout $FEATURE_BRANCH && git reset --hard $BACKUP_BRANCH)"

# 8. Fast-forward main to upstream/main
git checkout "$MAIN_BRANCH"
git merge --ff-only "$UPSTREAM_REMOTE/$MAIN_BRANCH"

# 9. Rebase or merge feature branch onto updated main
git checkout "$FEATURE_BRANCH"
if [ "$MODE" = "rebase" ]; then
  echo ""
  echo "Rebasing $FEATURE_BRANCH onto $MAIN_BRANCH..."
  if ! git rebase "$MAIN_BRANCH"; then
    echo "" >&2
    echo "CONFLICT during rebase!" >&2
    echo "  Resolve conflicts, then run: git add <files> && git rebase --continue" >&2
    echo "  Or abort & restore cleanly:  git rebase --abort && git reset --hard $BACKUP_BRANCH" >&2
    exit 1
  fi
else
  echo ""
  echo "Merging $MAIN_BRANCH into $FEATURE_BRANCH..."
  if ! git merge --no-edit "$MAIN_BRANCH"; then
    echo "" >&2
    echo "CONFLICT during merge!" >&2
    echo "  Resolve conflicts, then run: git add <files> && git commit" >&2
    echo "  Or abort & restore cleanly:  git merge --abort && git reset --hard $BACKUP_BRANCH" >&2
    exit 1
  fi
fi

# 10. Post-sync verification
if [ "$SKIP_VERIFY" -eq 0 ]; then
  BUN_BIN="$(command -v bun 2>/dev/null || echo "$HOME/.bun/bin/bun")"
  if [ -x "$BUN_BIN" ]; then
    echo ""
    echo "Running post-sync verification (package --check + typecheck)..."
    "$BUN_BIN" scripts/package.ts antigravity
    "$BUN_BIN" scripts/package.ts antigravity --check
    "$BUN_BIN" run typecheck
  else
    echo "WARN: bun not found; skipped post-sync package/typecheck verification." >&2
  fi
fi

# 11. Optional push (explicit --push only)
if [ "$DO_PUSH" -eq 1 ]; then
  echo ""
  echo "Pushing updated branches to $ORIGIN_REMOTE..."
  git push "$ORIGIN_REMOTE" "$MAIN_BRANCH"
  if [ "$MODE" = "rebase" ]; then
    git push --force-with-lease "$ORIGIN_REMOTE" "$FEATURE_BRANCH"
  else
    git push "$ORIGIN_REMOTE" "$FEATURE_BRANCH"
  fi
else
  echo ""
  echo "Local sync succeeded! Nothing was pushed (pass --push to push to $ORIGIN_REMOTE):"
  echo "  git push $ORIGIN_REMOTE $MAIN_BRANCH"
  if [ "$MODE" = "rebase" ]; then
    echo "  git push --force-with-lease $ORIGIN_REMOTE $FEATURE_BRANCH"
  else
    echo "  git push $ORIGIN_REMOTE $FEATURE_BRANCH"
  fi
fi

echo ""
echo "Done. Once verified, you can delete the backup branch with:"
echo "  git branch -D $BACKUP_BRANCH"
