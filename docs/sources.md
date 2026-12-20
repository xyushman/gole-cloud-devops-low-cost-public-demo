# Sources

Accessed 20 December 2026. Every link was checked (HTTP 200) on that date.

## Gole packages and material

| # | Source | Used for |
|---|---|---|
| S1 | npm registry — `https://registry.npmjs.org/@gole-number-system%2Fgole-core` | version 1.0.0, licence MIT, dependency `@esetu-solutions/gole-number-system-fonts ^1.0.0`, exports (`toGole`, `golePairs`, `goleCount`, `fromGole`, `toGolePUA`, `fromGolePUA`, `goleLabel`, `renderGole`, …) |
| S2 | `README.md` of `@gole-number-system/gole-core@1.0.0` (in the npm tarball) | function table and examples (`toGole(123)` → `"0123"`, `golePairs(123)` → `["01","23"]`, `goleLabel` for `aria-label`, `fromGole`); Ligature vs PUA builds — "The font ships in two builds with the same family name. Load only one."; PUA range U+E441–U+E4A4; `renderGole()` and `goleReady()` |
| S3 | npm registry — `https://registry.npmjs.org/@esetu-solutions%2Fgole-number-system-fonts` | version 1.0.2; licence field `SEE LICENSE IN LICENSE.md` |
| S4 | `https://github.com/esetu-solutions/gole-number-system-fonts` | the official font repository (font files, `LICENSE.md`, CSS) |
| S5 | Gole Number System Community Licence v1.0 — `https://www.esetu.in/gole-number-system/licence` | attribution line; fonts must stay unmodified; commercial use below ₹10 crore turnover; written licence for government use; not an open-source licence |
| S6 | `https://www.esetu.in/gole-number-system/technology-integration` | official packages list (npm and pub.dev) — background for the "no Python package yet" note |
| S7 | Local run of `@gole-number-system/gole-core@1.0.0` (see [evidence.md](evidence.md) §1 and `api/test/api.test.mjs`) | every Gole output quoted in the docs is gole-core's own output, asserted in the tests |

**Python adapter — not needed here.** The brief says: if you write Python code, mirror
gole-core's function names in a small adapter and check it against gole-core. This
project's API is Node.js, so it calls the official `@gole-number-system/gole-core`
package directly; there is no Python adapter and no second implementation of the mapping.
If a Python client is wanted later, the Node API (`/api/v1/to-gole`, `/api/v1/from-gole`,
`/api/v1/convert`) is the shared reference; the official package remains the only
conversion code in this repo.

## Docker, nginx, TLS, monitoring

| # | Source | Used for |
|---|---|---|
| S8 | Docker Hub tag metadata (`https://hub.docker.com/v2/repositories/<repo>/tags/<tag>`) | pinned tags and arm64 availability: `node:22.24.0-alpine`, `nginx:1.31.11-alpine`, `certbot/certbot:v5.12.1`, `louislam/uptime-kuma:2.5.13-slim`, `registry:2` |
| S9 | nginx docs — `https://nginx.org/en/docs/http/ngx_http_limit_req_module.html` | `limit_req_zone`, `limit_req zone=… burst=20 nodelay`, `limit_req_status 429` |
| S10 | nginx docs — `https://nginx.org/en/docs/http/ngx_http_limit_conn_module.html` | `limit_conn_zone`, `limit_conn 10` |
| S11 | nginx docs — `https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size` | `client_max_body_size 8k` → 413 |
| S12 | nginx docs — `https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header` | overwriting `X-Forwarded-For` with `$remote_addr`; `X-Forwarded-Proto $scheme` |
| S13 | nginx docs — `https://nginx.org/en/docs/http/ngx_http_ssl_module.html` | `ssl_protocols TLSv1.2 TLSv1.3`, session cache, `http2 on` |
| S14 | nginx official image — `https://github.com/nginx/docker-nginx/blob/master/README.md` | the `/etc/nginx/templates/*.template` → `envsubst` behaviour, and that the entrypoint scripts run only for an `nginx` command (why the compose file calls `20-envsubst-on-templates.sh` explicitly) |
| S15 | Certbot docs — `https://eff-certbot.readthedocs.io/en/stable/using.html` | `certonly --webroot -w /var/www/certbot`, `certbot renew`, running renew on a schedule |
| S16 | Let's Encrypt — `https://letsencrypt.org/docs/challenge-types/` and `https://letsencrypt.org/docs/faq/` | HTTP-01 challenge on port 80; free certificates, 90-day lifetime, renewal recommended every 60 days (we run `certbot renew` twice a day; certbot only renews inside 30 days) |
| S17 | Uptime Kuma — `https://github.com/louislam/uptime-kuma` | self-hosted monitoring (MIT), HTTP(s) keyword monitors, notification integrations, port 3001 |
| S18 | Docker docs — `https://docs.docker.com/compose/how-tos/startup-order/` | `depends_on: condition: service_healthy` |
| S19 | Docker docs — `https://docs.docker.com/reference/compose-file/services/#healthcheck` | healthcheck fields (`interval`, `timeout`, `start_period`, `retries`) |
| S20 | Docker docs — `https://docs.docker.com/engine/install/ubuntu/` | Docker Engine + compose plugin from Docker's apt repository (`scripts/setup-ec2.sh`) |
| S21 | Ubuntu — `https://documentation.ubuntu.com/server/how-to/software/automatic-updates/` and `https://help.ubuntu.com/community/UFW` | `unattended-upgrades`, ufw defaults and rules |

