import type { IDataObject } from "n8n-workflow";
import { describe, expect, it } from "vitest";
import { CallModalApi } from "../credentials/CallModalApi.credentials";
import { CallModal } from "../nodes/CallModal/CallModal.node";
import { itemOperations } from "../nodes/CallModal/operations";
import type { MockContextOptions } from "./helpers";
import { contract, mockContext } from "./helpers";

const { answers, errorBody } = contract;
const node = new CallModal();
const values = (object: IDataObject) => ({
  values: Object.entries(object).map(([name, value]) => ({ name, value })),
});

async function execute(
  resource: string,
  operation: string,
  parameters: MockContextOptions["parameters"],
  options: MockContextOptions = {},
) {
  const mocked = mockContext({
    ...options,
    parameters: { resource, operation, ...parameters } as MockContextOptions["parameters"],
  });
  const [output] = await node.execute.call(mocked.context);
  return { ...mocked, output };
}

const CALL = { phoneNumber: "+14155550123", runner: "task", task: "Remind {{first_name}}." };

describe("credential", () => {
  it("sends the key as a bearer token and is tested with GET /v1/me", () => {
    const credential = new CallModalApi();
    expect(credential.authenticate.properties.headers).toEqual({
      Authorization: "=Bearer {{$credentials.apiKey}}",
    });
    const { url, method } = credential.test.request;
    const headers = { Authorization: `Bearer ${contract.API_KEY}` };
    expect(contract.checkRequest({ method, path: url, headers })).toBe("me_get");
  });
});

describe("call", () => {
  it("sends a call with its compliance fields", async () => {
    const { requests, output } = await execute(
      "call",
      "send",
      {
        ...CALL,
        requestData: values({ first_name: "Dana" }),
        additionalFields: {
          record: true,
          guardRails: ["tcpa:ai_disclosure"],
          voicemailAction: "leave_message",
          voicemailMessage: "Please call us back.",
          analysisSchema: values({ demo_booked: "boolean" }),
          metadata: values({ crm_id: "A-1042" }),
          firstSentence: "",
        },
      },
      { answers: [{ answer: answers.callSent }] },
    );
    expect(requests[0].body).toEqual({
      phone_number: "+14155550123",
      task: "Remind {{first_name}}.",
      record: true,
      guard_rails: [{ type: "tcpa:ai_disclosure" }],
      voicemail: { action: "leave_message", message: "Please call us back." },
      analysis_schema: { demo_booked: "boolean" },
      request_data: { first_name: "Dana" },
      metadata: { crm_id: "A-1042" },
    });
    expect(output[0]).toMatchObject({
      json: { call_id: answers.call.call_id },
      pairedItem: { item: 0 },
    });
  });

  it.each([
    [
      "pathway_id",
      { pathwayId: "p", additionalFields: { pathwayVersion: "4" } },
      { pathway_id: "p", pathway_version: 4 },
    ],
    ["persona_id", { personaId: "per" }, { persona_id: "per" }],
    ["agent_id", { agentId: "ag" }, { agent_id: "ag" }],
  ])("runs a %s", async (runner, parameters, expected) => {
    const { requests } = await execute(
      "call",
      "send",
      { phoneNumber: "+14155550123", runner, ...parameters },
      { answers: [{ answer: answers.callSent }] },
    );
    expect(requests[0].body).toEqual({ phone_number: "+14155550123", ...expected });
  });

  it("keeps the idempotency key for a retry and changes it for each item and loop run", async () => {
    const key = async (options: MockContextOptions = {}, additionalFields: IDataObject = {}) => {
      const sent = { answer: answers.callSent };
      const { requests } = await execute(
        "call",
        "send",
        { ...CALL, additionalFields, $items: [{ a: 1 }, { a: 2 }] },
        { answers: [sent, sent], ...options },
      );
      return requests.map(({ headers }) => (headers as IDataObject)["Idempotency-Key"]);
    };
    const first = await key();
    expect(await key()).toEqual(first);
    expect(first[0]).not.toBe(first[1]);
    expect((await key({ runIndex: 1 }))[0]).not.toBe(first[0]);
    expect(await key({}, { idempotencyKey: "lead-9" })).toEqual(["lead-9", "lead-9"]);
  });

  it("gets, stops and finds calls, and gets a transcript", async () => {
    const { call_id: callId } = answers.call;
    const got = await execute("call", "get", { callId }, { answers: [{ answer: answers.call }] });
    expect(got.output[0].json).not.toHaveProperty("transcripts");
    const stopped = await execute(
      "call",
      "stop",
      { callId },
      { answers: [{ answer: answers.callStopped }] },
    );
    expect(stopped.output[0].json).toMatchObject({ call_id: callId, status: "success" });
    const transcript = await execute(
      "call",
      "getTranscript",
      { callId },
      { answers: [{ answer: answers.transcript }] },
    );
    expect(transcript.output[0].json.transcripts).toHaveLength(2);
  });

  it("pages through calls until the limit or the end", async () => {
    const page = (id: string, next_cursor: string | null) => ({
      answer: { ...answers.callList([{ ...answers.call, call_id: id }]), next_cursor },
    });
    const search = { searchPhoneNumber: "+14155550123", side: "to_number" };
    const all = await execute(
      "call",
      "getAll",
      { ...search, returnAll: true },
      {
        answers: [page("a", "c2"), page("b", null)],
      },
    );
    expect(all.output.map(({ json }) => json.call_id)).toEqual(["a", "b"]);
    expect(all.requests[1].query).toEqual({ to_number: "+14155550123", limit: 100, cursor: "c2" });
    const one = await execute(
      "call",
      "getAll",
      { ...search, returnAll: false, limit: 1 },
      {
        answers: [page("a", "c2")],
      },
    );
    expect(one.requests[0].query).toEqual({ to_number: "+14155550123", limit: 1 });
  });
});

