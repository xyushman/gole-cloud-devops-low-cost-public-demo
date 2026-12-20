# Architecture — one page

Open [`architecture.png`](architecture.png) (3360×2100) or [`architecture.pdf`](architecture.pdf) (one page). Source: [`architecture.svg`](architecture.svg), rendered through [`architecture.html`](architecture.html) by `scripts/render-diagram.sh`.

## Traffic flow

```
Developer / forum user
  │  HTTPS :443 (no sign-up, no key)
  ▼
EC2 t4g.small · ap-south-1 · security group: 443 + 80 from anywhere, 22 from admin IP/32 only
  │
  ▼
nginx 1.31.11-alpine — the only container with published ports (80, 443)
  │  TLS 1.2/1.3 (Let's Encrypt), HSTS, HTTP → HTTPS 301
  │  limit_req 30 req/min per IP, burst 20, nodelay → 429
  │  limit_conn 10 per IP → 429 · client_max_body_size 8k → 413
  │  /health is not rate-limited
  ▼  proxy_pass http://gole_api:8080  (Docker network only — never published on the host)
api — node:22.24.0-alpine, USER node, node:http
  │  GET /health · GET /api/v1/to-gole?value= · GET /api/v1/from-gole?gole=
  │  POST /api/v1/convert {"value": …}
  │  all conversion: @gole-number-system/gole-core 1.0.0
  ▼
JSON response
```

## TLS and renewal

1. `scripts/init-tls.sh` (once, on the server): writes a self-signed placeholder certificate at `/etc/letsencrypt/live/$DOMAIN/`, starts nginx, requests the real certificate with the ACME HTTP-01 webroot challenge (`/.well-known/acme-challenge/` → `certbot-www` volume), reloads nginx.
2. The `certbot` container runs `certbot renew --webroot -w /var/www/certbot --quiet` every 12 hours.
3. The `nginx` container reloads every 6 hours (`nginx -s reload`) so a renewed certificate is picked up without a restart.

## Rate limiting

`limit_req_zone $binary_remote_addr zone=api_per_ip:10m rate=30r/m;` and `limit_req zone=api_per_ip burst=20 nodelay;`. A client gets 20 requests immediately plus one every 2 s (30/min); excess is answered `429` at once. `/health` is in its own location without the limit, so monitoring is never throttled. `X-Forwarded-For` is overwritten with `$remote_addr`, so a client cannot spoof its address to dodge the limit.

Measured (local, see [evidence.md](evidence.md)): 40-request burst → 21 × `200`, 19 × `429`; 20 requests paced at 1/s → 20 × `200`, 0 × `429`; `/health` 25/25 × `200` during the burst.

## Monitoring

- **In-box**: Uptime Kuma 2.5.13 on `127.0.0.1:3001` (loopback only; reach it through `ssh -L 3001:127.0.0.1:3001 deploy@host`). Monitor: HTTPS, keyword `ok`, every 60 s, 2 retries, certificate-expiry notification. Alerts go to an on-call email alias over SMTP (or a chat webhook) — configured in the UI, never in the repo.
- **Off-box dead-man's switch**: `.github/workflows/uptime-watch.yml` calls `https://$DOMAIN/health` every 15 minutes from GitHub; if the whole instance is down, Uptime Kuma is down too, and this workflow fails (GitHub emails the repository owner).
- **Container healthchecks**: every service has a Docker healthcheck; `nginx` waits for `api` to be healthy (`depends_on: condition: service_healthy`); `deploy.sh` polls the `api` healthcheck before declaring a deploy good.

## CI/CD

| Stage | Trigger | What runs | Credentials |
|---|---|---|---|
| `test` | every push and PR | unit tests, compose config, `nginx -t` (dev + prod), dev stack + rate-limit test, production compose smoke test (placeholder cert), rollback drill | none |
| `build` | push to `main` | `docker buildx` → `ghcr.io/xyushman/gole-converter-api:sha-<7>` | `GITHUB_TOKEN` with `packages: write` (this job only) |
| `deploy` | push to `main`, only if `DEPLOY_ENABLED == 'true'` | ssh `deploy@host` (pinned host key) → `scripts/deploy.sh sha-<7>` → TLS smoke test; on failure `scripts/rollback.sh` on the host | `DEPLOY_SSH_KEY` (environment `production`) |
| `rollback` | manual `workflow_dispatch` with `rollback_tag` | ssh `deploy@host` → `scripts/rollback.sh <tag>` → TLS smoke test | `DEPLOY_SSH_KEY` (environment `production`) |

No AWS credentials exist in GitHub: the host pulls the image from public GHCR and needs no AWS API access. See [security.md](security.md) for the IAM design.

## What is measured and what is not

| Part | Status |
|---|---|
| Docker stack (dev + prod compose), nginx configs, TLS handshake with a self-signed placeholder, rate limit, 413 limit, healthchecks, container memory | **measured** locally on 20 Dec 2026 (Docker Desktop 29.10.1 on Windows 11, Linux containers) |
| `deploy.sh` / `rollback.sh` / auto-rollback, against a local registry | **measured** locally (rollback drill: 7 s manual, 26 s auto-rollback) |
| Unit tests of the API against real `gole-core` 1.0.0 | **measured** (11/11) |
| Let's Encrypt issuance, the GitHub Actions → EC2 SSH deploy, Uptime Kuma SMTP alerts | **scripted but not run** — no AWS account, domain or SMTP credentials were used for this study |
| Monthly cost | **calculated** from list prices fetched 20 Dec 2026 — see [cost.md](cost.md) |