## GitHub Actions

| # | Source | Used for |
|---|---|---|
| S22 | `https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions` | `permissions:` at workflow and job level, `concurrency`, `workflow_dispatch` inputs, `vars` context |
| S23 | `https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions` | secrets in `${{ secrets.* }}`, not in the repo |
| S24 | `https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments` | the `production` environment, required reviewers |
| S25 | `https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry` | pushing to GHCR with `GITHUB_TOKEN` and `packages: write` |
| S26 | `https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions` | standard runners free for public repositories |

## AWS prices, domain, FX

| # | Source | Used for |
|---|---|---|
| S27 | AWS Price List, EC2 on-demand Linux, Asia Pacific (Mumbai) — `https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/Asia%20Pacific%20(Mumbai)/Linux/index.json` (the feed behind calculator.aws; publication 2026-12-19T00:55:51Z) | t4g.small $0.0112/h, t4g.micro $0.0056/h, t3.micro $0.0112/h, t3.small $0.0224/h; also `https://aws.amazon.com/ec2/pricing/on-demand/` and `https://calculator.aws/` |
| S28 | AWS Price List, AmazonEC2 offer, ap-south-1 — `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/20261219005551/ap-south-1/index.json` | EBS gp3 $0.0912/GB-month; EBS snapshot $0.05/GB-month; also `https://aws.amazon.com/ebs/pricing/` |
| S29 | AWS Price List, AmazonVPC offer, ap-south-1 — `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/20261214171413/ap-south-1/index.json` | public IPv4 $0.005/h in use; also `https://aws.amazon.com/vpc/pricing/` |
| S30 | AWS Price List, AWSDataTransfer offer, ap-south-1 — `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/20261216201215/ap-south-1/index.json` | first 100 GB/month out free (global tier), then $0.1093/GB up to 10 TB (ap-south-1 tier) |
| S31 | AWS — `https://aws.amazon.com/tax-help/india/` | GST applies to AWS India invoices; the 18% rate in the table is **assumed** (the page was checked for the link, the rate itself was not re-read) |
| S32 | Porkbun public TLD pricing endpoint — `https://api.porkbun.com/api/json/v3/pricing/get` (POST `{}`), page `https://porkbun.com/products/domains` | `.in` registration and renewal $7.83/year |
| S33 | Frankfurter (ECB reference rates) — `https://api.frankfurter.app/latest?from=USD&to=INR` | 1 USD = ₹92.31, rate date 2026-12-18 |

## Where AI helped

The API stub (`api/`), the compose files, nginx configs, deploy/rollback scripts,
workflow, the architecture diagram source and this documentation were drafted with an
AI coding assistant (DeepSeek V4.1 Flash via OpenCode) and then run, debugged and
verified locally by the author. Every number marked **measured** comes from the commands
in [evidence.md](evidence.md); every number marked **calculated** comes from the list
prices cited above times an **assumed** quantity in [cost.md](cost.md). The Gole
conversion logic is not AI-written: it is the official `@gole-number-system/gole-core`
package.
