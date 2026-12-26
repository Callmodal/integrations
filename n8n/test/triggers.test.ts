import type { IDataObject } from "n8n-workflow";
import { describe, expect, it } from "vitest";
import { CallModalPollingTrigger } from "../nodes/CallModalPollingTrigger/CallModalPollingTrigger.node";
import { CallModalTrigger } from "../nodes/CallModalTrigger/CallModalTrigger.node";
import { signatureProblem } from "../shared/signature";
import type { MockContextOptions } from "./helpers";
import { contract, mockContext, mockWebhook } from "./helpers";

const { answers, events, triggers, SECRET } = contract;
const trigger = new CallModalTrigger();
const polling = new CallModalPollingTrigger();
const ENDPOINT = "0193c5d9-5e6f-7a80-9b1c-2d3e4f5a6b7c";
const URL = "https://n8n.acme.test/webhook/1/webhook";
const ALL = Object.values(triggers as Record<string, { event_type: string }>).map(
  ({ event_type }) => event_type,
);

async function receive(
  event: IDataObject,
  options: MockContextOptions & { headers?: Record<string, string> } = {},
) {
  const mocked = mockWebhook(event, { parameters: { events: ALL }, ...options });
  const result = await trigger.webhook.call(mocked.context);
  return { ...mocked, result, json: result.workflowData?.[0]?.[0]?.json };
}

const lookups: Record<string, unknown> = {
  "call.completed": answers.call,
  "call.analysis_ready": answers.call,
  "call.started": answers.inboundCall,
  "call.voicemail": answers.voicemailCall,
  "batch.completed": answers.batch,
};

describe("webhook lifecycle", () => {
  const methods = trigger.webhookMethods.default;
  const parameters = { events: ["sms.received", "call.completed"] };

  it("offers every event of the shared trigger list", () => {
    const [events_] = trigger.description.properties;
    const values = (events_.options as Array<{ value: string }>).map(({ value }) => value);
    expect(values.sort()).toEqual([...ALL].sort());
  });

  it("creates one endpoint for the chosen events and deletes it", async () => {
    const created = mockContext({
      parameters,
      answers: [{ status: 201, answer: answers.endpoint(URL, parameters.events) }],
    });
    expect(await methods.create.call(created.context)).toBe(true);
    expect(created.requests[0].body).toEqual({
      url: URL,
      description: "n8n: Leads",
      event_types: parameters.events,
    });
    expect(created.staticData.endpointId).toBe(ENDPOINT);

    const deleted = mockContext({
      staticData: created.staticData,
      answers: [{ status: 404, answer: contract.errorBody("NOT_FOUND", "Not found.", {}, false) }],
    });
    expect(await methods.delete.call(deleted.context)).toBe(true);
    expect(deleted.requests[0].path).toBe(`/v1/webhooks/endpoints/${ENDPOINT}`);
    expect(deleted.staticData.endpointId).toBeUndefined();
  });

  it("finds its endpoint only while it matches", async () => {
    const check = async (url: string, enabled = true) => {
      const endpoint = answers.endpoint(url, ["call.completed", "sms.received"]).data;
      const { context } = mockContext({
        parameters,
        staticData: { endpointId: ENDPOINT },
        answers: [{ answer: { data: [{ ...endpoint, enabled }] } }],
      });
      return await methods.checkExists.call(context);
    };
    expect(await check(URL)).toBe(true);
    expect(await check("https://old.acme.test/webhook")).toBe(false);
    expect(await check(URL, false)).toBe(false);
    expect(await methods.checkExists.call(mockContext({ parameters }).context)).toBe(false);
  });
});

