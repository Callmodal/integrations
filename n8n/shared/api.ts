import type {
  IDataObject,
  IExecuteFunctions,
  IHookFunctions,
  IHttpRequestMethods,
  ILoadOptionsFunctions,
  IPollFunctions,
  IWebhookFunctions,
  JsonObject,
} from "n8n-workflow";
import { NodeApiError } from "n8n-workflow";

export type CallModalContext =
  | IExecuteFunctions
  | IHookFunctions
  | ILoadOptionsFunctions
  | IPollFunctions
  | IWebhookFunctions;

export interface CallModalRequest {
  method?: IHttpRequestMethods;
  path: string;
  qs?: IDataObject;
  body?: IDataObject;
  idempotencyKey?: string;
  itemIndex?: number;
  /** Statuses returned as `null` instead of thrown. */
  allow?: number[];
}

interface ErrorItem {
  error?: string;
  message?: string;
  field?: string | null;
}

/** What to do about the errors people meet most, added under CallModal's own message. */
const HINTS: Readonly<Record<string, string>> = {
  AUTH_FAILURE: "Check the API key of the CallModal credential.",
  FORBIDDEN: "The API key lacks a scope for this operation, or it is a test key.",
  NUMBER_BLOCKED: "The number is on a do-not-call list. Do not retry.",
  OUTSIDE_CALLING_HOURS: "Your organization only allows calls inside its calling hours.",
  DESTINATION_FREQUENCY_CAP: "Try this number again on the next UTC day.",
  DAILY_CAP_REACHED: "Try again on the next UTC day.",
  HOURLY_CAP_REACHED: "Try again in the next hour.",
  SAME_NUMBER_TOO_SOON: "Wait at least 10 seconds between calls to one number.",
  CONCURRENCY_CAP_REACHED: "Wait until a call has ended.",
  INSUFFICIENT_CREDITS: "Add credit to your CallModal balance.",
};

/** The CallModal error body (`{status, message, errors}` or `{data: null, errors}`) as message and description. */
function describeError(
  status: number,
  body: unknown,
  retryAfter: unknown,
): { message: string; description: string } {
  const data = (typeof body === "object" && body !== null ? body : {}) as IDataObject;
  const errors = (Array.isArray(data.errors) ? data.errors : []) as ErrorItem[];
  const code = errors[0]?.error ?? "UNKNOWN_ERROR";
  const lines = errors.map(({ field, message }) => (field ? `${field}: ${message}` : message));
  const text = lines.filter(Boolean).join(" ") || String(data.message ?? `HTTP ${status}`);
  const notes = [
    HINTS[code],
    retryAfter ? `Retry after ${retryAfter} seconds.` : undefined,
    data.request_id ? `Request ID: ${data.request_id}` : undefined,
  ];
  return { message: `${code}: ${text}`, description: notes.filter(Boolean).join(" ") };
}

/** Call the CallModal API with the node's credential and return the parsed body. */
export async function callModalRequest<T = IDataObject>(
  context: CallModalContext,
  request: CallModalRequest,
): Promise<T> {
  const { baseUrl } = await context.getCredentials("callModalApi", request.itemIndex);
  const response = await context.helpers.httpRequestWithAuthentication.call(
    context,
    "callModalApi",
    {
      method: request.method ?? "GET",
      url: `${String(baseUrl || "https://api.callmodal.com").replace(/\/+$/, "")}${request.path}`,
      qs: request.qs,
      body: request.body,
      headers: request.idempotencyKey ? { "Idempotency-Key": request.idempotencyKey } : {},
      json: true,
      returnFullResponse: true,
      ignoreHttpStatusErrors: true,
    },
  );
  const { statusCode, body, headers } = response as {
    statusCode: number;
    body: unknown;
    headers?: IDataObject;
  };
  if (statusCode < 400) {
    return body as T;
  }
  if (request.allow?.includes(statusCode)) {
    return null as T;
  }
  throw new NodeApiError(context.getNode(), (body ?? {}) as JsonObject, {
    ...describeError(statusCode, body, headers?.["retry-after"]),
    httpCode: String(statusCode),
    itemIndex: request.itemIndex,
  });
}
