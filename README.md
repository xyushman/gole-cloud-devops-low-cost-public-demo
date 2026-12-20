# Low-cost public demo infrastructure for the Gole converter API

Take-home submission for the **Cloud & DevOps** round, Question 3: a public Gole
converter API on one AWS EC2 Ubuntu instance with Docker, an nginx reverse proxy, TLS
with Certbot, per-IP rate limiting, health checks, CI/CD, self-hosted uptime alerts,
least-privilege IAM and a tested rollback — inside **₹3,000/month**.

- **Architecture (one page):** [`docs/architecture.pdf`](docs/architecture.pdf) · [`docs/architecture.png`](docs/architecture.png) · [`docs/architecture.md`](docs/architecture.md)
- **Cost table (estimate, with sources):** [`docs/cost.md`](docs/cost.md) · [`results/cost.json`](results/cost.json)
- **Security checklist:** [`docs/security.md`](docs/security.md)
- **Rollback instructions + drill:** [`docs/rollback.md`](docs/rollback.md) · [`results/rollback-drill.json`](results/rollback-drill.json)
- **Uptime monitoring:** [`docs/uptime.md`](docs/uptime.md)
- **Evidence (commands and outputs):** [`docs/evidence.md`](docs/evidence.md)
- **Sources:** [`docs/sources.md`](docs/sources.md)
- **Editor answer:** [`docs/answer-q3.md`](docs/answer-q3.md)

> **Attribution.** Gole Number System™ by eSetu Solutions Pvt. Ltd. - https://esetu.in

## What is here

