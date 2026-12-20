#!/usr/bin/env node
// Prove that the per-IP rate limit works, through nginx.
//
//   node scripts/rate-limit-test.mjs [--base http://localhost:8080] [--n 40] [--json out.json]
//
// Sends N requests in a row to the API path and expects the first ones to
// pass (burst=20 + 1) and the rest to be answered 429 by nginx. Then sends
// requests to /health, which is excluded from the limit, and expects all 200.
//
// Exit code 0 = rate limit seen AND health unaffected. 1 = anything else.
// No dependencies; Node 22+ (global fetch).

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = opt("base", "http://localhost:8080").replace(/\/+$/, "");
const N = Number(opt("n", "40"));
const PATH = opt("path", "/api/v1/to-gole?value=123456");
const HEALTH_N = Number(opt("health-n", "25"));
const JSON_OUT = opt("json", "");
const GAP_MS = Number(opt("gap", "0")); // pause between requests; 0 = as fast as possible

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function hit(path) {
  const t0 = performance.now();
  try {
    const res = await fetch(BASE + path, { headers: { accept: "application/json" } });
    await res.arrayBuffer();
    return { status: res.status, ms: Math.round((performance.now() - t0) * 10) / 10, retryAfter: res.headers.get("retry-after") };
  } catch (err) {
    return { status: 0, ms: Math.round((performance.now() - t0) * 10) / 10, error: String(err?.cause?.code ?? err?.message ?? err) };
  }
}

const results = [];
for (let i = 1; i <= N; i++) {
  results.push({ n: i, ...(await hit(PATH)) });
  if (GAP_MS > 0) await sleep(GAP_MS);
}

const count = (xs, status) => xs.filter((r) => r.status === status).length;
const ok = count(results, 200);
const limited = count(results, 429);
const other = results.filter((r) => r.status !== 200 && r.status !== 429);
const first429 = results.find((r) => r.status === 429);
const lastOk = [...results].reverse().find((r) => r.status === 200);

const health = [];
for (let i = 1; i <= HEALTH_N; i++) health.push(await hit("/health"));
const healthOk = count(health, 200);

// A test paced at one request per second or slower sits below the limit
// (30/min), so the expected result there is zero 429s. Anything faster must
// hit the limit once the burst is used up.
const paced = GAP_MS >= 1000;
const passed = other.length === 0 && healthOk === HEALTH_N && (paced ? limited === 0 : limited > 0);

const report = {
  testedAt: new Date().toISOString(),
  base: BASE,
  path: PATH,
  requests: N,
  gapMs: GAP_MS,
  paced,
  statuses: { 200: ok, 429: limited, other: other.length },
  first429AtRequest: first429 ? first429.n : null,
  last200AtRequest: lastOk ? lastOk.n : null,
  sample429: first429 ?? null,
  otherStatuses: other,
  health: { requests: HEALTH_N, status200: healthOk },
  verdict: passed
    ? paced
      ? "PASS: paced at or below the limit, every API request answered 200; /health was not limited"
      : "PASS: per-IP limit answered 429 after the burst; /health was not limited"
    : "FAIL",
};

console.log(`base ${BASE}   path ${PATH}   ${N} requests, gap ${GAP_MS} ms`);
console.log(`200: ${ok}   429: ${limited}   other: ${other.length}`);
console.log(`last 200 at request ${report.last200AtRequest}, first 429 at request ${report.first429AtRequest}${first429?.retryAfter ? `, Retry-After: ${first429.retryAfter}` : ""}`);
console.log(`/health: ${healthOk}/${HEALTH_N} answered 200`);
console.log(report.verdict);
if (JSON_OUT) {
  mkdirSync(dirname(JSON_OUT), { recursive: true });
  writeFileSync(JSON_OUT, JSON.stringify(report, null, 2) + "\n");
  console.log(`wrote ${JSON_OUT}`);
}
process.exit(passed ? 0 : 1);
