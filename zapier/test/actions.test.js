"use strict";
const assert = require("node:assert/strict");
const { afterEach, beforeEach, describe, it } = require("node:test");
const { App, appTester, authData, contract, mockApi, nock } = require("./helpers");

const { answers, errorBody } = contract;
const create = (key, inputData) =>
  appTester(App.creates[key].operation.perform, { authData, inputData });
const search = (key, inputData) =>
  appTester(App.searches[key].operation.perform, { authData, inputData });

beforeEach(() => nock.disableNetConnect());
afterEach(() => {
  assert.deepEqual(nock.pendingMocks(), []);
  nock.cleanAll();
});

describe("authentication", () => {
  it("names the organization of the key", async () => {
    mockApi({ path: "/v1/me", answer: answers.me });
    const result = await appTester(App.authentication.test, { authData });
    assert.equal(result.org_name, "Acme Dental");
  });

  it("asks for a new key on 401", async () => {
    mockApi({
      path: "/v1/me",
      status: 401,
      answer: errorBody("AUTH_FAILURE", "Invalid API key.", {}, false),
    });
    await assert.rejects(appTester(App.authentication.test, { authData }), {
      name: "ExpiredAuthError",
    });
  });
});

describe("send call", () => {
  const input = { phone_number: "+14155550123", task: "Remind {{first_name}} of the cleaning." };

  it("sends the fields, the guard rails and the idempotency key", async () => {
    const requests = mockApi({ method: "POST", path: "/v1/calls", answer: answers.callSent });
    const result = await create("send_call", {
      ...input,
      record: true,
      guard_rails: ["tcpa:ai_disclosure", "tcpa:recording_disclosure"],
      voicemail_action: "leave_message",
      voicemail_message: "Please call us back.",
      request_data: { first_name: "Dana" },
      metadata: { crm_id: "A-1042" },
      first_sentence: "",
      idempotency_key: "row-17",
    });
    assert.equal(result.id, answers.call.call_id);
    assert.deepEqual(requests[0].body, {
      phone_number: "+14155550123",
      task: "Remind {{first_name}} of the cleaning.",
      record: true,
      guard_rails: [{ type: "tcpa:ai_disclosure" }, { type: "tcpa:recording_disclosure" }],
      voicemail: { action: "leave_message", message: "Please call us back." },
      request_data: { first_name: "Dana" },
      metadata: { crm_id: "A-1042" },
    });
    assert.equal(requests[0].headers["idempotency-key"], "row-17");
  });

  it("sends a numeric pathway version as a number", async () => {
    const requests = mockApi({ method: "POST", path: "/v1/calls", answer: answers.callSent });
    await create("send_call", {
      phone_number: "+14155550123",
      pathway_id: "0193c5dc-8192-7db3-8e4f-5a6b7c8d9e0f",
      pathway_version: "4",
    });
    assert.equal(requests[0].body.pathway_version, 4);
  });

  it("needs exactly one runner", async () => {
    await assert.rejects(create("send_call", { phone_number: "+14155550123" }), /RUNNER_CONFLICT/);
    await assert.rejects(create("send_call", { ...input, agent_id: "a" }), /RUNNER_CONFLICT/);
  });

  it("repeats a lost request with the same key", async () => {
    const requests = mockApi(
      {
        method: "POST",
        path: "/v1/calls",
        status: 503,
        answer: errorBody("SERVICE_UNAVAILABLE", "The call could not be started. Please retry."),
      },
      { method: "POST", path: "/v1/calls", answer: answers.callSent },
    );
    await create("send_call", input);
    const keys = requests.map((request) => request.headers["idempotency-key"]);
    assert.match(String(keys[0]), /^zapier-/);
    assert.equal(keys[0], keys[1]);
  });

  const failures = [
    ["NUMBER_BLOCKED", 403, "HaltedError"],
    ["OUTSIDE_CALLING_HOURS", 400, "HaltedError"],
    ["DESTINATION_FREQUENCY_CAP", 429, "HaltedError"],
    ["RATE_LIMITED", 429, "ThrottledError"],
    ["SAME_NUMBER_TOO_SOON", 429, "ThrottledError"],
    ["INVALID_INPUT", 400, "AppError"],
    ["INSUFFICIENT_CREDITS", 402, "AppError"],
  ];
  for (const [code, status, name] of failures) {
    it(`turns ${code} into ${name}`, async () => {
      mockApi({
        method: "POST",
        path: "/v1/calls",
        status,
        answer: errorBody(code, "Refused.", { field: "phone_number" }),
        headers: code === "RATE_LIMITED" ? { "Retry-After": "7" } : {},
      });
      await assert.rejects(create("send_call", input), (error) => {
        assert.equal(error.name, name);
        assert.match(error.message, new RegExp(code));
        assert.match(error.message, /phone_number: Refused/);
        if (code === "RATE_LIMITED") {
          assert.equal(JSON.parse(error.message).delay, 7);
        }
        return true;
      });
    });
  }
});

