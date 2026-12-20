**Repo:** https://github.com/xyushman/gole-cloud-devops-low-cost-public-demo — code, scripts, CI workflows, `docs/architecture.pdf` (one page), cost table, security checklist, rollback, evidence. Attached: `docs/report.pdf`.

## Design

One EC2 **t4g.small** (2 vCPU, 2 GiB, ARM64), **ap-south-1 (Mumbai)**, Ubuntu 24.04. Four containers on one private Docker network: `api` (Node 22, `node:http`, official `@gole-number-system/gole-core` 1.0.0, non-root, healthcheck), `nginx` (the only public ports 80/443), `certbot` (renews twice a day; nginx reloads every 6 h), `uptime-kuma` (bound to 127.0.0.1:3001 only). No Python adapter: the API is Node and calls the official package directly.

## Cost — estimate, not a bill (list prices fetched 20 Dec 2026, 1 USD = ₹92.31)

| Line | ₹/month |
|---|---:|
| EC2 t4g.small, 730 h | 755 |
| EBS gp3 20 GB | 168 |
| EBS snapshot 20 GB (assumed) | 92 |
| Public IPv4 | 337 |
| Data transfer 20 GB (first 100 GB free) | 0 |
| .in domain ($7.83/yr) | 60 |
| GST 18% (assumed) | 243 |
| **Total** | **1,656** |

Headroom under the ₹3,000 cap: ₹1,344 (44.8%). t4g.micro instead → ≈₹1,210; 150 GB egress → ≈₹2,160. Every line cites its price source and date in `docs/cost.md`; quantities are labelled assumed.

## What was run (measured locally, Docker Desktop, 20 Dec 2026)

- Rate limit through nginx (30 req/min per IP, burst 20): a 40-request burst → **21 × 200 then 19 × 429**; 1 req/s paced → 20 × 200; `/health` 25/25 × 200 (never limited); 9 KB body → **413**; spoofed X-Forwarded-For ignored.
- Production compose (api, nginx, certbot, uptime-kuma) with a self-signed placeholder cert: all four healthy, HTTP→HTTPS 301, `/health` 200 over TLS, rate limit works over TLS; idle memory 139 MiB.
- Rollback drill with the real `deploy.sh` / `rollback.sh`: **manual rollback 7 s**, broken release (health 503) auto-rolled back in 26 s.
- API: 11/11 tests against real gole-core.

## Security (least privilege)

No AWS keys anywhere. CI deploys over SSH as the OS user `deploy` (key in GitHub environment `production`, pinned host key); the EC2 instance role allows only Session Manager messages; workflow is `contents: read` with `packages: write` only on the build job. Security group: 443/80 public, 22 admin IP/32, egress 80/443/53. SSH key-only, `AllowUsers deploy`, `sshd -t` guarded. TLS 1.2/1.3 + HSTS; containers `no-new-privileges`, `cap_drop: ALL` on the API, memory limits, logs capped. 33-item checklist in `docs/security.md`.

## Rollback

`./scripts/rollback.sh` on the host (or Actions → ci-cd → Run workflow → `rollback_tag`): writes the previous tag to `.env`, recreates only the api container, waits for its healthcheck. Limit 300 s; measured 7 s.

## Alerts

Uptime Kuma checks `https://DOMAIN/health` every 60 s → on-call email alias (SMTP) or chat webhook; a GitHub Actions workflow checks the same URL every 15 min as a dead-man's switch for the whole instance.

## Assumptions and limits

No AWS account, domain or SMTP was used: Let's Encrypt issuance, the EC2 deploy and real alert delivery are scripted but not run. Timings are Docker Desktop amd64, not t4g.small arm64. Rate limit is per IP (no WAF/CDN). Cost quantities (20 GB volume/snapshot/egress, 18% GST) are assumed. Sources are cited in `docs/sources.md`; AI (DeepSeek V4.1 Flash via OpenCode) drafted code and docs, verified locally.
