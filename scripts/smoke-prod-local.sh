#!/usr/bin/env bash
# Smoke-test the production compose stack on a local machine, with no domain
# and no real certificate:
#   1. build the api image locally as ghcr.io/xyushman/gole-converter-api:smoke-local
#   2. put a self-signed placeholder certificate at /etc/letsencrypt/live/localhost/
#      (the same placeholder scripts/init-tls.sh creates on the server)
#   3. start the production stack: api, nginx (80/443), certbot, uptime-kuma
#   4. check: HTTP -> HTTPS redirect, /health over TLS, a conversion, the 8 KB
#      body limit (413), the per-IP rate limit over TLS, and container health
#   5. write results/prod-local-test.json and tear everything down
#
#   bash scripts/smoke-prod-local.sh
#
# It binds localhost:80 and localhost:443, so those ports must be free.
# Uses a throwaway compose project name (gole-api-smoke) and a temp env file;
# it never reads or writes .env.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

TMP="$(mktemp -d)"
ENV_FILE="$TMP/.env"
PROJECT="gole-api-smoke"
IMAGE_TAG="smoke-local"
COMPOSE=(docker compose -p "$PROJECT" -f "$ROOT/docker-compose.prod.yml" --env-file "$ENV_FILE")

cleanup() {
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

say() { printf '\n== %s\n' "$*"; }

say "1/5 build the api image locally (:$IMAGE_TAG)"
docker build -q -t "ghcr.io/xyushman/gole-converter-api:$IMAGE_TAG" "$ROOT/api" >/dev/null
cat >"$ENV_FILE" <<ENV
DOMAIN=localhost
LETSENCRYPT_EMAIL=smoke@example.invalid
IMAGE_TAG=$IMAGE_TAG
ENV

say "2/5 placeholder certificate (self-signed, 1 day) in the letsencrypt volume"
"${COMPOSE[@]}" run --rm --no-deps --entrypoint sh certbot -c "
  set -e
  mkdir -p /etc/letsencrypt/live/localhost
  openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
    -keyout /etc/letsencrypt/live/localhost/privkey.pem \
    -out /etc/letsencrypt/live/localhost/fullchain.pem \
    -subj '/CN=localhost' 2>/dev/null
  echo placeholder-created
" | tail -n1

say "3/5 start the production stack and wait for healthchecks"
"${COMPOSE[@]}" up -d --wait --wait-timeout 120 >/dev/null
"${COMPOSE[@]}" ps --format '{{.Name}} => {{.Status}}'

say "4/5 checks over HTTP and TLS"
redirect_code="$(curl -sS -o /dev/null -w '%{http_code}' http://localhost/health)"
redirect_to="$(curl -sS -o /dev/null -w '%{redirect_url}' http://localhost/health)"
echo "http://localhost/health  -> $redirect_code $redirect_to"

health_code="$(curl -sk -o "$TMP/health.json" -w '%{http_code}' https://localhost/health)"
health_ok="$(grep -q '"status": "ok"' "$TMP/health.json" && echo true || echo false)"
echo "https://localhost/health -> $health_code $(tr -d '\n ' <"$TMP/health.json")"

curl -sk -o "$TMP/to-gole.json" "https://localhost/api/v1/to-gole?value=123456"
conv_ok="$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.stdout.write(String(r.gole==="123456" && r.count===3 && r.pairs.join("|")==="12|34|56"))' "$TMP/to-gole.json")"
echo "https://localhost/api/v1/to-gole?value=123456 -> gole 123456, 3 pairs: $conv_ok"

node -e 'process.stdout.write(JSON.stringify({value:1,pad:"x".repeat(9000)}))' >"$TMP/big.json"
big_status="$(curl -sk -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' --data-binary @"$TMP/big.json" https://localhost/api/v1/convert)"
echo "9 KB POST body -> $big_status (client_max_body_size 8k)"

NODE_TLS_REJECT_UNAUTHORIZED=0 node "$ROOT/scripts/rate-limit-test.mjs" --base https://localhost --n 40 --json "$TMP/rate-limit.json" 2>/dev/null | tail -n5

say "5/5 memory (docker stats, idle) and result"
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' | grep "^$PROJECT-" >"$TMP/stats.txt" || true
cat "$TMP/stats.txt"

REDIRECT_CODE="$redirect_code" REDIRECT_TO="$redirect_to" HEALTH_CODE="$health_code" HEALTH_OK="$health_ok" CONV_OK="$conv_ok" BIG_STATUS="$big_status" \
  node - "$TMP/rate-limit.json" "$TMP/stats.txt" "$ROOT/results/prod-local-test.json" <<'NODE'
const fs = require("fs");
const [rateFile, statsFile, outFile] = process.argv.slice(2);
const rate = JSON.parse(fs.readFileSync(rateFile, "utf8"));
const stats = {};
for (const line of fs.readFileSync(statsFile, "utf8").split("\n")) {
  const m = line.match(/^(\S+)\s+([\d.]+)([KMG]i?B)\s*\//);
  if (!m) continue;
  const [, name, value, unit] = m;
  const mib = unit.startsWith("G") ? Number(value) * 1024 : unit.startsWith("K") ? Number(value) / 1024 : Number(value);
  stats[name.replace("gole-api-smoke-", "").replace(/-\d+$/, "")] = Math.round(mib * 10) / 10;
}
const totalMiB = Math.round(Object.values(stats).reduce((a, b) => a + b, 0) * 10) / 10;
const e = process.env;
const checks = {
  httpRedirect: {
    ok: e.REDIRECT_CODE === "301" && e.REDIRECT_TO === "https://localhost/health",
    code: Number(e.REDIRECT_CODE),
    location: e.REDIRECT_TO,
  },
  httpsHealth: {
    ok: e.HEALTH_CODE === "200" && e.HEALTH_OK === "true",
    code: Number(e.HEALTH_CODE),
    bodyStatusOk: e.HEALTH_OK === "true",
  },
  conversion: {
    ok: e.CONV_OK === "true",
    gole: "123456",
    pairs: ["12", "34", "56"],
    count: 3,
  },
  bodyLimit413: {
    ok: e.BIG_STATUS === "413",
    status: Number(e.BIG_STATUS),
    requestBytes: 9000,
  },
  rateLimit: {
    ok: rate.statuses["429"] > 0 && rate.health.status200 === rate.health.requests && rate.statuses.other === 0,
    requests: rate.requests,
    statuses: rate.statuses,
    first429AtRequest: rate.first429AtRequest,
    health: rate.health,
  },
};
const report = {
  ranAt: new Date().toISOString(),
  stack: "docker-compose.prod.yml (api, nginx, certbot, uptime-kuma) with a self-signed placeholder certificate for localhost",
  checks,
  memoryMiB: { ...stats, total: totalMiB },
  verdict: Object.values(checks).every((c) => c.ok) ? "PASS" : "FAIL",
};
fs.mkdirSync(require("path").dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
if (report.verdict !== "PASS") process.exit(1);
NODE
