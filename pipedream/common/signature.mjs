import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_SECONDS = 300;

function matches(expected, candidate) {
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(candidate, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Check an `X-CM-Signature` header (`t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`, with one `v1`
 * per active secret during a rotation) against the raw body. Returns why it fails, or `null` when it is valid.
 *
 * @param {string} rawBody
 * @param {string | undefined} header
 * @param {string} secret
 */
export function signatureProblem(rawBody, header, secret, nowSeconds = Date.now() / 1000) {
  if (!header) {
    return "The X-CM-Signature header is missing.";
  }
  const pairs = header.split(",").map((part) => {
    const at = part.indexOf("=");
    return at === -1 ? ["", ""] : [part.slice(0, at).trim(), part.slice(at + 1).trim()];
  });
  const timestamp = pairs.find(([key]) => key === "t")?.[1] ?? "";
  if (!/^\d+$/.test(timestamp)) {
    return "The X-CM-Signature header is malformed.";
  }
  if (Math.abs(nowSeconds - Number(timestamp)) > TOLERANCE_SECONDS) {
    return "The webhook timestamp is more than 5 minutes from now.";
  }
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const valid = pairs.some(([key, value]) => key === "v1" && matches(expected, value));
  return valid ? null : "No signature matches: check the webhook signing secret of the account.";
}
