import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { axios, ConfigurationError } from "@pipedream/platform";
import { smsRecord } from "./common/utils.mjs";

const BASE_URL = "https://api.callmodal.com";
const RETRY_DELAYS_MS = [500, 1500];
const MESSAGE_PAGES = 10;

/** `{code, message}` of either CallModal error body (`{status, message, errors}` or `{data: null, errors}`). */
function parseError(status, data) {
  const errors = Array.isArray(data?.errors) ? data.errors : [];
  const lines = errors.map(({ field, message }) => (field ? `${field}: ${message}` : message));
  const text = lines.filter(Boolean).join(" ") || data?.message || `HTTP ${status}`;
  const code = errors[0]?.error ?? "UNKNOWN_ERROR";
  const request = data?.request_id ? ` (request ${data.request_id})` : "";
  return { code, message: `${code}: ${text}${request}` };
}

/** A setup or input problem the user must fix is a ConfigurationError; anything that may pass later is an Error. */
function toError(response) {
  const { message } = parseError(response.status, response.data);
  if (response.status === 429 || response.status >= 500) {
    const retryAfter = response.headers?.["retry-after"];
    return new Error(retryAfter ? `${message} Retry after ${retryAfter} seconds.` : message);
  }
  return new ConfigurationError(message);
}

