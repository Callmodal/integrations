import type { IDataObject, IHttpRequestOptions } from "n8n-workflow";
import { vi } from "vitest";
import contract from "../../shared/contract.cjs";

export { contract };

export interface MockAnswer {
  status?: number;
  answer?: unknown;
  headers?: IDataObject;
}

export interface MockContextOptions {
  /** Parameters by name; an array under `$items` overrides them per item. */
  parameters?: IDataObject & { $items?: IDataObject[] };
  answers?: MockAnswer[];
  staticData?: IDataObject;
  webhookSecret?: string;
  continueOnFail?: boolean;
  mode?: string;
  executionId?: string;
  runIndex?: number;
}

const NODE = {
  id: "node-1",
  name: "CallModal",
  type: "callModal",
  typeVersion: 1,
  position: [0, 0],
  parameters: {},
};

/**
 * The parts of n8n's function context the nodes use. HTTP requests get the given answers in order, and each one is
 * checked against operations.json with the credential's header added, as n8n does.
 */
export function mockContext(options: MockContextOptions = {}) {
  const answers = [...(options.answers ?? [])];
  const requests: IDataObject[] = [];
  const staticData = options.staticData ?? {};
  const { $items: perItem = [], ...parameters } = options.parameters ?? {};

  const httpRequestWithAuthentication = vi.fn(
    async (credential: string, request: IHttpRequestOptions) => {
      const url = new URL(request.url);
      const recorded = {
        method: request.method ?? "GET",
        path: url.pathname,
        query: request.qs ?? {},
        // What goes over the wire: undefined values disappear.
        body: request.body ? JSON.parse(JSON.stringify(request.body)) : undefined,
        headers: { ...request.headers, Authorization: `Bearer ${contract.API_KEY}` },
      };
      if (credential !== "callModalApi" || url.origin !== contract.BASE_URL) {
        throw new Error(`Unexpected request: ${credential} ${request.url}`);
      }
      requests.push({ ...recorded, operation: contract.checkRequest(recorded) } as IDataObject);
      const next = answers.shift();
      if (!next) {
        throw new Error(`No answer left for ${recorded.method} ${recorded.path}`);
      }
      return { statusCode: next.status ?? 200, body: next.answer, headers: next.headers ?? {} };
    },
  );
  const response = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  const items = perItem.length > 0 ? perItem.map((json) => ({ json })) : [{ json: {} }];

  const context = {
    getCredentials: async () => ({
      apiKey: contract.API_KEY,
      baseUrl: contract.BASE_URL,
      webhookSecret: options.webhookSecret ?? "",
    }),
    getNode: () => NODE,
    getWorkflow: () => ({ id: "wf-1", name: "Leads" }),
    getInstanceId: () => "instance-0123456789abcdef",
    getExecutionId: () => options.executionId ?? "42",
    getWorkflowDataProxy: () => ({ $runIndex: options.runIndex ?? 0 }),
    getInputData: () => items,
    getMode: () => options.mode ?? "trigger",
    getNodeWebhookUrl: () => "https://n8n.acme.test/webhook/1/webhook",
    getWorkflowStaticData: () => staticData,
    getNodeParameter: (name: string, second?: unknown, fallback?: unknown) => {
      const row = typeof second === "number" ? perItem[second] : undefined;
      const value = row?.[name] ?? parameters[name];
      return value ?? (typeof second === "number" ? fallback : second);
    },
    continueOnFail: () => options.continueOnFail ?? false,
    getResponseObject: () => response,
    logger: { warn: vi.fn() },
    helpers: {
      httpRequestWithAuthentication,
      returnJsonArray: (data: IDataObject | IDataObject[]) =>
        [data].flat().map((json) => ({ json })),
    },
  };
  return { context: context as never, requests, response, staticData, left: answers };
}

/** `mockContext` for an incoming webhook. */
export function mockWebhook(
  event: IDataObject,
  options: MockContextOptions & { headers?: Record<string, string> } = {},
) {
  const rawBody = JSON.stringify(event);
  const headers = options.headers ?? contract.signedHeaders(rawBody);
  const mocked = mockContext(options);
  Object.assign(mocked.context as object, {
    getRequestObject: () => ({ rawBody: Buffer.from(rawBody) }),
    getHeaderData: () =>
      Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])),
  });
  return mocked;
}
