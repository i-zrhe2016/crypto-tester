#!/usr/bin/env bash
set -euo pipefail

# cryptotester repo push helper
#
# Usage:
#   scripts/push.sh [commit message]
#
# Env vars (optional):
#   GITHUB_USER   - your GitHub username (required only when origin not set)
#   REPO_NAME     - repository name on GitHub (default: current directory name)
#   BRANCH        - branch to push (default: current branch or 'main')
#   REMOTE        - remote name (default: origin)
#   REMOTE_URL    - full SSH remote URL to use instead of composing via user/repo
#
# Examples:
#   GITHUB_USER=yourname scripts/push.sh "feat: add X"
#   REMOTE_URL=git@github.com:yourname/cryptotester.git scripts/push.sh

log() { printf "[push] %s\n" "$*"; }
die() { printf "[push][error] %s\n" "$*" >&2; exit 1; }

# Ensure git repo
if [ ! -d .git ]; then
  log "Initializing git repo (branch main)"
  git init -b main >/dev/null
fi

# Ensure basic user config exists
if ! git config user.name >/dev/null; then git config user.name "cryptotester"; fi
if ! git config user.email >/dev/null; then git config user.email "cryptotester@example.com"; fi

REMOTE=${REMOTE:-origin}
BRANCH=${BRANCH:-}
if [ -z "${BRANCH}" ]; then
  BRANCH=$(git symbolic-ref --short HEAD 2>/dev/null || echo main)
fi

# Ensure remote
if git remote get-url "$REMOTE" >/dev/null 2>&1; then
  REMOTE_URL=$(git remote get-url "$REMOTE")
  log "Using remote '$REMOTE' -> $REMOTE_URL"
else
  REMOTE_URL=${REMOTE_URL:-}
  if [ -z "$REMOTE_URL" ]; then
    USER=${GITHUB_USER:-}
    REPO=${REPO_NAME:-$(basename "$(pwd)")}
    [ -n "$USER" ] || die "REMOTE not set and GITHUB_USER not provided. Export GITHUB_USER or REMOTE_URL."
    REMOTE_URL="git@github.com:${USER}/${REPO}.git"
  fi
  log "Adding remote '$REMOTE' -> $REMOTE_URL"
  git remote add "$REMOTE" "$REMOTE_URL"
fi

# Stage changes
git add -A

# Commit if there is anything to commit
COMMIT_MSG=${1:-}
if [ -z "$COMMIT_MSG" ]; then
  COMMIT_MSG="chore: update $(date -Iseconds)"
fi

if git diff --cached --quiet --ignore-submodules --; then
  log "No staged changes; skipping commit"
else
  log "Committing changes"
  git commit -m "$COMMIT_MSG" >/dev/null || true
fi

# Push
log "Pushing to '$REMOTE' branch '$BRANCH'"
set +e
git push -u "$REMOTE" "$BRANCH"
rc=$?
set -e
if [ $rc -ne 0 ]; then
  echo ""
  die "Push failed. Ensure your SSH key is added to GitHub (Settings → SSH and GPG keys)."
fi

log "Done."

