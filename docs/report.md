# Low-cost public demo infrastructure for the Gole converter API

**Question 3 — Cloud & DevOps take-home.** One AWS EC2 Ubuntu instance running a public
Gole converter API: Docker, nginx reverse proxy, TLS with Certbot, per-IP rate limiting,
health checks, CI/CD, self-hosted uptime alerts, least-privilege IAM and a tested
rollback — **estimated ≈ ₹1,656/month incl. 18% GST, inside the ₹3,000 cap**.

**Repo:** https://github.com/xyushman/gole-cloud-devops-low-cost-public-demo
**Attribution:** Gole Number System™ by eSetu Solutions Pvt. Ltd. - https://esetu.in

> **Label convention used throughout:** *measured* = produced by a command run on
> 20 Dec 2026 (Docker Desktop 29.10.1 on Windows 11, Node 22.14.0); *calculated* = a
> cited list price times an assumed quantity; *assumed* = our choice, not verified;
> *not run* = scripted and documented, but needs an AWS account / domain / SMTP that
> were not used.

## 1. Answer in short

- **Instance:** `t4g.small` (2 vCPU, 2 GiB, ARM64) in **ap-south-1 (Mumbai)**, on-demand
  Linux at $0.0112/h → **₹755/month** (calculated).
- **Stack:** four containers on one instance — `api` (Node 22, official
  `@gole-number-system/gole-core` 1.0.0, non-root), `nginx` (the only public ports, 80
  and 443), `certbot` (Let's Encrypt, renews twice a day), `uptime-kuma` (loopback only,
  127.0.0.1:3001). Total idle memory **139.4 MiB (measured)**.
- **Rate limit that demonstrably works:** 30 req/min per IP, burst 20 → a 40-request
  burst through nginx got **21 × 200 then 19 × 429 (measured)**; 1 req/s paced got
  20 × 200; `/health` stayed 25/25 × 200. 9 KB body → **413**. A spoofed
  `X-Forwarded-For` is overwritten and ignored.
- **Rollback:** `scripts/rollback.sh` puts the previous image tag back and waits for the
  healthcheck — **7 s measured** in the drill (limit 300 s); a bad release is rolled back
  automatically in **26 s**. Also a manual `rollback_tag` workflow in GitHub Actions.
- **Security:** no AWS access key anywhere — CI deploys over SSH as the OS user `deploy`;
  the EC2 instance role allows only Session Manager messages; security group opens 443
  and 80 publicly and 22 to the admin IP only; SSH is key-only with `AllowUsers deploy`.
- **Monitoring:** Uptime Kuma checks `https://$DOMAIN/health` every 60 s and alerts an
  on-call email alias / chat webhook; a GitHub Actions scheduled workflow checks the same
  URL every 15 min as a dead-man's switch for the whole instance being down.
