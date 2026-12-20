# Evidence — what was run and what came out

All runs: **20 December 2026**, Windows 11 Home Single Language, PowerShell 7-less
(Windows PowerShell 5.1), Docker Desktop 29.10.1 (Linux containers, WSL2),
Docker Compose v5.8.1, Node 22.14.0, npm 11.11.1, Git Bash 5.2.37 (for the `.sh`
scripts). No AWS account, no domain, no SMTP credentials were used: anything that needs
them is marked **not run** in [security.md](security.md) and [architecture.md](architecture.md).

## 1. Unit tests — API against the real `gole-core`

```sh
cd api && npm ci && npm test
```

```
# tests 11
# pass 11
# fail 0
# duration_ms 364.2049
```

`npm audit --omit=dev` → `found 0 vulnerabilities`. Installed packages: 3
(`@gole-number-system/gole-core@1.0.0`, `@esetu-solutions/gole-number-system-fonts@1.0.2`
pulled in by it, and the root `gole-converter-api`).

What the tests assert (see `api/test/api.test.mjs`): every `to-gole` response field
equals gole-core's own output (`toGole`, `golePairs`, `goleCount`, `goleLabel`,
`toGolePUA`, `fromGolePUA`); the brief's example `123456 → 12|34|56 → 3`; padding of odd
digit counts; PUA codepoints inside U+E441..U+E4A4; JSON numbers with exponents
expanded; `from-gole` unpadding; a 19-digit identifier surviving as text; validation
errors (400/404/405/413/415); HTTP happy paths; `Cache-Control: no-store`; no `Server`
or `X-Powered-By` header.

## 2. Dev stack (HTTP, no TLS) — `docker compose up --build -d`

```sh
docker compose ps
NAME                   IMAGE                    STATUS                    PORTS
gole-api-dev-api-1     gole-converter-api:dev   Up 15 seconds (healthy)   8080/tcp
gole-api-dev-nginx-1   nginx:1.31.11-alpine     Up 9 seconds (healthy)    0.0.0.0:8080->80/tcp, [::]:8080->80/tcp
```

Note: `api` shows `8080/tcp` (exposed on the Docker network only) — it has **no**
published host port; nginx is the only way in.

```sh
node scripts/wait-for.mjs http://localhost:8080/health 30
# http://localhost:8080/health is up after 0.1s: {"status":"ok","service":"gole-converter-api","version":"1.0.0","core":"1.0.0","uptimeSeconds":15}
```

Conversion through nginx: `GET /api/v1/to-gole?value=123456` →

```json
{ "input": "123456", "gole": "123456", "pairs": ["12", "34", "56"], "count": 3,
  "label": "123456", "pua": "\ue44d\ue463\ue479",
  "puaCodepoints": ["U+E44D", "U+E463", "U+E479"], "negative": false }
```

### Rate limit — burst (`results/rate-limit-test-burst.json`)

```sh
node scripts/rate-limit-test.mjs --base http://localhost:8080 --n 40 --json results/rate-limit-test-burst.json
```

```
base http://localhost:8080   path /api/v1/to-gole?value=123456   40 requests, gap 0 ms
200: 21   429: 19   other: 0
last 200 at request 21, first 429 at request 22
/health: 25/25 answered 200
PASS: per-IP limit answered 429 after the burst; /health was not limited
```

`burst=20 nodelay` + the 30 r/min bucket explains 21: 20 burst + 1 at the current rate,
then `429`. nginx log: `limiting requests, excess: 20.251 by zone "api_per_ip", client: 172.20.0.1`.

### Rate limit — paced at 1 request/second (`results/rate-limit-test-paced.json`)

```sh
node scripts/rate-limit-test.mjs --base http://localhost:8080 --n 20 --gap 1000
```

```
200: 20   429: 0   other: 0
/health: 25/25 answered 200
PASS: paced at or below the limit, every API request answered 200; /health was not limited
```

30 r/min = one request every 2 s sustained; 1/s is below that, so no `429` — the limit
does not punish a client that stays inside it.

### Request size limit