describe("create batch", () => {
  const input = {
    consent_attestation: true,
    label: "December renewals",
    task: "Remind {{first_name}}.",
    guard_rails: ["tcpa:ai_disclosure"],
    call_objects: [
      { phone_number: "+14155550123", row_variables: '{"first_name": "Dana"}' },
      { phone_number: "+14155550124", external_id: "crm-2" },
    ],
    window_days: ["mon", "tue"],
    window_start: "09:00",
    window_end: "17:00",
    respect_holidays: true,
  };

  it("builds the batch from rows and passes the attestation on", async () => {
    const requests = mockApi({
      method: "POST",
      path: "/v2/batches/create",
      answer: answers.batchCreated,
    });
    const result = await create("create_batch", input);
    assert.equal(result.id, answers.batch.batch_id);
    assert.deepEqual(requests[0].body, {
      label: "December renewals",
      schedule: {
        windows: [{ days: ["mon", "tue"], start: "09:00", end: "17:00" }],
        respect_holidays: true,
      },
      global: {
        task: "Remind {{first_name}}.",
        guard_rails: [{ type: "tcpa:ai_disclosure" }],
        consent_attestation: true,
      },
      call_objects: [
        { phone_number: "+14155550123", request_data: { first_name: "Dana" } },
        { phone_number: "+14155550124", external_id: "crm-2" },
      ],
    });
  });

  it("never turns a missing consent into a given one", async () => {
    const requests = mockApi({
      method: "POST",
      path: "/v2/batches/create",
      status: 400,
      answer: errorBody("INVALID_INPUT", "Consent is required.", {
        field: "global.consent_attestation",
      }),
    });
    await assert.rejects(
      create("create_batch", { ...input, consent_attestation: false }),
      /global.consent_attestation: Consent is required/,
    );
    assert.equal(requests[0].body.global.consent_attestation, false);
  });

  it("refuses broken row variables and half a window", async () => {
    const call_objects = [{ phone_number: "+14155550123", row_variables: "{oops" }];
    await assert.rejects(create("create_batch", { ...input, call_objects }), /Row 1/);
    await assert.rejects(create("create_batch", { ...input, window_end: "" }), /window/);
  });
});

