# Changelog

## 1.0.0 — 20 December 2026

First version.

- **API** (`api/`): Node 22 `node:http` stub converter on `@gole-number-system/gole-core`
  1.0.0 — `/health`, `/api/v1`, `/api/v1/to-gole`, `/api/v1/from-gole`, `POST /api/v1/convert`;
  11 tests; `Dockerfile` on `node:22.24.0-alpine`, non-root `node` user, Docker healthcheck.
- **Compose**: `docker-compose.yml` (dev: api + nginx) and `docker-compose.prod.yml`
  (api, nginx 80/443, certbot, uptime-kuma on 127.0.0.1:3001) with memory limits,
  `cap_drop`, `no-new-privileges`, log rotation.
- **nginx**: dev and prod configs — TLS 1.2/1.3, HSTS, HTTP→HTTPS 301, ACME webroot,
  `limit_req` 30 r/min burst 20 → 429, `limit_conn` 10, `client_max_body_size 8k`,
  `X-Forwarded-For` overwrite, `/health` excluded from the limit.
- **TLS**: `scripts/init-tls.sh` (placeholder certificate → Let's Encrypt HTTP-01 →
  reload); certbot container renews every 12 h; nginx reloads every 6 h.
- **Deploy and rollback**: `scripts/deploy.sh`, `scripts/rollback.sh`, `scripts/lib.sh`,
  `scripts/rollback-drill.sh` (7 s manual rollback, 26 s auto-rollback measured),
  `scripts/smoke-prod-local.sh` (production compose with placeholder cert).
- **Host setup**: `scripts/setup-ec2.sh` — Docker Engine + compose plugin, `deploy` user,
  SSH hardening (key-only, `AllowUsers deploy`, `sshd -t` guarded), ufw, fail2ban,
  unattended-upgrades, swap, repo clone.
- **IAM**: `iam/instance-trust-policy.json`, `iam/instance-role-policy.json`,
  `iam/operator-policy.json`, `iam/README.md` — no AWS credentials anywhere.
- **CI/CD**: `.github/workflows/ci-cd.yml` — test (unit tests, configs, dev stack +
  rate limit, prod smoke, rollback drill), build to GHCR on main, deploy over SSH gated
  by `DEPLOY_ENABLED`, manual `rollback_tag` job. `.github/workflows/uptime-watch.yml` —
  15-minute external health check.
- **Cost**: `scripts/fetch-prices.mjs`, `scripts/cost-model.mjs` → `docs/cost.md`,
  `results/cost.json`; ≈ ₹1,656/month incl. 18% GST (calculated, list prices 20 Dec 2026).
- **Docs**: architecture diagram (md/svg/html/png/pdf), cost, security checklist,
  rollback, uptime, evidence, sources, report, editor answer.