describe("events", () => {
  it.each(Object.entries(lookups))("%s reads its record without a secret", async (type, answer) => {
    const event = events[type];
    const { json } = await receive(event, { answers: [{ answer }] });
    expect(json).toMatchObject({ event_id: event.id, event_type: type });
    expect(json?.call_id ?? json?.batch_id).toBe(event.call_id ?? event.batch_id);
    expect(json).not.toHaveProperty("transcripts");
  });

  it("uses the signed Call Object as it is", async () => {
    const { json, requests } = await receive(events["call.completed"], { webhookSecret: SECRET });
    expect(json?.transcripts).toHaveLength(2);
    expect(requests).toHaveLength(0);
  });

  it("finds the text of sms.received on a later page", async () => {
    const other = { ...answers.messages.data[0], id: "other" };
    const { json, requests } = await receive(events["sms.received"], {
      webhookSecret: SECRET,
      answers: [
        { answer: answers.conversation },
        { answer: { data: [other], pagination: { next_cursor: "page-2", has_more: true } } },
        { answer: answers.messages },
      ],
    });
    expect(json).toMatchObject({ body: "Can we move it to Wednesday?", from: "+14155550123" });
    expect(requests[2].query).toEqual({ limit: 100, cursor: "page-2" });
  });

  it("ignores outbound starts, voicemails without a message, tests and unwanted events", async () => {
    const outbound = structuredClone(events["call.started"]);
    outbound.data.data.direction = "outbound";
    const hangup = structuredClone(events["call.voicemail"]);
    hangup.data.data.action = "hangup";
    const test = { ...events["call.completed"], data: { test: true } };
    for (const event of [outbound, hangup, test]) {
      const { result } = await receive(event, { webhookSecret: SECRET });
      expect(result).toEqual({ webhookResponse: { status: "ignored" } });
    }
    const { result } = await receive(events["call.completed"], { parameters: { events: [] } });
    expect(result.workflowData).toBeUndefined();
  });

  it("reports a repeated event once, and again after a failed lookup", async () => {
    const event = events["call.analysis_ready"];
    const staticData: IDataObject = {};
    const failed = { status: 500, answer: contract.errorBody("INTERNAL_ERROR", "Failed.") };
    await expect(receive(event, { staticData, answers: [failed] })).rejects.toThrow("Failed.");
    const first = await receive(event, { staticData, answers: [{ answer: answers.call }] });
    expect(first.json).toBeDefined();
    const second = await receive(event, { staticData });
    expect(second.json).toBeUndefined();
  });
});

describe("signatures", () => {
  const event = events["call.completed"];
  const body = JSON.stringify(event);

  it("matches CallModal's documented example", () => {
    const { signatureVector: vector } = contract;
    const check = (raw: string) =>
      signatureProblem(raw, vector.x_cm_signature, vector.secret, vector.timestamp);
    expect(check(vector.body)).toBeNull();
    expect(check(`${vector.body} `)).toMatch(/No signature/);
  });

  it("accepts either secret during a rotation", async () => {
    const headers = contract.signedHeaders(body, { secrets: ["whsec_new", SECRET] });
    expect((await receive(event, { headers, webhookSecret: SECRET })).json).toBeDefined();
  });

  it.each([
    ["missing", {}],
    ["malformed", { "X-CM-Signature": "v1=abc" }],
    ["wrong", contract.signedHeaders(body, { secrets: ["whsec_other"] })],
    ["old", contract.signedHeaders(body, { timestamp: Math.floor(Date.now() / 1000) - 301 })],
  ])("answers 401 to a %s signature", async (_, headers) => {
    const { result, response } = await receive(event, { headers, webhookSecret: SECRET });
    expect(result).toEqual({ noWebhookResponse: true });
    expect(response.status).toHaveBeenCalledWith(401);
  });
});

describe("polling", () => {
  const poll = async (options: MockContextOptions) => {
    const mocked = mockContext(options);
    return { ...mocked, output: await polling.poll.call(mocked.context) };
  };
  const list = (...calls: IDataObject[]) => [{ answer: answers.callList(calls) }];

  it("remembers what exists, then reports each new completed call once", async () => {
    const parameters = { event: "callCompleted" };
    const staticData: IDataObject = {};
    const next = { ...answers.call, call_id: "next" };
    const first = await poll({ parameters, staticData, answers: list(answers.call) });
    expect(first.output).toBeNull();
    expect(first.requests[0].query).toEqual({ completed: true, limit: 100 });
    const second = await poll({ parameters, staticData, answers: list(next, answers.call) });
    expect(second.output?.[0].map(({ json }) => json.call_id)).toEqual(["next"]);
    const third = await poll({ parameters, staticData, answers: list(next, answers.call) });
    expect(third.output).toBeNull();
  });

  it("shows the newest completed batch when tested by hand", async () => {
    const running = { ...answers.batch, batch_id: "running", status: "in_progress" };
    const { output } = await poll({
      parameters: { event: "batchCompleted" },
      mode: "manual",
      answers: [{ answer: { batches: [running, answers.batch], next_cursor: null } }],
    });
    expect(output?.[0]).toHaveLength(1);
    expect(output?.[0][0].json.batch_id).toBe(answers.batch.batch_id);
  });
});
