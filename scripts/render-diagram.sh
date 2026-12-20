#!/usr/bin/env bash
# Render docs/architecture.html (which embeds docs/architecture.svg) to
# docs/architecture.png (3360x2100) and docs/architecture.pdf (one page).
# Needs Chrome, Chromium or Edge. Set CHROME_PATH to pick the binary.
#
#   bash scripts/render-diagram.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

BROWSER="${CHROME_PATH:-}"
if [ -z "$BROWSER" ]; then
  for c in google-chrome google-chrome-stable chromium chromium-browser microsoft-edge; do
    if command -v "$c" >/dev/null 2>&1; then BROWSER="$(command -v "$c")"; break; fi
  done
fi
if [ -z "$BROWSER" ]; then
  for c in \
    "/c/Program Files/Google/Chrome/Application/chrome.exe" \
    "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
    "/c/Program Files/Microsoft/Edge/Application/msedge.exe" \
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; do
    if [ -x "$c" ]; then BROWSER="$c"; break; fi
  done
fi
[ -n "$BROWSER" ] || { echo "no Chrome/Chromium/Edge found; set CHROME_PATH" >&2; exit 1; }

PROFILE="$(mktemp -d)"
trap 'rm -rf "$PROFILE"' EXIT

HTML="file://$(pwd -W 2>/dev/null || pwd)/docs/architecture.html"
"$BROWSER" --headless=new --disable-gpu --hide-scrollbars --no-first-run \
  --user-data-dir="$PROFILE" --force-device-scale-factor=2 --window-size=1680,1050 \
  --screenshot="$ROOT/docs/architecture.png" "$HTML" >/dev/null 2>&1 || true
"$BROWSER" --headless=new --disable-gpu --no-first-run \
  --user-data-dir="$PROFILE" --no-pdf-header-footer \
  --print-to-pdf="$ROOT/docs/architecture.pdf" "$HTML" >/dev/null 2>&1 || true

ls -la docs/architecture.png docs/architecture.pdf
