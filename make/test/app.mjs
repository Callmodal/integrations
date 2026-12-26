/** Loads the app's files and runs its requests against mocked answers. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { render } from "./iml.mjs";

export const contract = createRequire(import.meta.url)("../../shared/contract.cjs");

export const readFile = (path) =>
  JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
export const project = readFile("makecomapp.json");
export const base = readFile(project.generalCodeFiles.base);

/** The code files of a component, by code type. */
export function component(type, name) {
  const { codeFiles, ...metadata } = project.components[type][name];
  const code = Object.fromEntries(
    Object.entries(codeFiles).map(([key, path]) => [key, readFile(path)]),
  );
  return { metadata, code };
}

export class MakeError extends Error {
  constructor(type, message) {
    super(message);
    this.type = type;
  }
}

function makeError(rules, status, variables) {
  const fallback = status === 429 ? "RateLimitError" : status >= 500 ? "ConnectionError" : null;
  const rule = rules[status] ?? {};
  const type = render(rule.type ?? rules.type ?? fallback ?? "RuntimeError", variables);
  return new MakeError(type, render(rule.message ?? rules.message, variables));
}

/**
 * Run a communication (one request or several) and return its output, or its items when it iterates.
 * @param {object | object[]} communication
 * @param {{parameters?: object, payload?: object, webhook?: object, connection?: object,
 *   answers: {status?: number, answer: any}[], inherit?: boolean}} options
 */
export function execute(communication, options) {
  const queue = [...options.answers];
  const requests = [];
  const temp = {};
  const parent = options.inherit === false ? {} : base;
  let result;

  function send(spec, variables, extra = {}) {
    const url = render(spec.url, variables);
    const target = new URL(url.startsWith("/") ? `${parent.baseUrl}${url}` : url);
    const wire = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
    const request = {
      method: render(spec.method ?? "GET", variables),
      path: target.pathname,
      query: wire({ ...render(spec.qs ?? {}, variables), ...extra }),
      body: wire(render(spec.body, variables)) ?? undefined,
      headers: {
        ...render(parent.headers ?? {}, variables),
        ...render(spec.headers ?? {}, variables),
      },
    };
    if (target.origin !== contract.BASE_URL) {
      throw new Error(`Unexpected host: ${target.origin}`);
    }
    requests.push({ ...request, operation: contract.checkRequest(request) });
    const next = queue.shift();
    if (!next) {
      throw new Error(`No answer left for ${request.method} ${request.path}`);
    }
    const status = next.status ?? 200;
    const answered = { ...variables, body: next.answer, statusCode: status, headers: {} };
    if (status >= 400) {
      const rules = { ...parent.response?.error, ...spec.response?.error };
      throw makeError(rules, status, answered);
    }
    return answered;
  }

  for (const spec of [communication].flat()) {
    const variables = {
      connection: { apiKey: contract.API_KEY },
      parameters: options.parameters ?? {},
      payload: options.payload,
      webhook: options.webhook,
      now: new Date("2026-12-22T12:00:00Z"),
      temp,
    };
    Object.assign(temp, render(spec.temp ?? {}, variables));
    if (!render(spec.condition ?? true, variables)) {
      continue;
    }
    const { iterate, limit, output, data, temp: saved, trigger, metadata } = spec.response ?? {};
    let answered = send(spec, variables);
    Object.assign(temp, render(saved ?? {}, answered));
    if (!iterate) {
      result = render(output ?? data ?? metadata, answered);
      continue;
    }
    const maximum = render(limit, variables) ?? Number.POSITIVE_INFINITY;
    const items = [];
    for (;;) {
      const page = render(iterate.container ?? iterate, answered);
      for (const item of page) {
        const scope = { ...answered, item };
        if (render(iterate.condition ?? true, scope)) {
          items.push({ output: render(output, scope), trigger: render(trigger, scope) });
        }
      }
      const more = spec.pagination && render(spec.pagination.condition, answered);
      if (items.length >= maximum || page.length === 0 || !more) {
        break;
      }
      answered = send(spec, variables, render(spec.pagination.qs, answered));
    }
    result = items.slice(0, maximum);
  }
  return { result, requests, left: queue.length };
}