9 KB JSON body POSTed to `/api/v1/convert` through nginx → **`413 Request Entity Too Large`**
(`client_max_body_size 8k`). The API also caps the body at 8 KB itself and returns
`413` with `{"error":{"code":"payload_too_large"}}` if reached directly.

### Spoofed `X-Forwarded-For`

`GET /api/v1/to-gole?value=123456` with header `X-Forwarded-For: 203.0.113.9` → `200`;
the API log for that request shows `"ip":"172.20.0.3"` (nginx's address), not the
spoofed value — nginx overwrites the header with `$remote_addr`.

## 3. Production compose stack with a placeholder certificate

`bash scripts/smoke-prod-local.sh` — `docker-compose.prod.yml` (api, nginx, certbot,
uptime-kuma), a self-signed placeholder certificate for `localhost`, results in
`results/prod-local-test.json`:

```sh
== 3/5 start the production stack and wait for healthchecks
gole-api-smoke-api-1 => Up 36 seconds (healthy)
gole-api-smoke-certbot-1 => Up 35 seconds
gole-api-smoke-nginx-1 => Up 31 seconds (healthy)
gole-api-smoke-uptime-kuma-1 => Up 36 seconds (healthy)
== 4/5 checks over HTTP and TLS
http://localhost/health  -> 301 https://localhost/health
https://localhost/health -> 200 {"status":"ok","service":"gole-converter-api","version":"1.0.0","core":"1.0.0","uptimeSeconds":36}
https://localhost/api/v1/to-gole?value=123456 -> gole 123456, 3 pairs: true
9 KB POST body -> 413 (client_max_body_size 8k)
200: 20   429: 20   other: 0
/health: 25/25 answered 200
== 5/5 memory (docker stats, idle) and result
gole-api-smoke-nginx-1 18.6MiB / 64MiB
gole-api-smoke-uptime-kuma-1 103.1MiB / 256MiB
gole-api-smoke-certbot-1 3.4MiB / 128MiB
gole-api-smoke-api-1 14.3MiB / 192MiB
"verdict": "PASS"
```

Idle memory (measured, `docker stats --no-stream`): **139.4 MiB total** — api 14.3,
nginx 18.6, certbot 3.4, uptime-kuma 103.1 MiB.

Earlier manual run of the same stack: `https://localhost/health` returned the JSON body,
`curl -skI` showed `Strict-Transport-Security: max-age=31536000; includeSubDomains`,
`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `cache-control: no-store`;
`http://127.0.0.1:3001/` (Uptime Kuma, loopback only) answered `302` (redirect to setup/login).

Things learned while doing this (kept in the repo because they are real failure modes):

- The nginx image only runs its `/docker-entrypoint.d/*.sh` scripts when the container
  command starts with `nginx`; a custom `command:` that starts with `sh` skips the
  template rendering, and nginx serves the stock default config. The compose file now
  calls `/docker-entrypoint.d/20-envsubst-on-templates.sh` explicitly before the reload
  loop.
- The nginx healthcheck uses `curl -fsSk https://127.0.0.1/health` (curl is in the
  image; BusyBox `wget` has no TLS flag and cannot skip the placeholder certificate).

## 4. Rollback drill — `bash scripts/rollback-drill.sh`

Real `scripts/deploy.sh` and `scripts/rollback.sh` against a throwaway local registry
(`registry:2` on `127.0.0.1:5055`) and `tests/drill/docker-compose.drill.yml`
(`results/rollback-drill.json`):

```json
{
  "ranAt": "2026-12-20T16:36:32Z",
  "registry": "localhost:5055/gole-converter-api",
  "deployGoodSeconds": 7,
  "badDeploySeconds": 26,
  "badDeployExitCode": 1,
  "autoRollbackTo": "drill-good",
  "healthBeforeManualRollback": 503,
  "manualRollbackSeconds": 7,
  "manualRollbackTo": "drill-good",
  "manualRollbackLimitSeconds": 300,
  "verdict": "PASS"
}
```

Log excerpt: `wait_api_healthy: container is unhealthy after 12s` → `deploy: drill-bad
did not become healthy` → `deploy: rolling back to drill-good` → `rollback: now running
drill-good (healthy)` → `deploy.sh drill-bad exited 1 after 26s`.

## 5. Images

| Image | Size on disk (Docker Desktop, amd64) | arm64 build on Docker Hub |
|---|---|---|
| `gole-converter-api` (from `api/Dockerfile`) | 243 MB | built from `node:22.24.0-alpine` (arm64 available) |
| `nginx:1.31.11-alpine` | — | yes |
| `certbot/certbot:v5.12.1` | — | yes |
| `louislam/uptime-kuma:2.5.13-slim` | — | yes |
| `registry:2` (drill only) | — | yes |

Tag metadata from `https://hub.docker.com/v2/repositories/<repo>/tags/<tag>` on 20 Dec 2026.
All four images used in production publish `arm64`; the local runs were `amd64`.

## 6. Cost data

```sh
node scripts/fetch-prices.mjs     # -> docs/data/prices-2026-12-20.json
node scripts/cost-model.mjs       # -> results/cost.json, docs/cost.md
```

```
EC2: t3.micro $0.0112/h, t4g.micro $0.0056/h, t4g.medium $0.0224/h, t4g.small $0.0112/h, t3.small $0.0224/h
EBS: gp3 $0.0912/GB-month, snapshot $0.05/GB-month (ap-south-1)
IPv4: $0.005/h per in-use public IPv4 address
Data transfer: first 100 GB/month free (global), then $0.1093/GB up to 10 TB (ap-south-1)
Domain .in: $7.83/year registration and renewal (Porkbun)
FX: 1 USD = 92.31 INR (ECB reference, 2026-12-18)
total: $17.94 = ₹1655.76 (cap ₹3000, headroom ₹1344 / 44.8%)
```

All cost figures are **calculated** from list prices × assumed quantities; see
[cost.md](cost.md) for the table and the source URLs.

## 7. Validation

- `uv run --with pyyaml python -c "yaml.safe_load(...)"` on both workflow files → OK
  (this caught an unquoted `name: Dev stack: …` that YAML rejects).
- `docker compose config -q` on both compose files → exit 0.
- `nginx -t` on the dev config and on the rendered prod template → OK (in CI and locally).
- JSON parse of `iam/*.json`, `results/*.json` → OK.

## 8. Not measured (no AWS account, domain or SMTP used)

- Let's Encrypt issuance and renewal against a real domain (only the placeholder
  certificate path was exercised).
