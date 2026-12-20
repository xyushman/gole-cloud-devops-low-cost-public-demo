// Fetch the list prices the cost table cites and save a trimmed extract to
// docs/data/. Run: node scripts/fetch-prices.mjs
//
// Sources (all public, no account, no API key):
//   - AWS Price List bulk JSON (the data behind calculator.aws and the pricing
//     pages): https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/...
//     and the EC2 on-demand feed used by calculator.aws (b0.p.awsstatic.com).
//   - Porkbun public TLD pricing endpoint for a .in domain.
//   - Frankfurter (ECB reference rates) for USD -> INR.
//
// These are list prices on the day of the fetch; the extract keeps the source
// URL, the fetch time and the AWS publication timestamp for each file.

import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "docs/data/prices-2026-12-20.json";
const AWS = "https://pricing.us-east-1.amazonaws.com";
const now = new Date().toISOString();
const out = { fetchedAt: now, sources: {}, prices: {} };

async function getJson(url, init = {}, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { "user-agent": "gole-api-cost-estimate/1.0 (+https://github.com/xyushman)", accept: "application/json" },
        ...init,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.json();
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
  throw last;
}

// ---- 1. EC2 on-demand Linux, Asia Pacific (Mumbai), from calculator.aws feed
{
  const url =
    "https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/Asia%20Pacific%20(Mumbai)/Linux/index.json";
  const j = await getJson(url);
  const region = j.regions["Asia Pacific (Mumbai)"] ?? {};
  const want = ["t4g.small", "t4g.micro", "t3.micro", "t3.small", "t4g.medium"];
  const instances = {};
  for (const v of Object.values(region)) {
    if (want.includes(v["Instance Type"])) {
      instances[v["Instance Type"]] = {
        pricePerHourUsd: Number(v.price),
        vcpu: Number(v.vCPU),
        memoryGiB: Number(String(v.Memory).replace(/[^\d.]/g, "")),
        location: v.Location,
        unit: v.Unit ?? "Hrs",
      };
    }
  }
  out.sources.ec2 = { url, publication: j.manifest?.hawkFilePublicationDate ?? null };
  out.prices.ec2OnDemandLinuxMumbai = instances;
  console.log("EC2:", Object.entries(instances).map(([k, v]) => `${k} $${v.pricePerHourUsd}/h`).join(", "));
}

// ---- 2. AWS Price List offers for ap-south-1 (EBS, public IPv4, data transfer)
async function offer(offerCode) {
  const idx = await getJson(`${AWS}/offers/v1.0/aws/index.json`);
  const ri = await getJson(AWS + idx.offers[offerCode].currentRegionIndexUrl);
  const reg = ri.regions["ap-south-1"];
  if (!reg) throw new Error(`${offerCode}: no ap-south-1`);
  const j = await getJson(AWS + reg.currentVersionUrl);
  return { url: AWS + reg.currentVersionUrl, publication: reg.version ?? null, j };
}
const dims = (j, sku) => {
  const res = [];
  for (const term of Object.values(j.terms.OnDemand[sku] ?? {})) {
    for (const d of Object.values(term.priceDimensions)) res.push(d);
  }
  return res;
};

{
  const { url, j } = await offer("AmazonEC2");
  const found = {};
  for (const [sku, p] of Object.entries(j.products)) {
    const ut = p.attributes?.usagetype ?? "";
    if (ut === "APS3-EBS:VolumeUsage.gp3" || ut === "APS3-EBS:SnapshotUsage") {
      const d = dims(j, sku)[0];
      found[ut] = { priceUsd: Number(d.pricePerUnit.USD), unit: d.unit, description: d.description };
    }
  }
  out.sources.ebs = { url, publication: j.publicationDate ?? null };
  out.prices.ebs = {
    gp3UsdPerGbMonth: found["APS3-EBS:VolumeUsage.gp3"]?.priceUsd ?? null,
    snapshotUsdPerGbMonth: found["APS3-EBS:SnapshotUsage"]?.priceUsd ?? null,
    descriptions: {
      gp3: found["APS3-EBS:VolumeUsage.gp3"]?.description ?? null,
      snapshot: found["APS3-EBS:SnapshotUsage"]?.description ?? null,
    },
  };
  console.log("EBS:", JSON.stringify(out.prices.ebs));
}

{
  const { url, j } = await offer("AmazonVPC");
  let ipv4 = null;
  for (const [sku, p] of Object.entries(j.products)) {
    const ut = p.attributes?.usagetype ?? "";
    if (ut === "APS3-PublicIPv4:InUseAddress") {
      const d = dims(j, sku)[0];
      ipv4 = { pricePerHourUsd: Number(d.pricePerUnit.USD), unit: d.unit, description: d.description };
    }
  }
  out.sources.vpc = { url, publication: j.publicationDate ?? null };
  out.prices.publicIpv4 = ipv4;
  console.log("IPv4:", JSON.stringify(ipv4));
}

{
  const { url, j } = await offer("AWSDataTransfer");
  const tiers = [];
  for (const [sku, p] of Object.entries(j.products)) {
    const ut = p.attributes?.usagetype ?? "";
    if (ut === "APS3-DataTransfer-Out-Bytes" || ut === "Global-DataTransfer-Out-Bytes") {
      for (const d of dims(j, sku)) {
        tiers.push({
          usagetype: ut,
          fromGb: Number(d.beginRange),
          toGb: d.endRange === "Inf" ? null : Number(d.endRange),
          pricePerGbUsd: Number(d.pricePerUnit.USD),
          description: d.description,
        });
      }
    }
  }
  tiers.sort((a, b) => (a.usagetype === b.usagetype ? a.fromGb - b.fromGb : a.usagetype.localeCompare(b.usagetype)));
  out.sources.dataTransfer = { url, publication: j.publicationDate ?? null };
  out.prices.dataTransferOut = tiers;
  console.log("Data transfer tiers:", tiers.map((t) => `${t.usagetype} ${t.fromGb}-${t.toGb}GB $${t.pricePerGbUsd}`).join(" | "));
}

// ---- 3. Domain: Porkbun public pricing (POST, no key)
{
  const url = "https://api.porkbun.com/api/json/v3/pricing/get";
  const j = await getJson(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: "{}" });
  const inTld = j.pricing?.in;
  out.sources.domain = { url, note: "public pricing endpoint, POST {}" };
  out.prices.domain = {
    tld: ".in",
    registrar: "Porkbun",
    registrationUsdPerYear: Number(inTld?.registration ?? null),
    renewalUsdPerYear: Number(inTld?.renewal ?? null),
  };
  console.log("Domain .in:", JSON.stringify(out.prices.domain));
}

// ---- 4. USD -> INR: Frankfurter (ECB reference rates)
{
  const url = "https://api.frankfurter.app/latest?from=USD&to=INR";
  const j = await getJson(url);
  out.sources.fx = { url, provider: "Frankfurter (ECB reference rates)", date: j.date };
  out.prices.usdToInr = j.rates?.INR ?? null;
  console.log(`FX: 1 USD = ${j.rates?.INR} INR (ECB reference, ${j.date})`);
}

mkdirSync("docs/data", { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log(`wrote ${OUT}`);
