# Security checklist

Legend: **done + measured** — in the repo and exercised locally on 20 Dec 2026;
**done, not run** — in the repo, needs the AWS account / domain to execute;
**operator** — a console action to do once when the instance is created.

## IAM — least privilege

| # | Item | Status |
|---|---|---|
| 1 | No AWS access keys in GitHub, on the host, or in the repo | done + measured (no AWS credential anywhere; grep of repo finds none) |
| 2 | CI deploys over SSH as the OS user `deploy` — no IAM user or role for CI | done, not run (workflow + `scripts/deploy.sh`; SSH hop measured against a local registry in the rollback drill) |
| 3 | Workflow default permission `contents: read`; `packages: write` only on the `build` job | done (`.github/workflows/ci-cd.yml`) |
| 4 | EC2 instance role `gole-api-instance`: trust only `ec2.amazonaws.com`; inline policy only Session Manager messages — no S3, ECR, EC2, IAM, CloudWatch | done, not run (`iam/instance-trust-policy.json`, `iam/instance-role-policy.json`) |
| 5 | Optional human operator policy: describe instance, reboot **that one instance ARN**, SSM session on it only | done, not run (`iam/operator-policy.json`, placeholders for account and instance id) |
| 6 | Deploy key kept in GitHub environment `production` (add required reviewers); rotate if leaked | operator (GitHub settings) |

## Secrets

| # | Item | Status |
|---|---|---|
| 7 | `.env` is git-ignored; only `.env.example` is committed (placeholder values, no secrets) | done |
| 8 | No passwords, tokens or keys in the repository | done + measured (`git grep` for `ghp_`, `AKIA`, `BEGIN … PRIVATE KEY` finds nothing) |
| 9 | GitHub Secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_HOST_KEY`; Variables: `DOMAIN`, `DEPLOY_ENABLED` | done, not run (documented in `README.md`) |
| 10 | Uptime Kuma SMTP / webhook credentials live in its SQLite volume, not in the repo | done, not run |
| 11 | No secrets in logs: the API logs method, path, status, ms, IP — no query values, no headers | done + measured (`api/server.mjs` `logLine`) |

## Ports and network

| # | Item | Status |
|---|---|---|
| 12 | Security group: ingress 443 + 80 from `0.0.0.0/0`; 22 from the admin IP `/32` only; egress 80, 443, 53 only | operator (documented below) |
| 13 | Only nginx publishes ports (80, 443). `api` is on the Docker network only (`expose: 8080`, never `ports:`). Uptime Kuma binds `127.0.0.1:3001` | done + measured (`docker compose ps`: api shows `8080/tcp` unpublished; kuma `127.0.0.1:3001->3001/tcp`) |
| 14 | Host firewall (ufw): deny incoming except 22/80/443; deny outgoing except 53/80/443; fail2ban on sshd | done, not run (`scripts/setup-ec2.sh`) |
| 15 | `X-Forwarded-For` overwritten with `$remote_addr` — a spoofed header cannot reset the rate limit; `X-Forwarded-Proto` set from `$scheme` | done + measured (request with `X-Forwarded-For: 203.0.113.9` never appears in the API log) |
| 16 | `server_tokens off`; responses carry no `X-Powered-By` / framework banner | done + measured (`Server: nginx` only) |
| 17 | Request limits: `client_max_body_size 8k`, `client_body_timeout 10s`, API body cap 8 KB, value ≤ 64 chars / 40 integer digits / 20 fraction digits, `proxy_connect_timeout 3s`, `proxy_read_timeout 10s` | done + measured (9 KB body → 413; oversized value → 400 `value_too_long`) |
| 18 | Rate limit per IP: 30 req/min, burst 20, `nodelay` → 429; 10 concurrent connections per IP → 429 | done + measured (40 burst → 21 × 200, 19 × 429; 1/s paced → 20 × 200; `/health` 25/25 × 200) |
| 19 | Container hardening: `api` runs as `USER node`; `cap_drop: [ALL]` on the API; `no-new-privileges:true` on all four services; memory limits on all four | done + measured (`docker compose config`, prod smoke test) |

## SSH hardening

| # | Item | Status |
|---|---|---|
| 20 | Key-only: `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `PermitRootLogin no`, `AllowUsers deploy`, `MaxAuthTries 3` — drop-in tested with `sshd -t` before reload, removed if the test fails | done, not run (`scripts/setup-ec2.sh` §5) |
| 21 | Hardening is applied only once `deploy` has an SSH key, so the script cannot lock you out | done, not run (`scripts/setup-ec2.sh`) |
| 22 | CI pins the host key (`DEPLOY_HOST_KEY`, `StrictHostKeyChecking=yes`) | done, not run (workflow) |

