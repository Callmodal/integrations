import { createRequire } from "node:module";
import nock from "nock";
import app from "../callmodal.app.mjs";

export const contract = createRequire(import.meta.url)("../../shared/contract.cjs");

/**
 * Answer the next requests in order and record them, each checked against operations.json.
 * @param {...{method?: string, path: string, status?: number, answer?: any, headers?: object}} expected
 */
export function mockApi(...expected) {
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

/** The app as Pipedream binds it: its methods and the connected account's `$auth`. */
export function boundApp({ secret = contract.SECRET } = {}) {
  return {
    ...app.methods,
    $auth: { api_key: contract.API_KEY, ...(secret && { webhook_signing_secret: secret }) },
  };
}

/** Run an action with these prop values. Returns the result and the exported summary. */
export async function runAction(action, props) {
  const exports = {};
  const $ = { export: (name, value) => Object.assign(exports, { [name]: value }) };
  const defaults = Object.fromEntries(
    Object.entries(action.props).map(([name, prop]) => [name, prop.default]),
  );
  const result = await action.run.call({ ...defaults, ...props, app: boundApp() }, { $ });
  return { result, summary: exports.$summary };
}

/** A deployed source: its methods, a database, an HTTP interface and what it emitted. */
export function deploySource(source, options = {}) {
  const store = new Map();
  const emitted = [];
  const responses = [];
  const instance = {
    ...source.methods,
    app: boundApp(options),
    db: {
      get: (key) => store.get(key),
      set: (key, value) => store.set(key, structuredClone(value)),
    },
    http: {
      endpoint: "https://eo1.m.pipedream.test",
      respond: async (response) => responses.push(response),
    },
    $emit: (record, meta) => emitted.push({ record, meta }),
  };
  return {
    emitted,
    responses,
    store,
    hook: (name) => source.hooks[name].call(instance),
    run: (event) => source.run.call(instance, event),
  };
}

/** The HTTP event Pipedream passes to `run`. */
export function httpEvent(event, headers) {
  const bodyRaw = JSON.stringify(event);
  const signed = headers ?? contract.signedHeaders(bodyRaw);
  return {
    method: "POST",
    path: "/",
    bodyRaw,
    body: event,
    headers: Object.fromEntries(
      Object.entries(signed).map(([key, value]) => [key.toLowerCase(), value]),
    ),
  };
}