export default {
  type: "app",
  app: "callmodal",
  propDefinitions: {
    callId: {
      type: "string",
      label: "Call ID",
      description: "The ID of the call, for example `0193c5d2-7b1e-7a10-9a52-1f3b0d4e6a77`",
    },
    phoneNumber: {
      type: "string",
      label: "Phone Number",
      description: "In E.164 form, for example `+14155550123`",
    },
    fromNumber: {
      type: "string",
      label: "From Number",
      description: "One of your numbers",
      async options() {
        const { inbound_numbers } = await this.request({
          path: "/v1/inbound",
          params: { limit: 1000 },
        });
        return inbound_numbers.map(({ phone_number, label }) => ({
          label: label ? `${label} (${phone_number})` : phone_number,
          value: phone_number,
        }));
      },
    },
    pathwayId: {
      type: "string",
      label: "Pathway",
      description: "Run this Conversational Pathway. Use either a pathway or a task, not both.",
      optional: true,
      async options({ prevContext }) {
        if (prevContext?.cursor === null) {
          return [];
        }
        const cursor = prevContext?.cursor;
        const { pathways, next_cursor } = await this.request({
          path: "/v1/pathway",
          params: { limit: 100, ...(cursor && { cursor }) },
        });
        return {
          options: pathways.map(({ name, pathway_id }) => ({ label: name, value: pathway_id })),
          context: { cursor: next_cursor },
        };
      },
    },
    pathwayVersion: {
      type: "string",
      label: "Pathway Version",
      description: "A version number, `production` or `staging`. Empty means production.",
      optional: true,
    },
    task: {
      type: "string",
      label: "Task",
      description:
        "What the agent should do, in plain language. Variables such as `{{name}}` work when the text is entered as an expression that returns a string.",
      optional: true,
    },
    voice: {
      type: "string",
      label: "Voice",
      description: "A voice name or ID. Empty uses your organization's default voice.",
      optional: true,
    },
    firstSentence: {
      type: "string",
      label: "First Sentence",
      description: "Spoken word for word when the person answers. Empty lets the agent write it.",
      optional: true,
    },
    maxDuration: {
      type: "integer",
      label: "Maximum Length (Minutes)",
      description: "From 1 to 240. Empty means 30.",
      optional: true,
      min: 1,
      max: 240,
    },
    record: {
      type: "boolean",
      label: "Record the Call",
      description:
        "Many places require everyone on the call to agree to recording. You are responsible for that consent; the recording disclosure guard rail announces it.",
      optional: true,
    },
    guardRails: {
      type: "string[]",
      label: "Compliance Guard Rails",
      description:
        "Added on top of your organization's default guard rails. Which disclosures the law requires for your calls is for you to decide.",
      optional: true,
      options: [
        { label: "AI disclosure: say early that this is an AI", value: "tcpa:ai_disclosure" },
        { label: "Self introduction: name the business", value: "tcpa:self_introduction" },
        {
          label: "Recording disclosure: say the call may be recorded",
          value: "tcpa:recording_disclosure",
        },
        { label: "Opt out: act when asked not to be contacted", value: "tcpa:opt_out" },
      ],
    },
    voicemailAction: {
      type: "string",
      label: "If Voicemail Answers",
      description: "Empty means hang up",
      optional: true,
      options: [
        { label: "Hang up", value: "hangup" },
        { label: "Leave the message below", value: "leave_message" },
        { label: "Keep talking", value: "ignore" },
      ],
    },
    voicemailMessage: {
      type: "string",
      label: "Voicemail Message",
      description: "Used when the voicemail action is to leave a message",
      optional: true,
    },
    requestData: {
      type: "object",
      label: "Variables",
      description: "Values the agent can use as `{{name}}`",
      optional: true,
    },
    metadata: {
      type: "object",
      label: "Metadata",
      description: "Your own data, returned with the record. The agent never sees it.",
      optional: true,
    },
    analysisSchema: {
      type: "object",
      label: "Data to Extract",
      description:
        "Values read from the transcript after the call: a field name such as `demo_booked`, and its type, such as `boolean`, `string` or `number`",
      optional: true,
    },
    idempotencyKey: {
      type: "string",
      label: "Idempotency Key",
      description:
        "A value that is unique to this event, for example `{{steps.trigger.event.id}}`. If the step runs again within 24 hours with the same key and input, CallModal returns the first result instead of doing it twice. Empty makes every run a new request.",
      optional: true,
    },
  },
  methods: {
    /**
     * Call the CallModal API and return the parsed body. Requests that are safe to repeat (GET, DELETE, or a POST with
     * an idempotency key) are repeated twice after a network error or a 5xx answer. Statuses in `allow` return `null`.
     *
     * @param {{$?: any, method?: string, path: string, params?: object, data?: object, idempotencyKey?: string,
     *   allow?: number[]}} options
     */
    async request({ $, method = "GET", path, params, data, idempotencyKey, allow = [] }) {
      const repeatable = method !== "POST" || idempotencyKey !== undefined;
      for (let attempt = 0; ; attempt += 1) {
        const canRepeat = repeatable && attempt < RETRY_DELAYS_MS.length;
        let response;
        try {
          response = await axios($ ?? this, {
            method,
            url: `${BASE_URL}${path}`,
            headers: {
              Authorization: `Bearer ${this.$auth.api_key}`,
              ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }),
            },
            params,
            data,
            returnFullResponse: true,
            validateStatus: () => true,
          });
        } catch (error) {
          if (!canRepeat) {
            throw new Error(`CallModal could not be reached: ${error.message}`);
          }
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        }
        if (response.status < 400) {
          return response.data;
        }
        if (allow.includes(response.status)) {
          return null;
        }
        const { code } = parseError(response.status, response.data);
        const transient = response.status >= 500 || code === "IDEMPOTENCY_IN_PROGRESS";
        if (!(canRepeat && transient)) {
          throw toError(response);
        }
        await sleep(RETRY_DELAYS_MS[attempt]);
      }
    },
    /** The organization's webhook signing secret, when the account has one. */
    webhookSecret() {
      return this.$auth.webhook_signing_secret;
    },
    /** The key the user chose, or a new one that only protects the repeats of this run. */
    keyOrNew(key) {
      return key ? String(key) : `pipedream-${randomUUID()}`;
    },
    testConnection($) {
      return this.request({ $, path: "/v1/me" });
    },
    async createEndpoint(url, description, eventType) {
      const { data } = await this.request({
        method: "POST",
        path: "/v1/webhooks/endpoints",
        data: { url, description, event_types: [eventType] },
      });
      return data.id;
    },
    deleteEndpoint(id) {
      return this.request({
        method: "DELETE",
        path: `/v1/webhooks/endpoints/${encodeURIComponent(id)}`,
        allow: [404],
      });
    },
    getCall(callId, $) {
      return this.request({ $, path: `/v1/calls/${encodeURIComponent(callId)}` });
    },
    getTranscript(callId, $) {
      return this.request({ $, path: `/v1/calls/${encodeURIComponent(callId)}/transcript` });
    },
    listCalls(params, $) {
      return this.request({ $, path: "/v1/calls", params });
    },
    getBatch(batchId) {
      return this.request({ path: `/v2/batches/${encodeURIComponent(batchId)}` });
    },
    async listBatches(take) {
      const { batches } = await this.request({ path: "/v2/batches/list", params: { take } });
      return batches;
    },
    async listSmsConversations(limit) {
      const { data } = await this.request({
        path: "/v1/sms/conversations",
        params: { channel: "sms", limit },
      });
      return data;
    },
    /** The text a `sms.received` event announces. The event has ids only, and messages are listed oldest first. */
    async getInboundSms(conversationId, messageId) {
      const path = `/v1/sms/conversations/${encodeURIComponent(conversationId)}`;
      const { data: conversation } = await this.request({ path });
      let cursor;
      for (let page = 0; page < MESSAGE_PAGES; page += 1) {
        const { data, pagination } = await this.request({
          path: `${path}/messages`,
          params: { limit: 100, ...(cursor && { cursor }) },
        });
        const message = data.find(({ id }) => id === messageId);
        if (message) {
          return smsRecord(conversation, message);
        }
        cursor = pagination.next_cursor;
        if (!cursor) {
          break;
        }
      }
      if (conversation.last_message?.id === messageId) {
        return smsRecord(conversation, conversation.last_message);
      }
      throw new Error(`The text ${messageId} was not found in conversation ${conversationId}.`);
    },
  },
};