## TLS

| # | Item | Status |
|---|---|---|
| 23 | Let's Encrypt certificate via ACME HTTP-01 webroot; placeholder self-signed certificate only until the first real one is issued | done, not run (`scripts/init-tls.sh`; the placeholder + TLS handshake were measured locally with `localhost`) |
| 24 | Automatic renewal: certbot container runs `certbot renew` every 12 h; nginx reloads every 6 h | done, not run (compose files) |
| 25 | TLS 1.2 + 1.3 only; HSTS `max-age=31536000; includeSubDomains`; HTTP → HTTPS 301 | done + measured (301 to `https://…`; HSTS header present; TLS handshake with placeholder cert) |
| 26 | Security headers on every HTTPS response: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` | done + measured |
| 27 | Certificate expiry alert in Uptime Kuma (30 days before) | done, not run |

## Updates and recovery

| # | Item | Status |
|---|---|---|
| 28 | Unattended security upgrades on the host | done, not run (`scripts/setup-ec2.sh`) |
| 29 | Base images pinned by tag (`node:22.24.0-alpine`, `nginx:1.31.11-alpine`, `certbot/certbot:v5.12.1`, `louislam/uptime-kuma:2.5.13-slim`), rebuilt monthly or when a CVE drops | operator (calendar reminder) |
| 30 | `npm ci --omit=dev --ignore-scripts` in the image build; `.npmrc` has `ignore-scripts=true`, `save-exact=true`; `npm audit` clean (3 packages) | done + measured |
| 31 | Container logs capped: json-file, 10 MB × 3 per service (compose + `/etc/docker/daemon.json`) | done + measured (`docker compose config`) |
| 32 | Backup: 20 GB EBS snapshot in the cost table; database-free stack, so recovery = new instance + `setup-ec2.sh` + `init-tls.sh` + deploy | done, not run (scripted; snapshot not created) |
| 33 | Rollback to the previous image tag in under 5 minutes | done + measured (rollback drill: 7 s manual, 26 s auto-rollback — see [rollback.md](rollback.md)) |

## Security group — create it like this (operator)

```sh
# replace VPC_ID and ADMIN_IP/32
SG_ID=$(aws ec2 create-security-group --group-name gole-api --vpc-id VPC_ID \
  --description "Gole converter API: 443/80 public, 22 admin only" --query GroupId --output text)

aws ec2 authorize-security-group-ingress --group-id $SG_ID --ip-permissions \
  'IpProtocol=tcp,FromPort=443,ToPort=443,IpRanges=[{CidrIp=0.0.0.0/0,Description="HTTPS public API"}]' \
  'IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges=[{CidrIp=0.0.0.0/0,Description="HTTP: ACME challenge and redirect"}]' \
  'IpProtocol=tcp,FromPort=22,ToPort=22,IpRanges=[{CidrIp=ADMIN_IP/32,Description="SSH admin only"}]'

aws ec2 revoke-security-group-egress --group-id $SG_ID --ip-permissions \
  'IpProtocol=-1,IpRanges=[{CidrIp=0.0.0.0/0}]'
aws ec2 authorize-security-group-egress --group-id $SG_ID --ip-permissions \
  'IpProtocol=tcp,FromPort=443,ToPort=443,IpRanges=[{CidrIp=0.0.0.0/0,Description="GHCR, Docker Hub, apt, ACME"}]' \
  'IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges=[{CidrIp=0.0.0.0/0,Description="apt, Docker Hub, ACME"}]' \
  'IpProtocol=udp,FromPort=53,ToPort=53,IpRanges=[{CidrIp=0.0.0.0/0,Description="DNS"}]'
```

The default security group allows all outbound; this one allows only 80, 443, 53 out.
(Docker's own iptables rules handle container egress separately from ufw, which is why the
security group is the real egress control.)

## What is not done (stated plainly)

- No WAF, no CDN, no DDoS service — a public unauthenticated API on one small instance
  can still be saturated by a distributed client; the rate limit is per IP, and the
  recovery plan is "stop the container / tighten the limit", not "absorb the attack".
- The `deploy` user is in the `docker` group, which is root-equivalent on the host. That
  is the normal price of `docker compose` deploys; the key is protected by the GitHub
  environment, and the host holds no AWS credentials.
- No secret manager: the only host secret is `.env` (no secrets in it — just the domain
  name, an email and an image tag). TLS keys are in the `letsencrypt` volume.
- Uptime Kuma's own admin password and SMTP credentials are created in its UI; they are
  not in this repository.
