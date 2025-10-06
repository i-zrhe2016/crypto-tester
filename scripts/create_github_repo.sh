#!/usr/bin/env bash
set -euo pipefail

# Create a GitHub repository via REST API using a Personal Access Token.
# Requirements: GH_TOKEN env var (with repo scope for classic token, or proper permissions for fine-grained token)
# Usage:
#   GH_TOKEN=xxxx scripts/create_github_repo.sh <owner> <repo> [private]
# Example:
#   GH_TOKEN=xxxx scripts/create_github_repo.sh i-zrhe2016 crypto-tester false

OWNER=${1:-}
REPO=${2:-}
PRIVATE=${3:-false}

if [ -z "${GH_TOKEN:-}" ]; then
  echo "GH_TOKEN not set. Export a GitHub Personal Access Token with repo/create permissions." >&2
  exit 1
fi
if [ -z "$OWNER" ] || [ -z "$REPO" ]; then
  echo "Usage: $0 <owner> <repo> [private]" >&2
  exit 1
fi

API="https://api.github.com/user/repos"
DATA="{\"name\":\"$REPO\",\"private\":$([ "$PRIVATE" = "true" ] && echo true || echo false)}"

echo "Creating repo $OWNER/$REPO (private=$PRIVATE)"
RESP=$(curl -sS -H "Authorization: Bearer $GH_TOKEN" \
           -H "Accept: application/vnd.github+json" \
           -H "X-GitHub-Api-Version: 2022-11-28" \
           -d "$DATA" "$API")
echo "$RESP" | sed -n '1,4p' >/dev/null # quiet
echo "$RESP" | grep -E '"full_name"|"message"' | head -n 1 | sed -E 's/.*:\s*"([^"]+)".*/\1/'

echo "Done. If 'Not Found' or 'requires authentication', verify token scopes." 
