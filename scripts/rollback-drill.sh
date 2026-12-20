#!/usr/bin/env bash
# Rollback drill: prove that scripts/rollback.sh gets a healthy API back in
# well under 5 minutes, using the real scripts against a local registry.
#
#   bash scripts/rollback-drill.sh          (Git Bash on Windows or any Linux)
#   npm run drill                           (same thing)
#
# What it does:
#   1. starts registry:2 on 127.0.0.1:5055
#   2. builds the api image (drill-good) and a deliberately broken one
#      (drill-bad: /health answers 503) and pushes both
#   3. deploys drill-good with scripts/deploy.sh            -> healthy
#   4. deploys drill-bad with scripts/deploy.sh             -> healthcheck fails,
#      deploy.sh rolls back automatically and exits 1
#   5. swaps to drill-bad by hand (as if the health gate had been skipped),
#      then times scripts/rollback.sh                        -> healthy again
#   6. writes results/rollback-drill.json
#
# Exit 0 = both rollbacks worked and the manual rollback took <= 300 s.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PORT="${DRILL_REGISTRY_PORT:-5055}"
REPO="localhost:${PORT}/gole-converter-api"
REG_NAME="gole-drill-registry"
DRILL_DIR="$(mktemp -d)"
API_URL="http://127.0.0.1:18080"

# The real scripts, pointed at a throwaway state dir, compose file and registry.
export APP_DIR="$ROOT"
export STATE_DIR="$DRILL_DIR"
export PROD_FILE="$ROOT/tests/drill/docker-compose.drill.yml"
export ENV_FILE="$DRILL_DIR/.env"
export IMAGE_REPO="$REPO"
# shellcheck source=scripts/lib.sh
. "$ROOT/scripts/lib.sh"

cleanup() {
  compose down -v --remove-orphans >/dev/null 2>&1 || true
  docker rm -f "$REG_NAME" >/dev/null 2>&1 || true
  rm -rf "$DRILL_DIR"
}
trap cleanup EXIT

say() { printf '\n== %s\n' "$*"; }

say "1/6 local registry on 127.0.0.1:$PORT"
docker rm -f "$REG_NAME" >/dev/null 2>&1 || true
docker run -d --name "$REG_NAME" -p "127.0.0.1:${PORT}:5000" registry:2 >/dev/null
for _ in $(seq 1 30); do curl -fsS "http://127.0.0.1:${PORT}/v2/" >/dev/null 2>&1 && break; sleep 1; done

say "2/6 build drill-good and drill-bad, push both"
docker build -q -t "$REPO:drill-good" "$ROOT/api" >/dev/null
docker push -q "$REPO:drill-good" >/dev/null
docker build -q --build-arg "BASE=$REPO:drill-good" -f "$ROOT/tests/drill/Dockerfile.bad" -t "$REPO:drill-bad" "$ROOT/api" >/dev/null
docker push -q "$REPO:drill-bad" >/dev/null
echo "pushed $REPO:drill-good and $REPO:drill-bad"

say "3/6 deploy drill-good with scripts/deploy.sh"
printf 'IMAGE_TAG=drill-good\n' >"$ENV_FILE"
t0=$(date +%s)
"$ROOT/scripts/deploy.sh" drill-good
deploy_good=$(( $(date +%s) - t0 ))
curl -fsS "$API_URL/health" >/dev/null
echo "health ok after good deploy (${deploy_good}s)"

say "4/6 deploy drill-bad with scripts/deploy.sh (expect: auto-rollback, exit 1)"
t0=$(date +%s)
set +e
"$ROOT/scripts/deploy.sh" drill-bad
bad_rc=$?
set -e
bad_deploy=$(( $(date +%s) - t0 ))
after_auto="$(running_tag || true)"
echo "deploy.sh drill-bad exited $bad_rc after ${bad_deploy}s; running: ${after_auto}"
if [ "$bad_rc" -ne 1 ] || [ "$after_auto" != "drill-good" ]; then
  echo "DRILL FAILED: the bad release was not rejected and rolled back" >&2
  exit 1
fi
curl -fsS "$API_URL/health" >/dev/null
echo "health ok after automatic rollback"

say "5/6 manual rollback: swap to drill-bad by hand, then time scripts/rollback.sh"
set_env IMAGE_TAG drill-bad
compose up -d --no-deps api >/dev/null
sleep 2
before_code="$(curl -s -o /dev/null -w '%{http_code}' "$API_URL/health" || true)"
echo "before rollback: running $(running_tag || true), /health answers $before_code"

t0=$(date +%s)
"$ROOT/scripts/rollback.sh"
rollback_s=$(( $(date +%s) - t0 ))
after_manual="$(running_tag || true)"
curl -fsS "$API_URL/health" >/dev/null
echo "rollback.sh took ${rollback_s}s; running: ${after_manual} (limit: 300s)"

verdict="PASS"
if [ "$rollback_s" -gt 300 ] || [ "$after_manual" != "drill-good" ]; then verdict="FAIL"; fi

say "6/6 result"
mkdir -p "$ROOT/results"
cat >"$ROOT/results/rollback-drill.json" <<JSON
{
  "ranAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "registry": "$REPO",
  "deployGoodSeconds": $deploy_good,
  "badDeploySeconds": $bad_deploy,
  "badDeployExitCode": $bad_rc,
  "autoRollbackTo": "$after_auto",
  "healthBeforeManualRollback": $before_code,
  "manualRollbackSeconds": $rollback_s,
  "manualRollbackTo": "$after_manual",
  "manualRollbackLimitSeconds": 300,
  "verdict": "$verdict"
}
JSON
cat "$ROOT/results/rollback-drill.json"
[ "$verdict" = "PASS" ]
