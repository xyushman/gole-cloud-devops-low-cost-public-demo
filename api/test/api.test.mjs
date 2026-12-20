import test from "node:test";
import assert from "node:assert/strict";
import {
  toGole,
  golePairs,
  goleCount,
  fromGole,
  toGolePUA,
  fromGolePUA,
  goleLabel,
} from "@gole-number-system/gole-core";
import { createApp } from "../server.mjs";
import { InputError, LIMITS, normaliseDecimal, toGoleResult, fromGoleResult } from "../gole.mjs";

// ---- helpers ---------------------------------------------------------------

async function withServer(fn) {
  const server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const get = (base, path) => fetch(base + path);
const postJson = (base, path, body, headers = { "content-type": "application/json" }) =>
  fetch(base + path, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

// ---- wrapper: everything comes from gole-core ------------------------------

test("to-gole: response fields equal gole-core's own outputs", () => {
  for (const input of ["123456", "12345", "1234.5", "0", "-42", "0.42", "1863486135148634156"]) {
    const r = toGoleResult(input);
    assert.equal(r.gole, toGole(input), `gole ${input}`);
    assert.deepEqual(r.pairs, golePairs(input), `pairs ${input}`);
    assert.equal(r.count, goleCount(input), `count ${input}`);
    assert.equal(r.label, goleLabel(input), `label ${input}`);
    assert.equal(r.pua, toGolePUA(input), `pua ${input}`);
    assert.equal(fromGolePUA(r.pua), r.gole, `fromGolePUA(${input})`);
  }
});

test("to-gole: the brief's example 123456 -> 12|34|56 -> 3 Gole digits", () => {
  const r = toGoleResult(123456);
  assert.equal(r.gole, "123456");
  assert.deepEqual(r.pairs, ["12", "34", "56"]);
  assert.equal(r.count, 3);
  assert.equal(r.label, "123456");
  assert.deepEqual(r.puaCodepoints, ["U+E44D", "U+E463", "U+E479"]);
});

test("to-gole: odd digit counts are padded by gole-core", () => {
  assert.equal(toGoleResult("12345").gole, "012345");
  assert.deepEqual(toGoleResult("12345").pairs, ["01", "23", "45"]);
  assert.equal(toGoleResult("1234.5").gole, "1234.50");
  assert.equal(toGoleResult("0").gole, "00");
  assert.equal(toGoleResult("-42").gole, "-42");
  assert.equal(toGoleResult("-42").negative, true);
});

test("to-gole: PUA codepoints stay inside the official range U+E441..U+E4A4", () => {
  const r = toGoleResult("482139470213");
  assert.equal(r.puaCodepoints.length, 6);
  for (const cp of r.puaCodepoints) {
    const n = parseInt(cp.slice(2), 16);
    assert.ok(n >= 0xe441 && n <= 0xe4a4, cp);
  }
});

test("to-gole: a JSON number is accepted and expanded without exponent notation", () => {
  assert.equal(toGoleResult(123456).input, "123456");
  assert.equal(toGoleResult(1e21).input, "1000000000000000000000");
  assert.equal(toGoleResult(1.5e-7).input, "0.00000015");
  assert.equal(toGoleResult(-0.5).input, "-0.5");
});

test("from-gole: unpads and converts back with gole-core", () => {
  const a = fromGoleResult("000042");
  assert.equal(a.decimal, "42");
  assert.equal(a.value, 42);
  assert.equal(a.exact, true);
  assert.equal(a.canonicalGole, "42");

  const b = fromGoleResult("1248.60");
  assert.equal(b.decimal, "1248.6");
  assert.equal(b.value, 1248.6);
  assert.equal(b.canonicalGole, "1248.60");

  const c = fromGoleResult("12.50");
  assert.equal(c.decimal, "12.5");
  assert.equal(c.value, fromGole("12.50"));

  const d = fromGoleResult("-42");
  assert.equal(d.decimal, "-42");
  assert.equal(d.value, -42);

  const e = fromGoleResult("00.42");
  assert.equal(e.decimal, "0.42");
  assert.equal(e.value, 0.42);
});

test("from-gole: a 19-digit identifier survives as text; the number is marked inexact", () => {
  const r = fromGoleResult("01863486135148634156");
  assert.equal(r.decimal, "1863486135148634156");
  assert.equal(r.value, 1863486135148634156);
  assert.equal(r.exact, false);
  assert.equal(r.canonicalGole, "01863486135148634156");
});

// ---- validation ------------------------------------------------------------

test("validation: plain decimals only", () => {
  for (const bad of ["1e5", "12,345", "12 345", "1.2.3", "abc", "0x10", "+42", "--4", ".5", "5."]) {
    assert.throws(() => normaliseDecimal(bad), InputError, `should reject ${JSON.stringify(bad)}`);
  }
  for (const bad of [NaN, Infinity, -Infinity, null, undefined, {}, [], true]) {
    assert.throws(() => normaliseDecimal(bad), InputError, `should reject ${String(bad)}`);
  }
  assert.throws(() => normaliseDecimal(""), (e) => e.code === "missing_value");
  assert.throws(() => normaliseDecimal("1".repeat(LIMITS.maxIntegerDigits + 1)), (e) => e.code === "invalid_value");
  assert.throws(() => normaliseDecimal("1." + "1".repeat(LIMITS.maxFractionDigits + 1)), (e) => e.code === "invalid_value");
  assert.throws(() => normaliseDecimal("1".repeat(LIMITS.maxLength + 1)), (e) => e.code === "value_too_long");
  assert.equal(normaliseDecimal(" 123456 "), "123456");
  assert.equal(normaliseDecimal("1".repeat(LIMITS.maxIntegerDigits)).length, 40);
});

// ---- HTTP ------------------------------------------------------------------

test("http: /health, endpoints, happy paths", async () => {
  await withServer(async (base) => {
    const health = await get(base, "/health");
    assert.equal(health.status, 200);
    const h = await health.json();
    assert.equal(h.status, "ok");
    assert.equal(h.service, "gole-converter-api");
    assert.equal(h.core, "1.0.0");
    assert.match(health.headers.get("content-type"), /application\/json/);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");

    const index = await (await get(base, "/api/v1")).json();
    assert.ok(index.endpoints.toGole.includes("/api/v1/to-gole"));

    const tg = await get(base, "/api/v1/to-gole?value=123456");
    assert.equal(tg.status, 200);
    assert.equal((await tg.json()).gole, "123456");

    const fg = await get(base, "/api/v1/from-gole?gole=000042");
    assert.equal(fg.status, 200);
    assert.equal((await fg.json()).value, 42);

    const cv = await postJson(base, "/api/v1/convert", { value: 1234.5 });
    assert.equal(cv.status, 200);
    assert.equal((await cv.json()).gole, "1234.50");

    const cvStr = await postJson(base, "/api/v1/convert", { value: "123456789012345678901234567890" });
    assert.equal(cvStr.status, 200);
    assert.equal((await cvStr.json()).count, 15);
  });
});

test("http: errors have a code and a status that means something", async () => {
  await withServer(async (base) => {
    const cases = [
      [await get(base, "/api/v1/to-gole"), 400, "missing_value"],
      [await get(base, "/api/v1/to-gole?value=1e5"), 400, "invalid_value"],
      [await get(base, "/api/v1/to-gole?value=abc"), 400, "invalid_value"],
      [await get(base, `/api/v1/to-gole?value=${"9".repeat(65)}`), 400, "value_too_long"],
      [await get(base, "/api/v1/from-gole"), 400, "missing_gole"],
      [await get(base, "/api/v1/from-gole?gole=12%2C34"), 400, "invalid_value"],
      [await postJson(base, "/api/v1/convert", "{not json"), 400, "invalid_json"],
      [await postJson(base, "/api/v1/convert", { nope: 1 }), 400, "missing_value"],
      [await postJson(base, "/api/v1/convert", "value=1", { "content-type": "application/x-www-form-urlencoded" }), 415, "unsupported_media_type"],
      [await get(base, "/api/v1/convert"), 405, "method_not_allowed"],
      [await get(base, "/nope"), 404, "not_found"],
    ];
    for (const [res, status, code] of cases) {
      assert.equal(res.status, status, `${res.url} -> ${status}`);
      assert.equal((await res.json()).error.code, code, res.url);
    }

    // body larger than 8 KB -> 413 (or the connection is cut before a response)
    const big = await postJson(base, "/api/v1/convert", { value: 1, pad: "x".repeat(9000) }).catch(() => null);
    if (big) {
      assert.equal(big.status, 413);
      assert.equal((await big.json()).error.code, "payload_too_large");
    }
  });
});

test("http: responses are never cached and carry no server banner", async () => {
  await withServer(async (base) => {
    const res = await get(base, "/health");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("server"), null);
    assert.equal(res.headers.get("x-powered-by"), null);
  });
});
