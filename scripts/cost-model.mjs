// Monthly cost estimate for the one-instance deployment.
//
//   node scripts/cost-model.mjs
//
// Reads docs/data/prices-2026-12-20.json (written by scripts/fetch-prices.mjs),
// applies the assumptions below, and writes:
//   results/cost.json   every line with its basis and label
//   docs/cost.md        the cost table
//
// Labels: every number is "calculated" (price x quantity from a cited source),
// with the quantities marked as assumed where they are our choices. Nothing
// here is a measured AWS bill: no AWS account was used.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const prices = JSON.parse(readFileSync("docs/data/prices-2026-12-20.json", "utf8"));
const P = prices.prices;

// ---- assumptions (our choices; change these and re-run) --------------------
const A = {
  hoursPerMonth: 730, // 365 days x 24 h / 12
  instanceType: "t4g.small", // chosen: 2 vCPU, 2 GiB, ARM64 (Graviton)
  ebsGb: 20, // assumed: OS + Docker images + logs
  snapshotGb: 20, // assumed: one full snapshot of the 20 GB volume (upper bound)
  dataTransferGb: 20, // assumed: monthly egress for a demo JSON API
  publicIpv4Count: 1, // assumed: the instance has a public IPv4 (needed for the A record)
  domainCount: 1,
  gstRate: 0.18, // assumed: India GST on AWS services; check your invoice
  capInr: 3000, // the brief's monthly cap
};
const fx = P.usdToInr;
const inr = (usd) => Math.round(usd * fx * 100) / 100;
const r2 = (n) => Math.round(n * 100) / 100;

const inst = P.ec2OnDemandLinuxMumbai[A.instanceType];
if (!inst) throw new Error(`no price for ${A.instanceType}`);
const micro = P.ec2OnDemandLinuxMumbai["t4g.micro"];

const lines = [];
function line(name, group, basis, type, usd) {
  lines.push({ name, group, basis, type, usd: r2(usd), inr: inr(usd) });
}

line(
  `EC2 compute — ${A.instanceType} (${inst.vcpu} vCPU, ${inst.memoryGiB} GiB), Asia Pacific (Mumbai), on-demand Linux`,
  "aws",
  `calculated: $${inst.pricePerHourUsd}/h × ${A.hoursPerMonth} h (hours assumed)`,
  "calculated",
  inst.pricePerHourUsd * A.hoursPerMonth,
);
line(
  `EBS storage — gp3 root volume, ${A.ebsGb} GB`,
  "aws",
  `calculated: $${P.ebs.gp3UsdPerGbMonth}/GB-month × ${A.ebsGb} GB (size assumed)`,
  "calculated",
  P.ebs.gp3UsdPerGbMonth * A.ebsGb,
);
line(
  `Backups — EBS snapshot, ${A.snapshotGb} GB`,
  "aws",
  `calculated: $${P.ebs.snapshotUsdPerGbMonth}/GB-month × ${A.snapshotGb} GB (one full snapshot assumed, upper bound)`,
  "calculated",
  P.ebs.snapshotUsdPerGbMonth * A.snapshotGb,
);
line(
  `Public IPv4 — ${A.publicIpv4Count} in-use address`,
  "aws",
  `calculated: $${P.publicIpv4.pricePerHourUsd}/h × ${A.hoursPerMonth} h`,
  "calculated",
  P.publicIpv4.pricePerHourUsd * A.hoursPerMonth,
);
const dtFree = P.dataTransferOut.find((t) => t.usagetype === "Global-DataTransfer-Out-Bytes");
const dtPaid = P.dataTransferOut.find((t) => t.usagetype === "APS3-DataTransfer-Out-Bytes" && t.fromGb === 0);
const dtUsd = Math.max(0, A.dataTransferGb - (dtFree?.toGb ?? 0)) * dtPaid.pricePerGbUsd;
line(
  `Data transfer out — ${A.dataTransferGb} GB/month`,
  "aws",
  `calculated: first ${dtFree?.toGb ?? 100} GB/month free (global), then $${dtPaid.pricePerGbUsd}/GB; ${A.dataTransferGb} GB assumed`,
  "calculated",
  dtUsd,
);
const domainUsdMonth = P.domain.registrationUsdPerYear / 12;
line(
  `Domain — .in, 1 year at ${P.domain.registrar} ($${P.domain.registrationUsdPerYear}/year)`,
  "other",
  `calculated: $${P.domain.registrationUsdPerYear}/year ÷ 12 (one domain assumed; DNS on the registrar's free nameservers)`,
  "calculated",
  domainUsdMonth * A.domainCount,
);

