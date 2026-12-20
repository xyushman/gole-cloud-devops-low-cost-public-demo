#!/usr/bin/env node
// Wait until an HTTP endpoint answers 200 with a JSON body that has status:"ok".
// Used by CI after `docker compose up` and by the smoke test.
//
//   node scripts/wait-for.mjs http://localhost:8080/health [timeoutSeconds]

const url = process.argv[2] ?? "http://localhost:8080/health";
const timeout = Number(process.argv[3] ?? "60");
const started = Date.now();

while (Date.now() - started < timeout * 1000) {
  try {
    const res = await fetch(url);
    if (res.ok) {
      const body = await res.json().catch(() => null);
      if (body && body.status === "ok") {
        console.log(`${url} is up after ${((Date.now() - started) / 1000).toFixed(1)}s: ${JSON.stringify(body)}`);
        process.exit(0);
      }
    }
  } catch {
    // not up yet
  }
  await new Promise((r) => setTimeout(r, 1000));
}
console.error(`${url} did not answer 200 {status:"ok"} within ${timeout}s`);
process.exit(1);
