"use strict";
const nock = require("nock");
const zapier = require("zapier-platform-core");
const contract = require("../../shared/contract.cjs");
const App = require("../index");

const appTester = zapier.createAppTester(App);
const authData = { apiKey: contract.API_KEY, webhookSecret: contract.SECRET };

/**
 * Answer the next requests in order and record them, each checked against operations.json.
 * @param {...{method?: string, path: string, status?: number, answer?: any, headers?: object}} expected
 */
function mockApi(...expected) {
  const requests = [];
  for (const { method = "GET", path, status = 200, answer = {}, headers = {} } of expected) {
    nock(contract.BASE_URL)
      .intercept(path, method)
      .query(true)
      .reply(function reply(uri, body) {
        const url = new URL(uri, contract.BASE_URL);
        const request = {
          method,
          path: url.pathname,
          query: Object.fromEntries(url.searchParams),
          body: body || undefined,
          headers: this.req.headers,
        };
        requests.push({ ...request, operation: contract.checkRequest(request) });
        return [status, answer, headers];
      });
  }
  return requests;
}

/** The bundle Zapier passes to a hook's `perform`. */
function hookBundle(event, { headers, secret = contract.SECRET } = {}) {
  const content = JSON.stringify(event);
  const signed = headers ?? contract.signedHeaders(content);
  const camelCase = (name) =>
    name.replace(
      /(^|-)(\w)(\w*)/g,
      (_, dash, first, rest) => dash + first.toUpperCase() + rest.toLowerCase(),
    );
  return {
    authData: { apiKey: contract.API_KEY, ...(secret && { webhookSecret: secret }) },
    rawRequest: {
      method: /** @type {const} */ ("POST"),
      content,
      headers: Object.fromEntries(
        Object.entries(signed).map(([key, value]) => [
          key === "Content-Type" ? key : `Http-${camelCase(key)}`,
          value,
        ]),
      ),
    },
    cleanedRequest: event,
  };
}

module.exports = { App, appTester, authData, contract, hookBundle, mockApi, nock };