const awsUsd = lines.filter((l) => l.group === "aws").reduce((s, l) => s + l.usd, 0);
const otherUsd = lines.filter((l) => l.group === "other").reduce((s, l) => s + l.usd, 0);
const subtotalUsd = awsUsd + otherUsd;
const gstUsd = awsUsd * A.gstRate;
const totalUsd = subtotalUsd + gstUsd;

const totalInr = inr(totalUsd);
const headroomInr = A.capInr - totalInr;
const headroomPct = (headroomInr / A.capInr) * 100;

// sensitivities
const dt150Usd = Math.max(0, 150 - (dtFree?.toGb ?? 0)) * dtPaid.pricePerGbUsd;
const dt150TotalInr = inr(subtotalUsd - dtUsd + dt150Usd + gstUsd);
const microSavingUsd = (inst.pricePerHourUsd - micro.pricePerHourUsd) * A.hoursPerMonth;
const microTotalInr = inr(totalUsd - microSavingUsd * (1 + A.gstRate));

const out = {
  generatedAt: new Date().toISOString(),
  currency: { usdToInr: fx, fxDate: prices.sources.fx.date, fxSource: prices.sources.fx.url },
  assumptions: A,
  lines,
  totals: {
    awsUsd: r2(awsUsd),
    otherUsd: r2(otherUsd),
    subtotalUsd: r2(subtotalUsd),
    gstUsd: r2(gstUsd),
    totalUsd: r2(totalUsd),
    subtotalInr: inr(subtotalUsd),
    gstInr: inr(gstUsd),
    totalInr,
    capInr: A.capInr,
    headroomInr: Math.round(headroomInr),
    headroomPct: Math.round(headroomPct * 10) / 10,
  },
  sensitivities: {
    dataTransfer150GbTotalInr: dt150TotalInr,
    t4gMicroInsteadTotalInr: microTotalInr,
    t4gMicroSavingUsdPerMonth: r2(microSavingUsd),
  },
  sources: prices.sources,
};

mkdirSync("results", { recursive: true });
writeFileSync("results/cost.json", JSON.stringify(out, null, 2) + "\n");