- The `deploy` SSH job against a real EC2 host (the GHCR `build` push did run in CI — see §9).
- Uptime Kuma monitor creation and alert delivery (the container starts; the monitor is
  a 3-click setup in its UI, documented in [uptime.md](uptime.md)).
- Memory and CPU on a t4g.small (measured only on Docker Desktop on Windows 11).

## 9. CI on GitHub-hosted runners

Run [50655257394](https://github.com/xyushman/gole-cloud-devops-low-cost-public-demo/actions/runs/50655257394), push of `6f48819`, 20 Dec 2026:

| Job | Time | Result |
|---|---|---|
| `test` | 2m4s | unit tests 11/11, compose config, `nginx -t` (dev + prod), dev stack + rate limit (20 × 200 / 20 × 429, first 429 at request 21), production compose smoke **PASS**, rollback drill **PASS** |
| `build` | 34s | pushed `ghcr.io/xyushman/gole-converter-api:sha-6f48819` |
| `deploy` | — | skipped (`DEPLOY_ENABLED` not set, no EC2 host) |
| `rollback` | — | skipped (manual only) |

The `test-results` artifact holds the CI copies of `rate-limit-test.json`,
`prod-local-test.json` (verdict PASS, 127 MiB total idle on the runner) and
`rollback-drill.json` (good deploy 7 s, bad deploy auto-rolled back in 23 s, manual
rollback 6 s, verdict PASS). Anonymous
`https://ghcr.io/v2/xyushman/gole-converter-api/tags/list` returns `sha-6f48819`, so the
package is public and the host needs no registry login.

The first run (50655033795) failed at the rollback drill with
`scripts/deploy.sh: Permission denied`. The scripts had been committed from Windows
without the executable bit; fixed in `6f48819` (`git update-index --chmod=+x`). The
drill executes the real scripts directly, so CI now checks the bit on every push.