- **Not run:** no AWS account, domain or SMTP credentials were used. Everything that
  needs them (Let's Encrypt issuance, the EC2 SSH deploy, real alert delivery) is
  scripted and documented; the Docker stack itself was run locally, including the
  production compose file with a self-signed placeholder certificate.

## 2. Architecture

![Architecture diagram: traffic flow, TLS, rate limiting, CI/CD and monitoring](architecture.png)

*Source: `docs/architecture.svg`, rendered to `docs/architecture.png` (3360×2100) and
`docs/architecture.pdf` (one page). Text version: `docs/architecture.md`.*

**Traffic flow.** Client → HTTPS :443 → security group → nginx (TLS, HSTS, HTTP→HTTPS
301, `limit_req`, `limit_conn`, `client_max_body_size 8k`) → `proxy_pass
http://gole_api:8080` over the private Docker network (the API container publishes no
host port) → Node `node:http` API → JSON. `/health` is served by the API and is not
rate-limited.

**TLS.** `scripts/init-tls.sh` writes a self-signed placeholder certificate, starts
nginx, requests the real certificate with the ACME HTTP-01 webroot challenge
(`/.well-known/acme-challenge/` from the `certbot-www` volume) and reloads nginx. The
`certbot` container runs `certbot renew` every 12 hours; nginx reloads every 6 hours so a
renewed certificate is picked up without a restart. TLS 1.2 and 1.3 only, HSTS one year.

**Rate limiting.** `limit_req_zone $binary_remote_addr zone=api_per_ip:10m rate=30r/m;`
with `limit_req zone=api_per_ip burst=20 nodelay;` and `limit_conn 10` per IP; excess is
answered `429` immediately. `X-Forwarded-For` is overwritten with `$remote_addr`, so a
client cannot spoof its address to get a fresh bucket. `/health` is in a separate
location without the limit.

**CI/CD.** `.github/workflows/ci-cd.yml`:

| Job | Trigger | What it does | Credentials |
|---|---|---|---|
| `test` | every push and PR | API tests, `docker compose config`, `nginx -t` (dev + prod template), dev stack + rate-limit test, production compose smoke test with a placeholder cert, rollback drill | none |
| `build` | push to `main` | builds `api/Dockerfile`, pushes `ghcr.io/xyushman/gole-converter-api:sha-<7>` | `GITHUB_TOKEN`, `packages: write` (this job only) |
| `deploy` | push to `main`, only if variable `DEPLOY_ENABLED=true` | ssh `deploy@host` with a pinned host key → `scripts/deploy.sh sha-<7>` → TLS smoke test; on failure `scripts/rollback.sh` on the host | `DEPLOY_SSH_KEY` (GitHub environment `production`) |
| `rollback` | manual `workflow_dispatch` with `rollback_tag` | ssh → `scripts/rollback.sh <tag>` → TLS smoke test | same |

Workflow-level permission is `contents: read`; only the `build` job adds `packages:
write`. Secrets live in GitHub Secrets / the `production` environment; `.env` is
git-ignored and `.env.example` contains placeholders only.

## 3. Monthly cost estimate — one EC2 instance, Asia Pacific (Mumbai)

**Estimate, not a bill.** Prices fetched 20 Dec 2026 from the public AWS Price List and
Porkbun, converted at **1 USD = ₹92.31** (Frankfurter / ECB reference rate, 18 Dec 2026).
No AWS account was used: every line is **calculated** (list price × **assumed**
quantity), none is measured.

| Line | Basis (what is assumed) | Label | USD/month | ₹/month |
|---|---|---|---:|---:|
| EC2 compute — t4g.small (2 vCPU, 2 GiB), Asia Pacific (Mumbai), on-demand Linux | $0.0112/h × 730 h | calculated | $8.18 | ₹755 |
| EBS storage — gp3 root volume, 20 GB | $0.0912/GB-month × 20 GB (size assumed) | calculated | $1.82 | ₹168 |
| Backups — EBS snapshot, 20 GB | $0.05/GB-month × 20 GB (one full snapshot assumed) | calculated | $1.00 | ₹92 |
| Public IPv4 — 1 in-use address | $0.005/h × 730 h | calculated | $3.65 | ₹337 |
| Data transfer out — 20 GB/month | first 100 GB/month free, then $0.1093/GB (20 GB assumed) | calculated | $0.00 | ₹0 |
| Domain — .in, 1 year at Porkbun ($7.83/year) | ÷ 12 (one domain assumed) | calculated | $0.65 | ₹60 |
| **Subtotal, list prices before GST** | | calculated | **$15.30** | **₹1,412** |
| GST 18% on AWS lines | rate assumed; domain tax not included | calculated | $2.64 | ₹243 |
| **Total with GST** | | calculated | **$17.94** | **₹1,656** |
| Cap from the brief | | — | | ₹3,000 |
| **Headroom under the cap** | | calculated | | **₹1,344 (44.8%)** |

**Free:** Let's Encrypt certificate, Uptime Kuma (MIT, same instance), GitHub Actions
and GHCR for a public repo, the registrar's DNS nameservers (no Route 53 hosted zone).

**Why t4g.small and Mumbai.** eSetu is an Indian company and the audience is developers
trying an Indian numeral system, so Mumbai keeps latency low and data in India (assumed
audience; latency not measured). `t4g.small` costs the same as `t3.micro` ($0.0112/h)
but has 2 GiB instead of 1 GiB, and half of `t3.small` ($0.0224/h for 2 GiB). All four
images publish arm64 builds. Measured idle memory is 139 MiB, so `t4g.micro`
($0.0056/h) would fit — switching saves $4.09/month, total ≈ **₹1,210** (calculated);
2 GiB is kept for headroom during image pulls and updates.

**Sensitivities (calculated).** 150 GB/month egress → 50 GB × $0.1093 = $5.46 → total
≈ **₹2,160**, still under the cap. A free DDNS subdomain instead of a `.in` domain saves
₹60/month. Card/FX markups charged by the bank are not included.

**Sources (fetched 20 Dec 2026):** EC2 on-demand feed behind calculator.aws
(`b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/Asia%20Pacific%20(Mumbai)/Linux/index.json`,
published 2026-12-19), AWS Price List offers `AmazonEC2`, `AmazonVPC`, `AWSDataTransfer`
for `ap-south-1` (`pricing.us-east-1.amazonaws.com/offers/v1.0/aws/…`), pricing pages
`aws.amazon.com/ec2/pricing/on-demand/`, `/ebs/pricing/`, `/vpc/pricing/`,
`calculator.aws`; Porkbun public pricing endpoint (`api.porkbun.com/api/json/v3/pricing/get`);
Frankfurter (`api.frankfurter.app/latest?from=USD&to=INR`). The trimmed extract with URLs
and timestamps is `docs/data/prices-2026-12-20.json`; the table is regenerated by
`node scripts/fetch-prices.mjs && node scripts/cost-model.mjs`.

## 4. Security checklist

Full version with 33 items and status: `docs/security.md`. Summary:

- **IAM.** No AWS access keys in GitHub, on the host or in the repo. CI deploys over SSH
  as the OS user `deploy` (not an IAM user). EC2 instance role `gole-api-instance`
  trusts only `ec2.amazonaws.com` and allows only Session Manager messages (no S3, ECR,
  EC2, IAM, CloudWatch). Optional operator policy: describe the instance, reboot **that
  one instance ARN**, SSM session on it only. Workflow `contents: read`; `packages: write`
  only on the build job.
- **Secrets.** `.env` git-ignored, `.env.example` has placeholders only. GitHub Secrets:
  `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_HOST_KEY` (environment
  `production`, reviewers recommended); variables `DOMAIN`, `DEPLOY_ENABLED`. Uptime
  Kuma SMTP/webhook credentials live in its volume, not in git. The API logs method,
  path, status, ms, IP — no query values, no headers.
- **Ports.** Security group: ingress 443 + 80 from `0.0.0.0/0`, 22 from the admin IP
  `/32`; egress 80, 443, 53 only. Only nginx publishes host ports; `api` is on the Docker
  network only; Uptime Kuma binds `127.0.0.1:3001` (reach it via an SSH tunnel). ufw
  (22/80/443 in, 53/80/443 out) and fail2ban for sshd on the host.
- **SSH.** Key-only: `PasswordAuthentication no`, `KbdInteractiveAuthentication no`,
  `PermitRootLogin no`, `AllowUsers deploy`, `MaxAuthTries 3`; the drop-in is tested with
  `sshd -t` and removed if the test fails; applied only once `deploy` has a key. CI pins
  the host key (`StrictHostKeyChecking=yes`).
- **TLS.** Let's Encrypt via ACME HTTP-01 webroot, placeholder certificate only until the
  first real one; renewal twice a day, nginx reloads every 6 h; TLS 1.2/1.3, HSTS one
  year, HTTP → HTTPS 301; `nosniff`, `no-referrer`, `no-store` on every response.
- **Abuse.** `limit_req` 30 r/min burst 20 → 429; `limit_conn` 10 → 429;
  `client_max_body_size 8k` → 413; API body cap 8 KB; value ≤ 64 chars, ≤ 40 integer
  digits, ≤ 20 fraction digits; 3 s connect timeout, 10 s read timeout; `server_tokens
  off`; `X-Forwarded-For` overwritten; no `X-Powered-By`.
- **Containers.** API runs as `USER node`; `cap_drop: [ALL]` on the API;
  `no-new-privileges:true` on all four; memory limits (api 192m, nginx 64m, certbot
  128m, kuma 256m); logs capped at 10 MB × 3; base images pinned by tag; `npm ci
  --omit=dev --ignore-scripts`, `npm audit` clean.
- **Updates.** `unattended-upgrades` on the host; images rebuilt monthly or when a CVE
  drops.
- **Known gaps (stated plainly).** Per-IP limit only — no WAF/CDN, a distributed client
  can still saturate 2 vCPU. `deploy` is in the `docker` group (root-equivalent on the
  host; the host holds no AWS credentials). No secret manager. `iam/operator-policy.json`
  has `ACCOUNT_ID`/`INSTANCE_ID` placeholders.

## 5. Rollback — under 5 minutes

```sh
ssh deploy@<host> && cd /opt/gole-api
./scripts/rollback.sh            # back to .previous-tag (the last good tag)
./scripts/rollback.sh sha-1a2b3c4  # or a specific tag from the list it prints
```

`rollback.sh` reads the target tag (argument or `.previous-tag`, written by `deploy.sh`
before every deploy), pulls it best-effort (the image is already local), rewrites
`IMAGE_TAG` in `.env` in place, recreates **only** the `api` container (`up -d --no-deps
api`), polls its healthcheck every 2 s for up to 90 s and exits 0 on healthy. From the
browser: **Actions → ci-cd → Run workflow → `rollback_tag: sha-1a2b3c4`** runs the same
script over SSH and repeats the TLS smoke test. If the scripts are gone, `docs/rollback.md`
has the three manual commands.

**Drill — measured, not projected** (`bash scripts/rollback-drill.sh`, real `deploy.sh`
and `rollback.sh` against a local registry, `results/rollback-drill.json`):

| Step | Result | Seconds |
|---|---|---:|
| `deploy.sh drill-good` | healthy, `/health` 200 | 7 |
| `deploy.sh drill-bad` (healthcheck answers 503) | healthcheck failed → **auto-rollback** to `drill-good`, exit 1 | 26 |
| manual swap to `drill-bad` (`/health` 503), then `rollback.sh` | healthy, `/health` 200 | **7** |

Limit 300 s; drill healthcheck interval 5 s vs 30 s in production, so a production
rollback may take ~25 s longer — still far under 5 minutes.

## 6. What was measured (local, 20 Dec 2026)

| Check | Result | Label |
|---|---|---|
| API unit tests against real `gole-core` 1.0.0 | 11/11 pass | measured |
| Rate limit, 40-request burst through nginx | 21 × 200, 19 × 429, first 429 at request 22 | measured |
| Rate limit, 20 requests paced at 1/s | 20 × 200, 0 × 429 | measured |
| `/health` during the burst | 25/25 × 200 | measured |
| 9 KB body through nginx | 413 | measured |
| Spoofed `X-Forwarded-For` | ignored; API logs nginx's address | measured |
| Production compose (api, nginx, certbot, uptime-kuma) with placeholder cert | all healthy; HTTP 301 → HTTPS; `/health` 200; conversion 200; over TLS 20 × 200 / 20 × 429 | measured |
| Idle memory, four containers | 139.4 MiB total | measured |
| Rollback drill | 7 s manual, 26 s auto-rollback | measured |
| API image size on disk | 243 MB (amd64) | measured |
| Monthly cost | ≈ ₹1,656 incl. 18% GST | calculated |

## 7. Assumptions, limits, what was not run

- **Not run:** Let's Encrypt issuance for a real domain (placeholder certificate path
  exercised locally), the GitHub Actions `build` push to GHCR and `deploy` over SSH to a
  real EC2 host, Uptime Kuma monitor creation and real alert delivery. The scripts those
  steps call were exercised locally.