describe("batch", () => {
  const rows = {
    runner: "task",
    task: "Remind {{first_name}}.",
    additionalFields: { label: "Renewals", guardRails: ["tcpa:opt_out"], dedupe: true },
    schedule: {
      respect_holidays: true,
      windows: { values: [{ days: ["mon"], start: "09:00", end: "17:00" }] },
    },
    $items: [
      { rowPhoneNumber: "+14155550123", rowRequestData: values({ first_name: "Dana" }) },
      { rowPhoneNumber: "+14155550124" },
    ],
  };

  it("turns all items into one batch", async () => {
    const { requests, output } = await execute(
      "batch",
      "create",
      { ...rows, consentAttestation: true },
      { answers: [{ answer: answers.batchCreated }] },
    );
    expect(requests).toHaveLength(1);
    expect(requests[0].body).toEqual({
      label: "Renewals",
      dedupe: true,
      schedule: {
        respect_holidays: true,
        windows: [{ days: ["mon"], start: "09:00", end: "17:00" }],
      },
      global: {
        task: "Remind {{first_name}}.",
        guard_rails: [{ type: "tcpa:opt_out" }],
        consent_attestation: true,
      },
      call_objects: [
        { phone_number: "+14155550123", request_data: { first_name: "Dana" } },
        { phone_number: "+14155550124" },
      ],
    });
    expect(output[0].pairedItem).toEqual([{ item: 0 }, { item: 1 }]);
  });

  it("starts without consent and passes that on", async () => {
    const consent = node.description.properties.find(({ name }) => name === "consentAttestation");
    expect(consent?.default).toBe(false);
    const refusal = errorBody("INVALID_INPUT", "Consent is required.", {
      field: "global.consent_attestation",
    });
    const run = execute(
      "batch",
      "create",
      { ...rows, consentAttestation: false },
      {
        answers: [{ status: 400, answer: refusal }],
      },
    );
    await expect(run).rejects.toThrow(/global.consent_attestation: Consent is required/);
  });
});

