"use strict";
const { randomUUID } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { parseError, toZapierError } = require("./errors");

const BASE_URL = (process.env.CALLMODAL_BASE_URL || "https://api.callmodal.com").replace(
  /\/+$/,
  "",
);
const RETRY_DELAYS_MS = [500, 1500];

/** Whether the same request may be sent again now: the answer was lost, or the API says it is still working on it. */
function isTransient(response) {
  return (
    response.status >= 500 ||
    parseError(response.status, response.data).code === "IDEMPOTENCY_IN_PROGRESS"
  );
}

/**
 * Call the CallModal API and return the parsed body. Requests that are safe to repeat (GET, DELETE, or a POST with an
 * idempotency key) are repeated twice after a network error or a 5xx answer; every other failure becomes the Zapier
 * error of `toZapierError`.
 *
 * @param {import("zapier-platform-core").ZObject} z
 * @param {import("zapier-platform-core").Bundle} bundle
 * @param {{method?: "GET"|"POST"|"DELETE", path: string, params?: object, body?: object,
 *   idempotencyKey?: string, allow?: number[]}} options `allow` lists statuses returned as `null` instead of thrown.
 * @returns {Promise<any>}
 */
async function callApi(z, bundle, options) {
  const method = options.method ?? "GET";
  const repeatable = method !== "POST" || options.idempotencyKey !== undefined;
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${bundle.authData.apiKey}`,
    ...(options.body && { "Content-Type": "application/json" }),
    ...(options.idempotencyKey && { "Idempotency-Key": options.idempotencyKey }),
  };
  // Serialized here because z.request() blanks `{{name}}` in the strings of an object body, and those are the
  // variables of CallModal prompts.
  const body = options.body && JSON.stringify(options.body);
  for (let attempt = 0; ; attempt += 1) {
    const canRepeat = repeatable && attempt < RETRY_DELAYS_MS.length;
    let response;
    try {
      // A 429 must reach toZapierError below, which tells a short rate limit from a daily cap.
      const throttling = { throwForThrottlingEarly: false };
      response = await z.request({
        ...throttling,
        url: `${BASE_URL}${options.path}`,
        method,
        headers,
        params: options.params,
        body,
        skipThrowForStatus: true,
      });
    } catch (error) {
      if (!canRepeat) {
        throw new z.errors.Error(
          `CallModal could not be reached: ${error.message}`,
          "CONNECTION_ERROR",
        );
      }
      z.console.warn("CallModal request failed, trying again", options.path);
      await sleep(RETRY_DELAYS_MS[attempt]);
      continue;
    }
    if (response.status < 400) {
      return response.data;
    }
    if (options.allow?.includes(response.status)) {
      return null;
    }
    if (!(canRepeat && isTransient(response))) {
      throw toZapierError(z, response);
    }
    await sleep(RETRY_DELAYS_MS[attempt]);
  }
}

/** The key the user mapped, or a new one that only protects the repeats of this run. */
function idempotencyKey(bundle) {
  const chosen = String(bundle.inputData.idempotency_key ?? "").trim();
  return chosen || `zapier-${randomUUID()}`;
}

module.exports = { BASE_URL, callApi, idempotencyKey };