- **Platform:** measured on Docker Desktop (Linux containers) on Windows 11, amd64; the
  chosen instance is arm64 (all four images publish arm64 builds) and was not benchmarked.
- **Cost is an estimate:** quantities are assumptions and list prices change; GST at 18%
  is assumed.
- **One instance by design:** no HA; a lost host is rebuilt with `setup-ec2.sh`,
  `init-tls.sh` and `deploy.sh`.
- **No Python adapter:** the API is Node.js and calls the official gole-core directly;
  nothing is reimplemented. No official Python package is claimed.
- **Synthetic data only:** the example values (`123456`, `000042`, …) are the brief's own
  examples; test IPs are loopback or documentation ranges.

## 8. Reproduce

```sh
cd api && npm ci && npm test && cd ..
docker compose up --build -d && node scripts/wait-for.mjs http://localhost:8080/health 60
node scripts/rate-limit-test.mjs --base http://localhost:8080 --n 40 --json results/rate-limit-test-burst.json
docker compose down
bash scripts/smoke-prod-local.sh
bash scripts/rollback-drill.sh
node scripts/fetch-prices.mjs && node scripts/cost-model.mjs
```

## 9. Sources (short list; full list with what each was used for in `docs/sources.md`)

- Gole: npm `@gole-number-system/gole-core@1.0.0` (MIT) and its README;
  `@esetu-solutions/gole-number-system-fonts@1.0.2`; Gole Number System Community Licence
  v1.0 — https://www.esetu.in/gole-number-system/licence; technology integration page —
  https://www.esetu.in/gole-number-system/technology-integration.
- nginx: limit_req, limit_conn, client_max_body_size, proxy_set_header, ssl modules
  (nginx.org/en/docs/http/…); official image template/envsubst README.
- Certbot/Let's Encrypt: eff-certbot.readthedocs.io/en/stable/using.html;
  letsencrypt.org/docs/challenge-types/ and /docs/faq/.
- Docker: compose startup order, healthcheck reference, Ubuntu install docs; Docker Hub
  tag metadata for the pinned tags and arm64 builds.
- Uptime Kuma: https://github.com/louislam/uptime-kuma.
- GitHub: Actions workflow syntax, secrets, environments, GHCR, Actions billing.
- AWS: Price List feeds for ap-south-1 (EC2, VPC, DataTransfer), aws.amazon.com pricing
  pages, calculator.aws; Porkbun pricing endpoint; Frankfurter (ECB) USD→INR.