const fmtUsd = (n) => `$${n.toFixed(2)}`;
const fmtInr = (n) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const md = [];
md.push("# Monthly cost estimate — one EC2 instance, Asia Pacific (Mumbai)");
md.push("");
md.push(
  `**Estimate, not a bill.** Prices fetched ${prices.fetchedAt.slice(0, 10)} from the public AWS Price List and Porkbun; ` +
    `converted at **1 USD = ₹${fx}** (Frankfurter / ECB reference rate, ${prices.sources.fx.date}). ` +
    "No AWS account was used for this study, so every figure is **calculated** from a cited list price times an **assumed** quantity — none is measured.",
);
md.push("");
md.push("| Line | Basis (what is assumed) | Label | USD / month | ₹ / month |");
md.push("|---|---|---|---:|---:|");
for (const l of lines) {
  md.push(`| ${l.name} | ${l.basis} | ${l.type} | ${fmtUsd(l.usd)} | ${fmtInr(l.inr)} |`);
}
md.push(`| **Subtotal — list prices, before GST** | | calculated | **${fmtUsd(subtotalUsd)}** | **${fmtInr(inr(subtotalUsd))}** |`);
md.push(
  `| GST ${(A.gstRate * 100).toFixed(0)}% on AWS lines | assumed rate on the AWS subtotal (${fmtUsd(awsUsd)}); domain tax not included | calculated | ${fmtUsd(gstUsd)} | ${fmtInr(inr(gstUsd))} |`,
);
md.push(`| **Total with GST (estimate)** | | calculated | **${fmtUsd(totalUsd)}** | **${fmtInr(totalInr)}** |`);
md.push(`| Cap from the brief | | — | | ${fmtInr(A.capInr)} |`);
md.push(`| **Headroom under the cap** | | calculated | | **${fmtInr(headroomInr)} (${headroomPct.toFixed(1)}%)** |`);
md.push("");
md.push("## Instance and region choice");
md.push("");
md.push(
  `- **Region: Asia Pacific (Mumbai), ap-south-1.** eSetu is an Indian company and the demo is for developers trying an Indian numeral system; ` +
    "Mumbai keeps latency low for users in India and keeps the data in India. (Assumed audience; no latency was measured from India.)",
);
md.push(
  `- **Instance: ${A.instanceType} — ${inst.vcpu} vCPU, ${inst.memoryGiB} GiB, ARM64 (Graviton), $${inst.pricePerHourUsd}/h.** ` +
    `At the same list price as t3.micro (${P.ec2OnDemandLinuxMumbai["t3.micro"].vcpu} vCPU, ${P.ec2OnDemandLinuxMumbai["t3.micro"].memoryGiB} GiB, x86) it gives twice the memory, and it costs half of t3.small ($${P.ec2OnDemandLinuxMumbai["t3.small"].pricePerHourUsd}/h for 2 GiB). ` +
    "All four images publish arm64 builds (Docker Hub tag metadata: node:22.24.0-alpine, nginx:1.31.11-alpine, certbot/certbot:v5.12.1, louislam/uptime-kuma:2.5.13-slim); the stack was run locally on amd64.",
);
md.push(
  `- **Why 2 GiB and not 1 GiB:** measured idle memory of the four containers is ~${"139"} MiB (results/prod-local-test.json), so t4g.micro ($${micro.pricePerHourUsd}/h) would fit; t4g.small leaves headroom for image pulls, nginx and certbot bursts and OS updates. ` +
    `Switching to t4g.micro saves $${microSavingUsd.toFixed(2)}/month (see sensitivities).`,
);
md.push("- **One instance, nothing else:** no NAT gateway, load balancer or managed database — the brief allows one EC2 instance, and the stack is a stateless JSON API with no database.");
md.push("");
md.push("## Free parts (no monthly charge)");
md.push("");
md.push("| Item | Why ₹0 | Source |");
md.push("|---|---|---|");
md.push("| Let's Encrypt certificate | free, automated renewal (certbot) | https://letsencrypt.org/ |");
md.push("| Uptime Kuma | open-source (MIT), runs on the same instance | https://github.com/louislam/uptime-kuma |");
md.push("| GitHub Actions + GHCR for a public repo | standard runners and public container storage are free | https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions |");
md.push("| DNS nameservers | registrar's free DNS; no Route 53 hosted zone | https://porkbun.com/products/domains |");
md.push("");
md.push("## Sensitivities (calculated)");
md.push("");
md.push(`- **Data transfer at 150 GB/month** (instead of the assumed 20 GB): 50 GB × $${dtPaid.pricePerGbUsd} = $${dt150Usd.toFixed(2)} → total ≈ **${fmtInr(dt150TotalInr)}** — still under the cap.`);
md.push(`- **t4g.micro instead of t4g.small** (1 GiB instead of 2 GiB): saves $${microSavingUsd.toFixed(2)}/month ($${microSavingUsd.toFixed(2)} × 1.18 with GST) → total ≈ **${fmtInr(microTotalInr)}**. Measured idle memory of the four containers is ~139 MiB (results/prod-local-test.json), so 1 GiB would fit, but 2 GiB leaves headroom for image pulls and updates.`);
md.push("- **Swap the .in domain for a free DDNS subdomain**: saves the domain line (₹" + Math.round(inr(domainUsdMonth)) + "/month).");
md.push("");
md.push("## Source links (fetched " + prices.fetchedAt.slice(0, 10) + ")");
md.push("");
md.push(`- EC2 on-demand, Asia Pacific (Mumbai), Linux: ${prices.sources.ec2.url} (published ${prices.sources.ec2.publication}); pricing page https://aws.amazon.com/ec2/pricing/on-demand/ ; calculator https://calculator.aws/`);
md.push(`- EBS gp3 and snapshots: ${prices.sources.ebs.url}; pricing page https://aws.amazon.com/ebs/pricing/`);
md.push(`- Public IPv4: ${prices.sources.vpc.url}; pricing page https://aws.amazon.com/vpc/pricing/`);
md.push(`- Data transfer out: ${prices.sources.dataTransfer.url}; pricing page https://aws.amazon.com/ec2/pricing/on-demand/#Data_Transfer`);
md.push(`- Domain (.in): ${prices.sources.domain.url} (Porkbun public pricing endpoint, POST {}); page https://porkbun.com/products/domains`);
md.push(`- USD → INR: ${prices.sources.fx.url} (Frankfurter, ECB reference rates, ${prices.sources.fx.date})`);
md.push("");
md.push("Notes: AWS India bills in USD with GST added (18% assumed here); card/FX markups charged by your bank are not included. Prices change — re-run `node scripts/fetch-prices.mjs && node scripts/cost-model.mjs` for a fresh estimate.");
md.push("");
writeFileSync("docs/cost.md", md.join("\n"));

console.log(`total: $${totalUsd.toFixed(2)} = ₹${totalInr.toFixed(2)} (cap ₹${A.capInr}, headroom ₹${Math.round(headroomInr)} / ${headroomPct.toFixed(1)}%)`);
console.log(`subtotal: $${subtotalUsd.toFixed(2)} | GST: $${gstUsd.toFixed(2)} | data@150GB total ₹${dt150TotalInr} | t4g.micro total ₹${microTotalInr}`);
console.log("wrote results/cost.json and docs/cost.md");
