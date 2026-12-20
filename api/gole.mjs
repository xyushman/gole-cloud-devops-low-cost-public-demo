// Thin wrapper around the official @gole-number-system/gole-core package.
//
// Every decimal <-> Gole conversion, padding, label and PUA text in this API
// comes from gole-core 1.0.0 (toGole, golePairs, goleCount, fromGole,
// toGolePUA, fromGolePUA, goleLabel). Nothing here maps digits itself; this
// file only validates input and shapes the JSON response.

import {
  toGole,
  golePairs,
  goleCount,
  fromGole,
  toGolePUA,
  goleLabel,
  parseDecimal,
  formatDecimal,
} from "@gole-number-system/gole-core";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
export const CORE_VERSION = require("@gole-number-system/gole-core/package.json").version;

// Deliberate limits: a demo converter does not need 10,000-digit inputs, and
// refusing them early is the cheapest abuse control after the rate limit.
export const LIMITS = {
  maxLength: 64,
  maxIntegerDigits: 40,
  maxFractionDigits: 20,
};

const DECIMAL_RE = new RegExp(`^-?\\d{1,${LIMITS.maxIntegerDigits}}(\\.\\d{1,${LIMITS.maxFractionDigits}})?$`);

export class InputError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// "1.5e+21" / "1e-7" -> plain decimal string. Only used for JSON numbers.
function expandExponent(s) {
  if (!/e/i.test(s)) return s;
  const [mantissa, expText] = s.toLowerCase().split("e");
  const exp = Number(expText);
  const neg = mantissa.startsWith("-");
  const [intPart, fracPart = ""] = mantissa.replace("-", "").split(".");
  const digits = intPart + fracPart;
  const point = intPart.length + exp;
  let out;
  if (point <= 0) out = "0." + "0".repeat(-point) + digits;
  else if (point >= digits.length) out = digits + "0".repeat(point - digits.length);
  else out = digits.slice(0, point) + "." + digits.slice(point);
  return (neg ? "-" : "") + out;
}

/**
 * Validate a decimal value given as a JSON number or string and return the
 * canonical string gole-core works on. Rejects anything that is not a plain
 * decimal: no exponents, no separators, no whitespace inside, no NaN/Infinity.
 */
export function normaliseDecimal(raw) {
  let text;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) throw new InputError("invalid_value", "value must be a finite number");
    text = Number.isInteger(raw) ? BigInt(raw).toString() : expandExponent(String(raw));
  } else if (typeof raw === "string") {
    text = raw.trim();
  } else {
    throw new InputError("invalid_value", "value must be a number or a decimal string");
  }
  if (text.length === 0) throw new InputError("missing_value", "value is required");
  if (text.length > LIMITS.maxLength) throw new InputError("value_too_long", `value is longer than ${LIMITS.maxLength} characters`);
  if (!DECIMAL_RE.test(text)) {
    throw new InputError(
      "invalid_value",
      `value must be a plain decimal: optional -, up to ${LIMITS.maxIntegerDigits} digits, optional . and up to ${LIMITS.maxFractionDigits} digits`,
    );
  }
  return text;
}

/**
 * Decimal -> Gole, using gole-core for everything.
 * Returns the response body for GET /api/v1/to-gole.
 */
export function toGoleResult(rawValue) {
  const value = normaliseDecimal(rawValue);
  const gole = toGole(value);
  const pua = toGolePUA(value);
  return {
    input: value,
    gole,
    pairs: golePairs(value),
    count: goleCount(value),
    label: goleLabel(value),
    pua,
    puaCodepoints: [...pua].map((c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")),
    negative: value.startsWith("-"),
  };
}

/**
 * Gole -> decimal, using gole-core. The input is the text a Ligature-build
 * page holds: plain digits, optional sign and decimal point.
 *
 * gole-core's own parseDecimal / formatDecimal do the parsing and formatting;
 * the only cleanup here is removing the padding gole-core added (leading zero
 * of the whole part, trailing zero of the fraction) so "000042" reads "42".
 */
export function fromGoleResult(rawText) {
  if (typeof rawText !== "string") throw new InputError("invalid_gole", "gole must be a string of digits");
  const text = rawText.trim();
  if (text.length === 0) throw new InputError("missing_gole", "gole is required");
  if (text.length > LIMITS.maxLength) throw new InputError("gole_too_long", `gole is longer than ${LIMITS.maxLength} characters`);
  const input = normaliseDecimal(text); // same shape rules: digits, optional sign, optional fraction

  const value = fromGole(input); // number from gole-core; NaN when it cannot read the text
  if (Number.isNaN(value)) throw new InputError("invalid_gole", "gole-core could not read this Gole text");

  const parts = parseDecimal(input);
  const sign = parts.sign === "\u2212" ? "-" : parts.sign;
  const integer = parts.integer.replace(/^0+(?=\d)/, "") || "0";
  const fraction = parts.fraction ? parts.fraction.replace(/0+$/, "") || null : null;
  const decimal = formatDecimal({ sign, integer, fraction });

  return {
    input,
    decimal,
    value,
    // true when the JSON number carries the decimal text exactly (safe-integer range)
    exact: String(value) === decimal,
    canonicalGole: toGole(decimal),
  };
}
