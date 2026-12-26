import { createHmac, timingSafeEqual } from "crypto";

const TOLERANCE_SECONDS = 300;

function matches(expected: string, candidate: string): boolean {
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(candidate, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Check an `X-CM-Signature` header (`t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`, with one `v1`
 * per active secret during a rotation) against the raw body. Returns why it fails, or `null` when it is valid.
 */
export function signatureProblem(
  rawBody: Buffer | string,
  header: string | undefined,
  secret: string,
  nowSeconds: number = Date.now() / 1000,
): string | null {
  if (!header) {
    return "The X-CM-Signature header is missing.";
  }
  const pairs = header.split(",").map((part): [string, string] => {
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
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest("hex");
  const valid = pairs.some(([key, value]) => key === "v1" && matches(expected, value));
  return valid ? null : "No signature matches the event.";
}
