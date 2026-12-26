import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, it } from "node:test";
import nock from "nock";
import app from "../callmodal.app.mjs";
import { boundApp, contract, mockApi, runAction } from "./helpers.mjs";

const { answers, errorBody } = contract;
const { call_id: callId } = answers.call;
const folders = await readdir(new URL("../actions", import.meta.url));
const actions = Object.fromEntries(
  await Promise.all(
    folders
      .filter((name) => !name.startsWith("."))
      .map(async (name) => [name, (await import(`../actions/${name}/${name}.mjs`)).default]),
  ),
);
const run = (name, props) => runAction(actions[name], props);
const key = (request) => request.headers["idempotency-key"];

beforeEach(() => nock.disableNetConnect());
afterEach(() => {
  assert.deepEqual(nock.pendingMocks(), []);
  nock.cleanAll();
});

describe("definitions", () => {
  for (const [name, action] of Object.entries(actions)) {
    it(`${name} follows the registry's rules`, () => {
      assert.equal(action.key, `callmodal-${name}`);
      assert.equal(action.type, "action");
      assert.deepEqual(Object.keys(action.annotations).sort(), [
        "destructiveHint",
        "openWorldHint",
        "readOnlyHint",
      ]);
      for (const prop of Object.values(action.props)) {
        if (prop.propDefinition) {
          assert.ok(app.propDefinitions[prop.propDefinition[1]], prop.propDefinition[1]);
        }
      }
    });
  }

  it("says who is responsible for consent wherever it contacts people", () => {
    for (const name of ["send-call", "create-batch", "send-sms"]) {
      assert.match(actions[name].props.consentNotice.content, /You are responsible for consent/);
    }
  });
});

describe("app", () => {
  it("tests the connection", async () => {
    mockApi({ path: "/v1/me", answer: answers.me });
    assert.equal((await boundApp().testConnection()).data.org.name, "Acme Dental");
  });

  it("fills the pathway and number lists", async () => {
    mockApi(
      { path: "/v1/pathway", answer: answers.pathways },
      { path: "/v1/inbound", answer: answers.numbers },
    );
    const { pathwayId, fromNumber } = app.propDefinitions;
    const pathways = await pathwayId.options.call(boundApp(), {});
    assert.equal(pathways.options[0].label, "Renewal reminder");
    const last = { prevContext: pathways.context };
    assert.deepEqual(await pathwayId.options.call(boundApp(), last), []);
    const numbers = await fromNumber.options.call(boundApp());
    assert.deepEqual(numbers, [{ label: "Main line (+14155550100)", value: "+14155550100" }]);
  });
});

describe("send-call", () => {
  const input = { phoneNumber: "+14155550123", task: "Remind {{first_name}}." };
  const post = { method: "POST", path: "/v1/calls" };

  it("sends the call with its compliance fields", async () => {
    const requests = mockApi({ ...post, answer: answers.callSent });
    const { result, summary } = await run("send-call", {
      ...input,
      record: true,
      guardRails: ["tcpa:ai_disclosure"],
      voicemailAction: "leave_message",
      voicemailMessage: "Please call us back.",
      requestData: { first_name: "Dana" },
      idempotencyKey: "row-17",
    });
    assert.deepEqual(requests[0].body, {
      phone_number: "+14155550123",
      task: "Remind {{first_name}}.",
      record: true,
      guard_rails: [{ type: "tcpa:ai_disclosure" }],
      voicemail: { action: "leave_message", message: "Please call us back." },
      request_data: { first_name: "Dana" },
    });
    assert.equal(key(requests[0]), "row-17");
    assert.equal(result.call_id, callId);
    assert.match(summary, /\+14155550123/);
  });

  it("needs exactly one runner and sends a numeric pathway version as a number", async () => {
    await assert.rejects(run("send-call", { ...input, agentId: "a" }), /exactly one/);
    const requests = mockApi({ ...post, answer: answers.callSent });
    const pathway = { phoneNumber: "+14155550123", pathwayId: "p", pathwayVersion: "4" };
    await run("send-call", pathway);
    assert.equal(requests[0].body.pathway_version, 4);
  });

  it("repeats a lost request with the same key", async () => {
    const answer = errorBody("SERVICE_UNAVAILABLE", "Please retry.");
    const requests = mockApi(
      { ...post, status: 503, answer },
      { ...post, answer: answers.callSent },
    );
    await run("send-call", input);
    assert.match(key(requests[0]), /^pipedream-/);
    assert.equal(key(requests[0]), key(requests[1]));
  });

  for (const [code, status, name] of [
    ["NUMBER_BLOCKED", 403, "ConfigurationError"],
    ["AUTH_FAILURE", 401, "ConfigurationError"],
    ["RATE_LIMITED", 429, "Error"],
  ]) {
    it(`turns ${code} into ${name}`, async () => {
      const headers = status === 429 ? { "Retry-After": "7" } : {};
      const answer = errorBody(code, "Refused.", { field: "phone_number" });
      mockApi({ ...post, status, answer, headers });
      await assert.rejects(run("send-call", input), (error) => {
        assert.equal(error.name, name);
        assert.match(error.message, new RegExp(`${code}: phone_number: Refused.*req_`));
        assert.equal(error.message.includes("Retry after 7"), status === 429);
        return true;
      });
    });
  }
});

