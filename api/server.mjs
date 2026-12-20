// Gole converter API — stub public demo.
//
// Zero web framework: node:http. Conversion is @gole-number-system/gole-core.
// Behind nginx this listens on 127.0.0.1:8080 inside the compose network only
// (the container port is not published on the host; nginx reaches it by name).
//
//   GET  /health
//   GET  /api/v1/to-gole?value=123456
//   GET  /api/v1/from-gole?gole=123456
//   POST /api/v1/convert   {"value": 123456}
//   GET  /api/v1            endpoint list

import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { CORE_VERSION, InputError, LIMITS, fromGoleResult, toGoleResult } from "./gole.mjs";

export const SERVICE = "gole-converter-api";
export const VERSION = "1.0.0";
const MAX_BODY_BYTES = 8 * 1024;
const STARTED_AT = Date.now();

const BASE_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

function sendJson(res, status, payload, extra = {}) {
  const body = JSON.stringify(payload, null, 2) + "\n";
  res.writeHead(status, {
    ...BASE_HEADERS,
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    ...extra,
  });
  res.end(body);
}

function sendError(res, status, code, message, extra = {}) {
  sendJson(res, status, { error: { code, message } }, extra);
}

function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0].trim();
  return req.socket.remoteAddress ?? "-";
}

function logLine(req, res, started, path) {
  const line = {
    ts: new Date().toISOString(),
    method: req.method,
    path,
    status: res.statusCode,
    ms: Math.round((performance.now() - started) * 10) / 10,
    ip: clientIp(req),
  };
  process.stdout.write(JSON.stringify(line) + "\n");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new InputError("payload_too_large", `request body is larger than ${MAX_BODY_BYTES} bytes`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const INDEX = {
  service: SERVICE,
  version: VERSION,
  core: `@gole-number-system/gole-core ${CORE_VERSION}`,
  endpoints: {
    health: "GET /health",
    toGole: "GET /api/v1/to-gole?value=123456",
    fromGole: "GET /api/v1/from-gole?gole=123456",
    convert: 'POST /api/v1/convert {"value": 123456}',
  },
  limits: {
    rateLimit: "30 requests/minute per IP, burst 20 (nginx limit_req)",
    maxBodyBytes: MAX_BODY_BYTES,
    ...LIMITS,
  },
  licence: "Gole Number System™ by eSetu Solutions Pvt. Ltd. - https://esetu.in",
};

export function createApp() {
  return createServer(async (req, res) => {
    const started = performance.now();
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (req.method === "GET" && path === "/health") {
        sendJson(res, 200, {
          status: "ok",
          service: SERVICE,
          version: VERSION,
          core: CORE_VERSION,
          uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
        });
      } else if (req.method === "GET" && (path === "/" || path === "/api/v1")) {
        sendJson(res, 200, INDEX);
      } else if (req.method === "GET" && path === "/api/v1/to-gole") {
        const value = url.searchParams.get("value");
        if (value === null) throw new InputError("missing_value", "query parameter value is required, e.g. ?value=123456");
        sendJson(res, 200, toGoleResult(value));
      } else if (req.method === "GET" && path === "/api/v1/from-gole") {
        const gole = url.searchParams.get("gole");
        if (gole === null) throw new InputError("missing_gole", "query parameter gole is required, e.g. ?gole=123456");
        sendJson(res, 200, fromGoleResult(gole));
      } else if (req.method === "POST" && path === "/api/v1/convert") {
        const type = req.headers["content-type"] ?? "";
        if (!type.toLowerCase().startsWith("application/json")) {
          sendError(res, 415, "unsupported_media_type", "send application/json, e.g. {\"value\": 123456}");
          return;
        }
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          throw new InputError("invalid_json", "request body is not valid JSON");
        }
        if (body === null || typeof body !== "object" || Array.isArray(body) || !("value" in body)) {
          throw new InputError("missing_value", 'body must be a JSON object with a "value" field, e.g. {"value": 123456}');
        }
        sendJson(res, 200, toGoleResult(body.value));
      } else if (["/health", "/", "/api/v1", "/api/v1/to-gole", "/api/v1/from-gole", "/api/v1/convert"].includes(path)) {
        sendError(res, 405, "method_not_allowed", `${req.method} is not allowed on ${path}`, { allow: path === "/api/v1/convert" ? "POST" : "GET" });
      } else {
        sendError(res, 404, "not_found", `no route for ${path}; see GET /api/v1`);
      }
    } catch (err) {
      if (err instanceof InputError) {
        const status = err.code === "payload_too_large" ? 413 : 400;
        if (!res.headersSent) sendError(res, status, err.code, err.message);
      } else {
        console.error(JSON.stringify({ ts: new Date().toISOString(), level: "error", message: String(err?.stack ?? err) }));
        if (!res.headersSent) sendError(res, 500, "internal_error", "unexpected server error");
      }
    } finally {
      logLine(req, res, started, path);
    }
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? "0.0.0.0";
  const server = createApp();
  server.listen(port, host, () => {
    console.log(JSON.stringify({ ts: new Date().toISOString(), msg: "listening", host, port, core: CORE_VERSION }));
  });
  const stop = (signal) => {
    console.log(JSON.stringify({ ts: new Date().toISOString(), msg: "shutting down", signal }));
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on("SIGTERM", () => stop("SIGTERM"));
  process.on("SIGINT", () => stop("SIGINT"));
}
