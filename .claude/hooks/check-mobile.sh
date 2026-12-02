#!/usr/bin/env bash
# Stop hook: keep Claude from finishing a turn while mobile/ has typecheck, lint or test failures.
# Exit 2 blocks the stop and sends stderr back to Claude so it fixes the errors.
set -u

input=$(cat)
stop_hook_active=$(printf '%s' "$input" | jq -r '.stop_hook_active // false' 2>/dev/null)

cd "${CLAUDE_PROJECT_DIR:-.}/mobile" 2>/dev/null || exit 0

# Only check when mobile/ has uncommitted changes (skips chat-only turns).
[ -n "$(git status --porcelain -- . 2>/dev/null)" ] || exit 0
[ -d node_modules ] || exit 0

# Use the Node version from .nvmrc (Expo SDK 58 needs Node >= 22.13).
export NVM_DIR="$HOME/.nvm"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" && nvm use --silent >/dev/null 2>&1

if out=$(npm run --silent check 2>&1); then
  exit 0
fi

if [ "$stop_hook_active" = "true" ]; then
  # Already blocked once this turn: don't loop forever, warn the user instead.
  jq -n '{systemMessage: "⚠️ mobile/: typecheck, lint or tests are still failing. Run `cd mobile && npm run check`."}'
  exit 0
fi

{
  echo "npm run check failed in mobile/ (typecheck, lint or tests). Fix the code before finishing; never weaken a test to pass:"
  printf '%s\n' "$out" | tail -n 60
} >&2
exit 2
