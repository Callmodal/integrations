"use strict";

/** Seconds to wait before Zapier replays a throttled step (docs.callmodal.com, "Handle retries and rate limits"). */
const RETRY_SECONDS = {
  RATE_LIMITED: 5,
  SAME_NUMBER_TOO_SOON: 11,
  CONCURRENCY_CAP_REACHED: 60,
  HOURLY_CAP_REACHED: 3600,
  INTERNATIONAL_RATE_LIMITED: 3600,
};

/** Refusals that repeating the same step cannot change: stop this run, keep the Zap on. */
const HALT_CODES = new Set([
  "NUMBER_BLOCKED",
  "OUTSIDE_CALLING_HOURS",
  "DESTINATION_FREQUENCY_CAP",
  "DAILY_CAP_REACHED",
  "NEW_ACCOUNT_LIMIT",
]);

/** `{code, message}` of either CallModal error body (`{status, message, errors}` or `{data: null, errors}`). */
function parseError(status, data) {
  const errors = Array.isArray(data?.errors) ? data.errors : [];
  const first = errors[0] ?? {};
  const lines = errors.map((item) =>
    item.field ? `${item.field}: ${item.message}` : item.message,
  );
  const text = lines.filter(Boolean).join(" ") || data?.message || `HTTP ${status}`;
  return {
    code: typeof first.error === "string" ? first.error : "UNKNOWN_ERROR",
    message: data?.request_id ? `${text} (request ${data.request_id})` : text,
  };
}

/** The Zapier error a failed CallModal response stands for. */
function toZapierError(z, response) {
  const { code, message } = parseError(response.status, response.data);
  if (response.status === 401) {
    return new z.errors.ExpiredAuthError(`CallModal refused the API key: ${message}`);
  }
  if (HALT_CODES.has(code)) {
    return new z.errors.HaltedError(`${code}: ${message}`);
  }
  if (response.status === 429) {
    const header = Number(response.getHeader("retry-after"));
    const seconds = Number.isFinite(header) && header > 0 ? header : (RETRY_SECONDS[code] ?? 60);
    return new z.errors.ThrottledError(`${code}: ${message}`, seconds);
  }
  return new z.errors.Error(`${code}: ${message}`, code, response.status);
}

module.exports = { parseError, toZapierError };