| Brief asks for | Where |
|---|---|
| Instance type and region justified against ₹3,000/month | [`docs/cost.md`](docs/cost.md) — t4g.small, ap-south-1 (Mumbai), **≈ ₹1,656/month incl. 18% GST (calculated)** |
| Containerised API (stub converter) with `/health` and a container healthcheck | [`api/`](api/) — `Dockerfile`, `server.mjs`, `gole.mjs`, 11 tests; `/health` |
| docker-compose | [`docker-compose.yml`](docker-compose.yml) (local dev, HTTP) · [`docker-compose.prod.yml`](docker-compose.prod.yml) (api, nginx, certbot, uptime-kuma) |
| nginx reverse proxy, TLS with Certbot, automatic renewal | [`nginx/templates/default.conf.template`](nginx/templates/default.conf.template), [`nginx/dev/default.conf`](nginx/dev/default.conf), [`scripts/init-tls.sh`](scripts/init-tls.sh) |
| Rate limit per IP + request size limits, shown working | `limit_req` 30 r/min burst 20 → 429; `limit_conn` 10; `client_max_body_size 8k` → 413; [`scripts/rate-limit-test.mjs`](scripts/rate-limit-test.mjs); measured below |
| GitHub Actions build, test, deploy; secrets not in the repo | [`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml); `.env.example` only |
| Self-hosted uptime alerts, where they go | Uptime Kuma 2.5.13 on `127.0.0.1:3001` + GitHub dead-man's switch [`.github/workflows/uptime-watch.yml`](.github/workflows/uptime-watch.yml); [`docs/uptime.md`](docs/uptime.md) |
| Least-privilege IAM, security group, SSH hardening | [`iam/`](iam/) (trust + role + operator policies, no AWS keys anywhere), [`scripts/setup-ec2.sh`](scripts/setup-ec2.sh), [`docs/security.md`](docs/security.md) |
| Rollback in under 5 minutes | [`scripts/rollback.sh`](scripts/rollback.sh), [`docs/rollback.md`](docs/rollback.md) — **measured 7 s** (manual) and 26 s (auto-rollback) in the drill |
| One-page architecture diagram (PNG/PDF) | [`docs/architecture.pdf`](docs/architecture.pdf) · [`docs/architecture.png`](docs/architecture.png) |
| Monthly cost table in ₹, marked as an estimate, with links and dates | [`docs/cost.md`](docs/cost.md) |
| Security checklist | [`docs/security.md`](docs/security.md) |

## Gole packages and versions used

| Package | Version | Licence | Used for |
|---|---|---|---|
| `@gole-number-system/gole-core` | 1.0.0 | MIT | **all** decimal ↔ Gole conversion: `toGole()`, `golePairs()`, `goleCount()`, `fromGole()`, `toGolePUA()`, `goleLabel()`, `parseDecimal()`, `formatDecimal()` — no own digit mapping anywhere |
| `@esetu-solutions/gole-number-system-fonts` | 1.0.2 | SEE LICENSE IN LICENSE.md — Gole Number System Community Licence v1.0 | installed as a dependency of gole-core (not served by this API; the API returns text, the font is for pages that render it) |

**No Python adapter.** The brief says to mirror gole-core's function names in Python
only *if Python code is written*. This API is Node.js, so it calls the official
`@gole-number-system/gole-core` directly; there is no second implementation to drift
from the official one. (If a Python client is ever needed, the HTTP API is the shared
contract.) The Gole font files are not modified or redistributed by this repository;
the licence's attribution line is in this README and in every API index response.

Other pinned images / tools: `node:22.24.0-alpine` (build + runtime), `nginx:1.31.11-alpine`,
`certbot/certbot:v5.12.1`, `louislam/uptime-kuma:2.5.13-slim`, `registry:2` (rollback drill only),
Node 22.14.0 on the dev machine.

## Repository layout

```
api/                         Gole converter API (Node 22, node:http, no framework)
  server.mjs                 routes: /health, /api/v1, /api/v1/to-gole, /api/v1/from-gole, POST /api/v1/convert
  gole.mjs                   validation + response shape; calls gole-core for everything
  test/api.test.mjs          11 tests (node:test), real gole-core
  Dockerfile                 node:22.24.0-alpine, USER node, HEALTHCHECK
docker-compose.yml           local dev stack: api + nginx on http://localhost:8080
docker-compose.prod.yml      production: api, nginx (80/443), certbot, uptime-kuma (127.0.0.1:3001)
nginx/dev/default.conf       dev: rate limit, size limit, no TLS
nginx/templates/default.conf.template  prod: TLS, redirect, HSTS, ACME webroot, rate limit
scripts/setup-ec2.sh         one-time host setup (docker, deploy user, SSH hardening, ufw, fail2ban, clone)
scripts/init-tls.sh          placeholder cert -> Let's Encrypt -> reload
scripts/deploy.sh <tag>      pull, remember previous tag, up -d api, wait healthy (auto-rollback on failure)
scripts/rollback.sh [tag]    back to the previous (or given) image tag
scripts/rollback-drill.sh    the real deploy.sh/rollback.sh against a local registry -> results/rollback-drill.json
scripts/smoke-prod-local.sh  production compose with a placeholder cert on localhost -> results/prod-local-test.json
scripts/rate-limit-test.mjs  burst / paced rate-limit test through nginx
scripts/wait-for.mjs         poll /health until 200 {"status":"ok"}
scripts/lib.sh               shared bash helpers
scripts/fetch-prices.mjs     fetch list prices -> docs/data/prices-2026-12-20.json
scripts/cost-model.mjs       cost table -> results/cost.json + docs/cost.md
scripts/render-diagram.sh    docs/architecture.html -> .png + .pdf
iam/                         instance trust policy, instance role policy, operator policy, README
tests/drill/                 broken image (healthcheck 503) + throwaway compose for the drill
results/                     measured outputs: rate-limit-test-burst.json, rate-limit-test-paced.json,
                             prod-local-test.json, rollback-drill.json, cost.json
docs/                        architecture (md/svg/html/png/pdf), cost.md, security.md, rollback.md,
                             uptime.md, evidence.md, sources.md, answer-q3.md, data/prices-2026-12-20.json
.github/workflows/ci-cd.yml  test -> build (GHCR) -> deploy (SSH, gated by DEPLOY_ENABLED) -> manual rollback
.github/workflows/uptime-watch.yml  external 15-minute health check (dead-man's switch)
.env.example                 the only env file in git; no secrets
```

## Run it locally

Requirements: Docker (with Compose v2), Node ≥ 22.14, bash (Git Bash on Windows), curl.
No AWS account, no domain, no secrets needed.

```sh
# 1. API unit tests (11 tests, real gole-core)
cd api && npm ci && npm test && cd ..

# 2. Dev stack: api + nginx (HTTP, no TLS) on http://localhost:8080
docker compose up --build -d
node scripts/wait-for.mjs http://localhost:8080/health 60
curl "http://localhost:8080/api/v1/to-gole?value=123456"
node scripts/rate-limit-test.mjs --base http://localhost:8080 --n 40 --json results/rate-limit-test-burst.json
docker compose down

# 3. Production compose on localhost with a self-signed placeholder certificate
bash scripts/smoke-prod-local.sh        # binds :80 and :443, writes results/prod-local-test.json

# 4. Rollback drill (needs Docker; starts registry:2 on 127.0.0.1:5055)
bash scripts/rollback-drill.sh          # writes results/rollback-drill.json

# 5. Cost estimate (needs internet: AWS price list, Porkbun, Frankfurter)
node scripts/fetch-prices.mjs && node scripts/cost-model.mjs
```

`api/server.mjs` can also be started without Docker: `cd api && npm ci && npm start`
→ `http://127.0.0.1:8080`.

### API

| Method | Path | Example |
|---|---|---|
| GET | `/health` | `{"status":"ok","service":"gole-converter-api","version":"1.0.0","core":"1.0.0","uptimeSeconds":36}` |
| GET | `/api/v1` | endpoint list and limits |
| GET | `/api/v1/to-gole?value=123456` | `{"input":"123456","gole":"123456","pairs":["12","34","56"],"count":3,"label":"123456","pua":"…","puaCodepoints":["U+E44D","U+E463","U+E479"],"negative":false}` |
| GET | `/api/v1/from-gole?gole=000042` | `{"input":"000042","decimal":"42","value":42,"exact":true,"canonicalGole":"42"}` |
| POST | `/api/v1/convert` `{"value": 1234.5}` | same shape as `to-gole` |

Errors are JSON: `{"error":{"code":"invalid_value","message":"…"}}` with 400 / 404 / 405 /
413 / 415. Limits: value ≤ 64 chars, ≤ 40 integer digits, ≤ 20 fraction digits, body ≤ 8 KB.
No sign-up, no key, no cookies, no storage.

## Deploy to EC2 (once, when you have an AWS account)

Estimated steps; **not run** for this submission (no AWS account was used). Region
`ap-south-1`, Ubuntu 24.04 LTS, `t4g.small`, 20 GB gp3, 1 public IPv4, security group
from [`docs/security.md`](docs/security.md).

```sh
# 0. DNS: A record  gole-api.example.com -> <elastic IP>
# 1. Launch the instance (key pair: ed25519), attach the security group and the
#    gole-api-instance role from iam/README.md.  User data (optional):
#      #!/bin/bash
#      curl -fsSL https://raw.githubusercontent.com/xyushman/gole-cloud-devops-low-cost-public-demo/main/scripts/setup-ec2.sh -o /tmp/setup.sh
#      SSH_PUBKEY="ssh-ed25519 AAAA…" bash /tmp/setup.sh
#    or, after SSH-ing in as ubuntu:
#      sudo SSH_PUBKEY="$(cat ~/.ssh/authorized_keys | head -n1)" bash scripts/setup-ec2.sh
# 2. On the server as deploy:
cd /opt/gole-api
cp .env.example .env && nano .env         # DOMAIN, LETSENCRYPT_EMAIL, IMAGE_TAG=sha-…
./scripts/init-tls.sh                     # placeholder cert, Let's Encrypt, nginx reload
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps
curl -fsS https://gole-api.example.com/health
# 3. Uptime Kuma: ssh -L 3001:127.0.0.1:3001 deploy@<host>, open http://localhost:3001,
#    create the admin user and the monitor (docs/uptime.md)
```

GitHub setup (Settings → Secrets and variables → Actions):

| Kind | Name | Value |
|---|---|---|
| Secret (environment `production`) | `DEPLOY_HOST` | public IP or DNS name of the instance |
| Secret (environment `production`) | `DEPLOY_USER` | `deploy` |
| Secret (environment `production`) | `DEPLOY_SSH_KEY` | private key of the `deploy` user (ed25519, whole PEM) |
| Secret (environment `production`) | `DEPLOY_HOST_KEY` | output of `ssh-keyscan -t ed25519 <host>` |
| Variable | `DOMAIN` | `gole-api.example.com` |
| Variable | `DEPLOY_ENABLED` | `true` once the host exists (until then `deploy` is skipped) |

Generate the deploy key pair with `ssh-keygen -t ed25519 -f deploy_key -N ""` and put
the public half into `/home/deploy/.ssh/authorized_keys` (or pass it as `SSH_PUBKEY` to
`setup-ec2.sh`). Never commit the private half.

## Results

Measured locally on 20 December 2026 (Docker Desktop 29.10.1, Linux containers, Windows
11, Node 22.14.0). Commands and raw outputs: [`docs/evidence.md`](docs/evidence.md).

| Check | Result | Label |
|---|---|---|
| API unit tests against real `gole-core` 1.0.0 | 11/11 pass | measured |
| `npm audit --omit=dev` | 0 vulnerabilities (3 packages) | measured |
| Rate limit, burst of 40 through nginx | 21 × 200, then 19 × 429; first 429 at request 22 | measured |
| Rate limit, paced at 1 req/s | 20 × 200, 0 × 429 | measured |
| `/health` during the burst | 25/25 × 200 (never limited) | measured |
| 9 KB body through nginx | 413 (`client_max_body_size 8k`) | measured |
| Spoofed `X-Forwarded-For` | ignored; API logs nginx's address | measured |
| Production compose (api, nginx, certbot, uptime-kuma) | all four healthy; HTTP 301 → HTTPS; `/health` 200; conversion 200; rate limit 20 × 200 / 20 × 429 over TLS | measured (self-signed placeholder cert for `localhost`) |
| Idle memory, four containers | 139.4 MiB total (api 14.3, nginx 18.6, certbot 3.4, uptime-kuma 103.1) | measured |
| Rollback drill: good deploy / bad deploy / manual rollback | 7 s / 26 s (auto-rollback, exit 1) / **7 s** — limit 300 s | measured |
| API image size on disk | 243 MB (amd64) | measured |
| Monthly cost | **≈ ₹1,656 incl. 18% GST** — cap ₹3,000, headroom ₹1,344 (44.8%) | calculated from list prices fetched 20 Dec 2026 |
| CI on GitHub-hosted runners | run 50655257394: `test` 2m4s (all checks incl. prod smoke + rollback drill), `build` 34s → `ghcr.io/xyushman/gole-converter-api:sha-6f48819`; `deploy` skipped (no host yet) | measured (Actions run, 20 Dec 2026) |
| Let's Encrypt issuance, EC2 deploy, Uptime Kuma alerts | scripted, **not run** — no AWS account, domain or SMTP credentials were used | not run |

### Cost at a glance (estimate — see [`docs/cost.md`](docs/cost.md))

| Line | USD/month | ₹/month |
|---|---:|---:|
| EC2 t4g.small (2 vCPU, 2 GiB, ARM64), ap-south-1, 730 h | $8.18 | ₹755 |
| EBS gp3 20 GB | $1.82 | ₹168 |
| EBS snapshot 20 GB (assumed) | $1.00 | ₹92 |
| Public IPv4, 1 address | $3.65 | ₹337 |
| Data transfer out, 20 GB (first 100 GB free) | $0.00 | ₹0 |
| .in domain, $7.83/year | $0.65 | ₹60 |
| GST 18% on AWS lines (assumed) | $2.64 | ₹243 |
| **Total** | **$17.94** | **₹1,656** |

1 USD = ₹92.31 (ECB reference, 18 Dec 2026). Prices are list prices; nothing here is a
measured AWS bill.

## Known limits

- **No AWS deployment.** No AWS account, domain or SMTP credentials were used. The
  Docker stack (dev and production compose, TLS handshake with a placeholder cert, rate
  limit, 413, healthchecks, rollback) was run locally; Let's Encrypt issuance, the SSH
  deploy to EC2 and the Uptime Kuma alert delivery are scripted and documented but not
  executed. Timings are from Docker Desktop on Windows, not from a t4g.small.
- **arm64 vs amd64.** The chosen instance is ARM64; all four images publish arm64
  builds, but the local runs were amd64.
- **No Python package, no Python adapter.** The API is Node.js and uses the official
  `@gole-number-system/gole-core`; nothing is reimplemented.
- **Rate limit is per IP.** `limit_req` with `$binary_remote_addr` stops one client;
  a distributed client could still saturate a 2 vCPU box. There is no WAF or CDN.
- **`deploy` is in the `docker` group** — root-equivalent on the host, the normal price
  of compose deploys. The host holds no AWS credentials; the SSH key lives in the
  `production` environment.
- **The cost is an estimate.** Quantities (20 GB volume, 20 GB snapshot, 20 GB egress,
  18% GST) are assumptions; prices change. Re-run `fetch-prices.mjs` + `cost-model.mjs`.
- **`iam/operator-policy.json` has placeholders** (`ACCOUNT_ID`, `INSTANCE_ID`) to fill in.
- **Single instance, no HA.** One instance by design (the brief); recovery is
  `rollback.sh` for a bad release, or rebuild from `setup-ec2.sh` if the host is lost.

## Licence

This repository's own code and text are released under the [MIT licence](LICENSE). That
licence does not cover the Gole Number System, the Gole fonts or the Gole symbol artwork,
which are governed by the [Gole Number System Community Licence v1.0](https://www.esetu.in/gole-number-system/licence)
— see [`NOTICE.md`](NOTICE.md) for the full scope and attribution.
Gole Number System™ by eSetu Solutions Pvt. Ltd. - https://esetu.in

No passwords, API keys or tokens are in this repository; `.env.example` holds only
placeholders. No personal data of any real person is used (the IP addresses in tests are
loopback or documentation ranges such as 203.0.113.9).

## AI assistance

The API stub, compose files, nginx configs, scripts, workflow, diagram source and docs
were drafted with an AI coding assistant (DeepSeek V4.1 Flash via OpenCode) and then
run, debugged and verified locally. Every measured number is reproducible from
[`docs/evidence.md`](docs/evidence.md); every calculated number comes from the list
prices cited in [`docs/sources.md`](docs/sources.md). Gole conversion is the official
package's code, not generated.