describe("create-batch", () => {
  const post = { method: "POST", path: "/v2/batches/create" };
  const input = {
    task: "Remind {{first_name}}.",
    consentAttestation: true,
    guardRails: ["tcpa:opt_out"],
    callObjects: [
      '{"phone_number": "+14155550123", "request_data": {"first_name": "Dana"}}',
      { phone_number: "+14155550124" },
    ],
    windowDays: ["mon"],
    windowStart: "09:00",
    windowEnd: "17:00",
  };

  it("accepts JSON text and objects as people", async () => {
    const requests = mockApi({ ...post, answer: answers.batchCreated });
    await run("create-batch", input);
    assert.deepEqual(requests[0].body, {
      schedule: { windows: [{ days: ["mon"], start: "09:00", end: "17:00" }] },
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
  });

  it("passes a missing consent on and checks its input", async () => {
    const consent = actions["create-batch"].props.consentAttestation;
    assert.equal(consent.optional, undefined);
    assert.equal(consent.default, undefined);
    const answer = errorBody("INVALID_INPUT", "Consent is required.");
    const requests = mockApi({ ...post, status: 400, answer });
    await assert.rejects(run("create-batch", { ...input, consentAttestation: false }), /Consent/);
    assert.equal(requests[0].body.global.consent_attestation, false);
    await assert.rejects(run("create-batch", { ...input, callObjects: ["{oops"] }), /Person 1/);
    await assert.rejects(run("create-batch", { ...input, windowEnd: "" }), /window/);
  });
});

describe("other actions", () => {
  it("send-sms sends a text, as MMS when it has media", async () => {
    const post = { method: "POST", path: "/v1/sms/send", answer: answers.smsSent };
    const requests = mockApi(post, post);
    const input = { userNumber: "+14155550123", agentNumber: "+14155550100", message: "Hi" };
    await run("send-sms", input);
    assert.deepEqual(requests[0].body, {
      user_number: "+14155550123",
      agent_number: "+14155550100",
      agent_message: "Hi",
    });
    await run("send-sms", { ...input, mediaUrls: ["https://acme.test/map.png"] });
    assert.equal(requests[1].body.channel, "mms");
  });

  it("stop-call stops a call", async () => {
    mockApi({ method: "POST", path: `/v1/calls/${callId}/stop`, answer: answers.callStopped });
    assert.equal((await run("stop-call", { callId })).result.call_id, callId);
  });

  it("add-do-not-call-number adds a number, or returns the entry that exists", async () => {
    const post = { method: "POST", path: "/v1/dnc" };
    const props = { phoneNumber: "+14155550123" };
    mockApi({ ...post, status: 201, answer: answers.dncEntry });
    assert.equal((await run("add-do-not-call-number", props)).result.already_listed, false);
    const answer = errorBody("CONFLICT", "Already listed.", {}, false);
    mockApi(
      { ...post, status: 409, answer },
      { path: "/v1/dnc", answer: { data: [answers.dncEntry.data], pagination: {} } },
    );
    const { result } = await run("add-do-not-call-number", props);
    assert.equal(result.already_listed, true);
    assert.equal(result.expires_at, null);
  });

  it("upsert-contact-memory creates a memory and adds to it", async () => {
    const path = `/v1/memory/${answers.memory.data.id}`;
    const post = (at) => ({ method: "POST", path: at, answer: answers.memory });
    const requests = mockApi(
      post("/v1/memory"),
      post(`${path}/facts`),
      post(`${path}/open_items`),
      post(`${path}/summary`),
    );
    await run("upsert-contact-memory", {
      phoneNumber: "+14155550123",
      facts: { preferred_time: "mornings" },
      openItems: ["Send the forms"],
      summary: "Long-time patient.",
      idempotencyKey: "k",
    });
    assert.deepEqual(requests.map(key), ["k:memory", "k:facts", "k:open_items", "k:summary"]);
    await assert.rejects(run("upsert-contact-memory", {}), /Fill in/);
  });

  it("get-call and get-transcript read a call", async () => {
    mockApi(
      { path: `/v1/calls/${callId}`, answer: answers.call },
      { path: `/v1/calls/${callId}/transcript`, answer: answers.transcript },
    );
    assert.equal("transcripts" in (await run("get-call", { callId })).result, false);
    assert.equal((await run("get-transcript", { callId })).result.transcripts.length, 2);
  });

  it("find-calls-by-phone-number pages until the maximum or the end", async () => {
    const page = (id, next_cursor) => ({
      path: "/v1/calls",
      answer: { ...answers.callList([{ ...answers.call, call_id: id }]), next_cursor },
    });
    const requests = mockApi(page("a", "c2"), page("b", null));
    const { result } = await run("find-calls-by-phone-number", { phoneNumber: "+14155550123" });
    assert.deepEqual(
      result.map((call) => call.call_id),
      ["a", "b"],
    );
    assert.deepEqual(requests[1].query, {
      to_number: "+14155550123",
      limit: "99",
      cursor: "c2",
    });
  });
});
