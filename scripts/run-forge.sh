#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Load gitignored Atlassian credentials if user configured ~/projects/codegeist-2026/.forge-env
if [ -f "$PROJECT_ROOT/../.forge-env" ]; then
  # shellcheck disable=SC1091
  source "$PROJECT_ROOT/../.forge-env"
elif [ -f "$PROJECT_ROOT/.forge-env" ]; then
  # shellcheck disable=SC1091
  source "$PROJECT_ROOT/.forge-env"
fi

is_supported_node() {
  local ver="$1"
  ver="${ver#v}"
  local major minor patch
  IFS='.' read -r major minor patch <<< "$ver"
  if [ "$major" -eq 22 ] && { [ "$minor" -gt 23 ] || { [ "$minor" -eq 23 ] && [ "$patch" -ge 4 ]; }; }; then
    return 0
  fi
  if [ "$major" -eq 24 ] && { [ "$minor" -gt 22 ] || { [ "$minor" -eq 22 ] && [ "$patch" -ge 1 ]; }; }; then
    return 0
  fi
  return 1
}

CURRENT_VER="$(node -v 2>/dev/null || echo "v0.0.0")"
if is_supported_node "$CURRENT_VER"; then
  exec "$PROJECT_ROOT/node_modules/.bin/forge" "$@"
fi

# Check nvm-managed Node versions without mutating global default
for CANDIDATE_DIR in "$HOME"/.nvm/versions/node/v24.* "$HOME"/.nvm/versions/node/v22.*; do
  if [ -x "$CANDIDATE_DIR/bin/node" ]; then
    CANDIDATE_VER="$("$CANDIDATE_DIR/bin/node" -v)"
    if is_supported_node "$CANDIDATE_VER"; then
      export PATH="$CANDIDATE_DIR/bin:$PATH"
      exec "$PROJECT_ROOT/node_modules/.bin/forge" "$@"
    fi
  fi
done

# Fallback to ephemeral project-local Node 24 via npx
exec npx -y node@24 "$PROJECT_ROOT/node_modules/.bin/forge" "$@"