describe("other actions", () => {
  it("sends a text, as MMS when it has media", async () => {
    const requests = mockApi(
      { method: "POST", path: "/v1/sms/send", answer: answers.smsSent },
      { method: "POST", path: "/v1/sms/send", answer: answers.smsSent },
    );
    const input = {
      user_number: "+14155550123",
      agent_number: "+14155550100",
      agent_message: "Your cleaning is booked.",
    };
    const result = await create("send_sms", input);
    assert.equal(result.id, answers.smsSent.data.message_id);
    assert.deepEqual(requests[0].body, input);
    await create("send_sms", { ...input, media_urls: ["https://acme.test/map.png"] });
    assert.equal(requests[1].body.channel, "mms");
  });

  it("stops a call", async () => {
    const { call_id } = answers.call;
    mockApi({ method: "POST", path: `/v1/calls/${call_id}/stop`, answer: answers.callStopped });
    assert.equal((await create("stop_call", { call_id })).id, call_id);
  });

  it("adds a number to the do-not-call list", async () => {
    mockApi({ method: "POST", path: "/v1/dnc", status: 201, answer: answers.dncEntry });
    const result = await create("add_to_dnc", { phone_number: "+14155550123" });
    assert.equal(result.already_listed, false);
  });

  it("returns the existing entry of a listed number", async () => {
    const entry = { ...answers.dncEntry.data, expires_at: "2027-12-31T00:00:00Z" };
    const requests = mockApi(
      {
        method: "POST",
        path: "/v1/dnc",
        status: 409,
        answer: errorBody("CONFLICT", "This number is already on the DNC list.", {}, false),
      },
      {
        path: "/v1/dnc",
        answer: { data: [entry], pagination: { next_cursor: null, has_more: false } },
      },
    );
    const result = await create("add_to_dnc", { phone_number: "+14155550123" });
    assert.equal(result.already_listed, true);
    assert.equal(result.expires_at, "2027-12-31T00:00:00Z");
    assert.equal(requests[1].query.phone, "+14155550123");
  });

  it("creates a memory and adds facts, open items and a summary", async () => {
    const path = `/v1/memory/${answers.memory.data.id}`;
    const requests = mockApi(
      { method: "POST", path: "/v1/memory", answer: answers.memory },
      { method: "POST", path: `${path}/facts`, answer: answers.memory },
      { method: "POST", path: `${path}/open_items`, answer: answers.memory },
      { method: "POST", path: `${path}/summary`, answer: answers.memory },
    );
    await create("upsert_memory", {
      phone_number: "+14155550123",
      name: "Jordan Lee",
      facts: { preferred_time: "mornings" },
      open_items: ["Send the forms"],
      summary: "Long-time patient.",
      idempotency_key: "lead-9",
    });
    assert.deepEqual(requests[1].body, { set: { preferred_time: "mornings" } });
    assert.deepEqual(requests[2].body, { add: [{ text: "Send the forms" }] });
    const keys = requests.map((request) => request.headers["idempotency-key"]);
    assert.deepEqual(keys, [
      "lead-9:memory",
      "lead-9:facts",
      "lead-9:open_items",
      "lead-9:summary",
    ]);
  });

  it("needs an identifier for a memory", async () => {
    await assert.rejects(create("upsert_memory", { name: "Jordan" }), /INVALID_INPUT/);
  });
});

describe("searches", () => {
  const { call_id } = answers.call;
  const missing = { status: 404, answer: errorBody("NOT_FOUND", "Not found.") };

  it("finds a call by id", async () => {
    mockApi({ path: `/v1/calls/${call_id}`, answer: answers.call });
    const [call] = await search("get_call", { call_id });
    assert.equal(call.id, call_id);
    assert.equal("transcripts" in call, false);
    mockApi({ path: "/v1/calls/none", ...missing });
    assert.deepEqual(await search("get_call", { call_id: "none" }), []);
  });

  it("finds calls to or from a number, newest first and once each", async () => {
    const older = { ...answers.call, call_id: "older", created_at: "2026-10-01T00:00:00Z" };
    const requests = mockApi(
      { path: "/v1/calls", answer: answers.callList([answers.call]) },
      { path: "/v1/calls", answer: answers.callList([older, answers.call]) },
    );
    const calls = await search("find_calls_by_phone", { phone_number: "+14155550123" });
    assert.deepEqual(
      calls.map((call) => call.id),
      [call_id, "older"],
    );
    assert.deepEqual(requests.map((request) => Object.keys(request.query)[0]).sort(), [
      "from_number",
      "to_number",
    ]);
  });

  it("gets a transcript", async () => {
    mockApi({ path: `/v1/calls/${call_id}/transcript`, answer: answers.transcript });
    const [transcript] = await search("get_transcript", { call_id });
    assert.equal(transcript.transcripts.length, 2);
    mockApi({ path: "/v1/calls/none/transcript", ...missing });
    assert.deepEqual(await search("get_transcript", { call_id: "none" }), []);
  });
});

describe("definition", () => {
  it("ships the shared sample events unchanged", () => {
    assert.deepEqual(require("../lib/sample-events.json"), contract.events);
  });

  it("says who is responsible for consent wherever it contacts people", () => {
    for (const key of ["send_call", "create_batch", "send_sms"]) {
      const text = JSON.stringify(App.creates[key].operation.inputFields);
      assert.match(text, /You are responsible for consent/);
    }
  });
});
