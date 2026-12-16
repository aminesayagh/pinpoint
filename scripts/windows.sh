#!/usr/bin/env bash
# Checks and builds Pinpoint in WSL, then copies the build to a Windows folder, where Chrome loads
# it with "Load unpacked". Stops at the first failing step: a broken build never reaches Windows.
#   pnpm windows                                  -> C:\Users\<you>\pinpoint-extension
#   PINPOINT_WIN_DIR=/mnt/c/somewhere pnpm windows -> another folder
#   pnpm windows:scan                             -> a development build, with React Scan on (it
#                                                    outlines each component as it renders)
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n== %s\n' "$1"; }

step 'Types';  pnpm -s typecheck
step 'Lint';   pnpm -s lint
step 'Tests';  pnpm -s test
if [[ ${PINPOINT_SCAN:-} == 1 ]]; then
  step 'Build (development, React Scan on)'; pnpm -s wxt build --mode development; out=chrome-mv3-dev
else
  step 'Build'; pnpm -s build; out=chrome-mv3
fi

# The Windows user's folder, asked of Windows itself (from a Windows path, or cmd.exe complains).
win_home=$(cd /mnt/c && cmd.exe /c 'echo %USERPROFILE%' 2>/dev/null | tr -d '\r')
dest=${PINPOINT_WIN_DIR:-$(wslpath "$win_home")/pinpoint-extension}

step "Copy to $(wslpath -w "$dest")"
mkdir -p "$dest"
# The folder becomes exactly the build: files of an older build don't linger.
rsync -a --delete ".output/$out/" "$dest/"

printf '\nDone. In chrome://extensions, press the reload arrow on Pinpoint (first time: Load unpacked,\n%s).\n' \
  "$(wslpath -w "$dest")"
