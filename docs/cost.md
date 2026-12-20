# Monthly cost estimate — one EC2 instance, Asia Pacific (Mumbai)

**Estimate, not a bill.** Prices fetched 2026-12-20 from the public AWS Price List and Porkbun; converted at **1 USD = ₹92.31** (Frankfurter / ECB reference rate, 2026-12-18). No AWS account was used for this study, so every figure is **calculated** from a cited list price times an **assumed** quantity — none is measured.

| Line | Basis (what is assumed) | Label | USD / month | ₹ / month |
|---|---|---|---:|---:|
| EC2 compute — t4g.small (2 vCPU, 2 GiB), Asia Pacific (Mumbai), on-demand Linux | calculated: $0.0112/h × 730 h (hours assumed) | calculated | $8.18 | ₹755 |
| EBS storage — gp3 root volume, 20 GB | calculated: $0.0912/GB-month × 20 GB (size assumed) | calculated | $1.82 | ₹168 |
| Backups — EBS snapshot, 20 GB | calculated: $0.05/GB-month × 20 GB (one full snapshot assumed, upper bound) | calculated | $1.00 | ₹92 |
| Public IPv4 — 1 in-use address | calculated: $0.005/h × 730 h | calculated | $3.65 | ₹337 |
| Data transfer out — 20 GB/month | calculated: first 100 GB/month free (global), then $0.1093/GB; 20 GB assumed | calculated | $0.00 | ₹0 |
| Domain — .in, 1 year at Porkbun ($7.83/year) | calculated: $7.83/year ÷ 12 (one domain assumed; DNS on the registrar's free nameservers) | calculated | $0.65 | ₹60 |
| **Subtotal — list prices, before GST** | | calculated | **$15.30** | **₹1,412** |
| GST 18% on AWS lines | assumed rate on the AWS subtotal ($14.65); domain tax not included | calculated | $2.64 | ₹243 |
| **Total with GST (estimate)** | | calculated | **$17.94** | **₹1,656** |
| Cap from the brief | | — | | ₹3,000 |
| **Headroom under the cap** | | calculated | | **₹1,344 (44.8%)** |

## Instance and region choice

- **Region: Asia Pacific (Mumbai), ap-south-1.** eSetu is an Indian company and the demo is for developers trying an Indian numeral system; Mumbai keeps latency low for users in India and keeps the data in India. (Assumed audience; no latency was measured from India.)
- **Instance: t4g.small — 2 vCPU, 2 GiB, ARM64 (Graviton), $0.0112/h.** At the same list price as t3.micro (2 vCPU, 1 GiB, x86) it gives twice the memory, and it costs half of t3.small ($0.0224/h for 2 GiB). All four images publish arm64 builds (Docker Hub tag metadata: node:22.24.0-alpine, nginx:1.31.11-alpine, certbot/certbot:v5.12.1, louislam/uptime-kuma:2.5.13-slim); the stack was run locally on amd64.
- **Why 2 GiB and not 1 GiB:** measured idle memory of the four containers is ~139 MiB (results/prod-local-test.json), so t4g.micro ($0.0056/h) would fit; t4g.small leaves headroom for image pulls, nginx and certbot bursts and OS updates. Switching to t4g.micro saves $4.09/month (see sensitivities).
- **One instance, nothing else:** no NAT gateway, load balancer or managed database — the brief allows one EC2 instance, and the stack is a stateless JSON API with no database.

## Free parts (no monthly charge)

| Item | Why ₹0 | Source |
|---|---|---|
| Let's Encrypt certificate | free, automated renewal (certbot) | https://letsencrypt.org/ |
| Uptime Kuma | open-source (MIT), runs on the same instance | https://github.com/louislam/uptime-kuma |
| GitHub Actions + GHCR for a public repo | standard runners and public container storage are free | https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions |
| DNS nameservers | registrar's free DNS; no Route 53 hosted zone | https://porkbun.com/products/domains |

## Sensitivities (calculated)

- **Data transfer at 150 GB/month** (instead of the assumed 20 GB): 50 GB × $0.1093 = $5.46 → total ≈ **₹2,160** — still under the cap.
- **t4g.micro instead of t4g.small** (1 GiB instead of 2 GiB): saves $4.09/month ($4.09 × 1.18 with GST) → total ≈ **₹1,210**. Measured idle memory of the four containers is ~139 MiB (results/prod-local-test.json), so 1 GiB would fit, but 2 GiB leaves headroom for image pulls and updates.
- **Swap the .in domain for a free DDNS subdomain**: saves the domain line (₹60/month).

## Source links (fetched 2026-12-20)

- EC2 on-demand, Asia Pacific (Mumbai), Linux: https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/Asia%20Pacific%20(Mumbai)/Linux/index.json (published 2026-12-19T00:55:51Z); pricing page https://aws.amazon.com/ec2/pricing/on-demand/ ; calculator https://calculator.aws/
- EBS gp3 and snapshots: https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/20261219005551/ap-south-1/index.json; pricing page https://aws.amazon.com/ebs/pricing/
- Public IPv4: https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/20261214171413/ap-south-1/index.json; pricing page https://aws.amazon.com/vpc/pricing/
- Data transfer out: https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/20261216201215/ap-south-1/index.json; pricing page https://aws.amazon.com/ec2/pricing/on-demand/#Data_Transfer
- Domain (.in): https://api.porkbun.com/api/json/v3/pricing/get (Porkbun public pricing endpoint, POST {}); page https://porkbun.com/products/domains
- USD → INR: https://api.frankfurter.app/latest?from=USD&to=INR (Frankfurter, ECB reference rates, 2026-12-18)

Notes: AWS India bills in USD with GST added (18% assumed here); card/FX markups charged by your bank are not included. Prices change — re-run `node scripts/fetch-prices.mjs && node scripts/cost-model.mjs` for a fresh estimate.