describe("other resources", () => {
  it("sends a text, as MMS when it has media", async () => {
    const parameters = { userNumber: "+14155550123", agentNumber: "+14155550100", message: "Hi" };
    const sms = await execute("sms", "send", parameters, {
      answers: [{ answer: answers.smsSent }],
    });
    expect(sms.requests[0].body).toEqual({
      user_number: "+14155550123",
      agent_number: "+14155550100",
      agent_message: "Hi",
    });
    expect(sms.output[0].json.status).toBe("queued");
    const additionalFields = { mediaUrls: ["https://acme.test/map.png"] };
    const mms = await execute(
      "sms",
      "send",
      { ...parameters, additionalFields },
      {
        answers: [{ answer: answers.smsSent }],
      },
    );
    expect(mms.requests[0].body).toMatchObject({ channel: "mms" });
  });

  it("adds a number to the do-not-call list, or returns the entry that exists", async () => {
    const parameters = { dncPhoneNumber: "+14155550123", additionalFields: { reason: "Asked" } };
    const added = await execute("doNotCall", "add", parameters, {
      answers: [{ status: 201, answer: answers.dncEntry }],
    });
    expect(added.output[0].json.already_listed).toBe(false);
    const listed = await execute("doNotCall", "add", parameters, {
      answers: [
        { status: 409, answer: errorBody("CONFLICT", "Already listed.", {}, false) },
        { answer: { data: [answers.dncEntry.data], pagination: {} } },
      ],
    });
    expect(listed.output[0].json).toMatchObject({ already_listed: true, expires_at: null });
  });

  it("creates a memory and adds to it", async () => {
    const answer = { answer: answers.memory };
    const { requests } = await execute(
      "memory",
      "upsert",
      {
        identifier: "phone_number",
        identifierValue: "+14155550123",
        facts: values({ preferred_time: "mornings" }),
        additionalFields: {
          openItems: ["Send the forms"],
          summary: "Patient.",
          idempotencyKey: "k",
        },
      },
      { answers: [answer, answer, answer, answer] },
    );
    expect(requests.map(({ operation }) => operation)).toEqual([
      "memory_create",
      "memory_facts",
      "memory_open_items",
      "memory_summary",
    ]);
    const keys = requests.map(({ headers }) => (headers as IDataObject)["Idempotency-Key"]);
    expect(new Set(keys).size).toBe(4);
  });

  it("fills the pathway and number lists", async () => {
    const { getNumbers, getPathways } = node.methods.loadOptions;
    const pathways = mockContext({ answers: [{ answer: answers.pathways }] });
    expect(await getPathways.call(pathways.context)).toEqual([
      { name: "Renewal reminder", value: answers.pathways.pathways[0].pathway_id },
    ]);
    const numbers = mockContext({ answers: [{ answer: answers.numbers }] });
    expect(await getNumbers.call(numbers.context)).toEqual([
      { name: "Main line (+14155550100)", value: "+14155550100" },
    ]);
  });
});

describe("errors", () => {
  const blocked = { status: 403, answer: errorBody("NUMBER_BLOCKED", "This number is blocked.") };

  it("shows CallModal's code, message, advice and request id", async () => {
    await expect(execute("call", "send", CALL, { answers: [blocked] })).rejects.toMatchObject({
      name: "NodeApiError",
      message: "NUMBER_BLOCKED: This number is blocked.",
      httpCode: "403",
      description: expect.stringMatching(/Do not retry.*req_0192/),
    });
  });

  it("mentions Retry-After", async () => {
    const limited = {
      status: 429,
      answer: errorBody("RATE_LIMITED", "Too many requests."),
      headers: { "retry-after": "7" },
    };
    await expect(execute("call", "send", CALL, { answers: [limited] })).rejects.toMatchObject({
      description: expect.stringContaining("Retry after 7 seconds"),
    });
  });

  it("continues with the next item when asked to", async () => {
    const { output } = await execute(
      "call",
      "send",
      { ...CALL, $items: [{ a: 1 }, { a: 2 }] },
      { continueOnFail: true, answers: [blocked, { answer: answers.callSent }] },
    );
    expect(output[0]).toMatchObject({
      json: { error: expect.any(String) },
      pairedItem: { item: 0 },
    });
    expect(output[1]).toMatchObject({ json: { status: "success" }, pairedItem: { item: 1 } });
  });
});

describe("description", () => {
  it("implements every operation it offers", () => {
    const offered = node.description.properties
      .filter(({ name }) => name === "operation")
      .flatMap(({ displayOptions, options }) =>
        (options as Array<{ value: string }>).map(
          ({ value }) => `${displayOptions?.show?.resource?.[0]}:${value}`,
        ),
      );
    expect(offered.sort()).toEqual([...Object.keys(itemOperations), "batch:create"].sort());
  });

  it("says who is responsible for consent wherever it contacts people", () => {
    const notices = node.description.properties.filter(({ type }) => type === "notice");
    expect(notices).toHaveLength(3);
    for (const { displayName } of notices) {
      expect(displayName).toContain("You are responsible for consent");
    }
  });
});
