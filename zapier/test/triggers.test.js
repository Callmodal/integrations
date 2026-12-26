"use strict";
const assert = require("node:assert/strict");
const { afterEach, beforeEach, describe, it } = require("node:test");
const { App, appTester, authData, contract, hookBundle, mockApi, nock } = require("./helpers");

const { answers, events, triggers } = contract;
const perform = (key) => App.triggers[key].operation.perform;

beforeEach(() => nock.disableNetConnect());
afterEach(() => {
  assert.deepEqual(nock.pendingMocks(), []);
  nock.cleanAll();
});

/** What each trigger reads back from the API, and a field its record must have. */
const lookups = {
  call_completed: { path: `/v1/calls/${answers.call.call_id}`, answer: answers.call },
  call_analyzed: { path: `/v1/calls/${answers.call.call_id}`, answer: answers.call },
  inbound_call_started: { path: `/v1/calls/${answers.call.call_id}`, answer: answers.inboundCall },
  voicemail_left: { path: `/v1/calls/${answers.call.call_id}`, answer: answers.voicemailCall },
  batch_completed: { path: `/v2/batches/${answers.batch.batch_id}`, answer: answers.batch },
};

describe("instant triggers", () => {
  for (const [key, { event_type: eventType }] of Object.entries(triggers)) {
    it(`${key} subscribes one endpoint to ${eventType} and removes it`, async () => {
      const url = "https://hooks.zapier.test/hooks/standard/1/abc/";
      const requests = mockApi(
        {
          method: "POST",
          path: "/v1/webhooks/endpoints",
          status: 201,
          answer: answers.endpoint(url, [eventType]),
        },
        {
          method: "DELETE",
          path: "/v1/webhooks/endpoints/0193c5d9-5e6f-7a80-9b1c-2d3e4f5a6b7c",
          answer: { data: { deleted: true } },
        },
      );
      const { performSubscribe, performUnsubscribe } = App.triggers[key].operation;
      const subscribeData = await appTester(performSubscribe, { authData, targetUrl: url });
      assert.deepEqual(subscribeData, { id: "0193c5d9-5e6f-7a80-9b1c-2d3e4f5a6b7c" });
      assert.equal(requests[0].body.url, url);
      assert.deepEqual(requests[0].body.event_types, [eventType]);
      await appTester(performUnsubscribe, { authData, subscribeData });
      assert.equal(requests[1].operation, "webhook_endpoint_delete");
    });

    it(`${key} has a sample with the keys its events produce`, async () => {
      const { sample } = App.triggers[key].operation;
      assert.equal(sample.event_type, eventType);
      assert.ok(sample.id);
    });

    it(`${key} ignores test events and other event types`, async () => {
      const event = events[eventType];
      const test = { ...event, data: { test: true, message: "Test event from CallModal." } };
      assert.deepEqual(await appTester(perform(key), hookBundle(test)), []);
      const other = { ...event, type: "billing.low_balance" };
      assert.deepEqual(await appTester(perform(key), hookBundle(other)), []);
    });
  }

  for (const [key, lookup] of Object.entries(lookups)) {
    it(`${key} reads the record from the API when the connection has no secret`, async () => {
      const event = events[triggers[key].event_type];
      mockApi(lookup);
      const [record] = await appTester(perform(key), hookBundle(event, { secret: "" }));
      assert.equal(record.event_id, event.id);
      assert.equal(record.event_type, event.type);
      assert.equal(record.id, event.call_id ?? event.batch_id);
      assert.equal("transcripts" in record, false);
    });
  }

  it("call_completed uses the signed body without another request", async () => {
    const event = events["call.completed"];
    const [record] = await appTester(perform("call_completed"), hookBundle(event));
    assert.equal(record.id, event.data.call_id);
    assert.equal(record.summary, event.data.summary);
    assert.deepEqual(record.transcripts, event.data.transcripts);
    assert.deepEqual(
      Object.keys(record),
      Object.keys(App.triggers.call_completed.operation.sample),
    );
  });

  it("an unsigned call_completed event for an unfinished call is dropped", async () => {
    mockApi({ ...lookups.call_completed, answer: answers.inboundCall });
    const bundle = hookBundle(events["call.completed"], { secret: "" });
    assert.deepEqual(await appTester(perform("call_completed"), bundle), []);
  });

  it("inbound_call_started ignores outbound calls", async () => {
    const event = structuredClone(events["call.started"]);
    event.data.data.direction = "outbound";
    assert.deepEqual(await appTester(perform("inbound_call_started"), hookBundle(event)), []);
  });

  it("voicemail_left ignores a voicemail without a message", async () => {
    const event = structuredClone(events["call.voicemail"]);
    event.data.data.action = "hangup";
    assert.deepEqual(await appTester(perform("voicemail_left"), hookBundle(event)), []);
  });

  it("sms_received finds the announced message, page by page", async () => {
    const { id } = answers.conversation.data;
    const other = { ...answers.messages.data[0], id: "0193b0a4-0000-7b11-8c40-6d2e1f3a9b77" };
    const requests = mockApi(
      { path: `/v1/sms/conversations/${id}`, answer: answers.conversation },
      {
        path: `/v1/sms/conversations/${id}/messages`,
        answer: { data: [other], pagination: { next_cursor: "page-2", has_more: true } },
      },
      { path: `/v1/sms/conversations/${id}/messages`, answer: answers.messages },
    );
    const [record] = await appTester(perform("sms_received"), hookBundle(events["sms.received"]));
    assert.equal(record.body, "Can we move it to Wednesday?");
    assert.equal(record.from, "+14155550123");
    assert.equal(requests[2].query.cursor, "page-2");
    assert.deepEqual(Object.keys(record), Object.keys(App.triggers.sms_received.operation.sample));
  });
});

describe("webhook signatures", () => {
  const event = events["call.completed"];
  const content = JSON.stringify(event);
  const refuse = (headers) =>
    assert.rejects(
      appTester(perform("call_completed"), hookBundle(event, { headers })),
      /WEBHOOK_SIGNATURE_INVALID/,
    );

  it("matches CallModal's documented example", () => {
    const { signatureProblem } = require("../lib/signature");
    const { body, x_cm_signature: header, secret, timestamp } = contract.signatureVector;
    assert.equal(signatureProblem(body, header, secret, timestamp), null);
    assert.match(signatureProblem(`${body} `, header, secret, timestamp) ?? "", /No signature/);
  });

  it("accepts either secret during a rotation", async () => {
    const headers = contract.signedHeaders(content, { secrets: ["whsec_new", contract.SECRET] });
    const records = await appTester(perform("call_completed"), hookBundle(event, { headers }));
    assert.equal(records.length, 1);
  });

  it("refuses a missing, malformed, wrong or old signature", async () => {
    await refuse({});
    await refuse({ "X-CM-Signature": "v1=abc" });
    await refuse(contract.signedHeaders(content, { secrets: ["whsec_other"] }));
    const timestamp = Math.floor(Date.now() / 1000) - 301;
    await refuse(contract.signedHeaders(content, { timestamp }));
  });
});

describe("samples and polling", () => {
  const lists = {
    call_completed: { path: "/v1/calls", answer: answers.callList([answers.call]) },
    call_analyzed: { path: "/v1/calls", answer: answers.callList([answers.call]) },
    inbound_call_started: { path: "/v1/calls", answer: answers.callList([answers.inboundCall]) },
    voicemail_left: {
      path: "/v1/calls",
      answer: answers.callList([answers.voicemailCall, answers.call]),
    },
    sms_received: { path: "/v1/sms/conversations", answer: answers.conversations },
    batch_completed: { path: "/v2/batches/list", answer: answers.batches },
  };
  for (const [key, list] of Object.entries(lists)) {
    it(`${key} lists recent records for the Zap editor`, async () => {
      mockApi(list);
      const records = await appTester(App.triggers[key].operation.performList, { authData });
      assert.equal(records.length, 1);
      assert.ok(records[0].id);
      assert.equal(records[0].event_type, triggers[key].event_type);
    });
  }

  it("polls completed calls", async () => {
    const requests = mockApi({ path: "/v1/calls", answer: answers.callList([answers.call]) });
    const records = await appTester(perform("call_completed_polling"), { authData });
    assert.deepEqual(requests[0].query, { completed: "true", limit: "100" });
    assert.equal(records[0].id, answers.call.call_id);
  });

  it("polls completed batches only", async () => {
    const running = { ...answers.batch, batch_id: "0193c5d4-0000", status: "in_progress" };
    mockApi({
      path: "/v2/batches/list",
      answer: { status: "success", batches: [running, answers.batch], next_cursor: null },
    });
    const records = await appTester(perform("batch_completed_polling"), { authData });
    assert.deepEqual(
      records.map((record) => record.id),
      [answers.batch.batch_id],
    );
  });

  it("fills the dropdowns", async () => {
    mockApi({ path: "/v1/inbound", answer: answers.numbers });
    const numbers = await appTester(perform("number_list"), { authData });
    assert.deepEqual(numbers, [{ id: "+14155550100", name: "Main line (+14155550100)" }]);
  });

  it("pages through pathways with the cursor", async () => {
    const stored = [];
    const z = {
      cursor: { get: async () => "next-1", set: async (value) => stored.push(value) },
      request: async (request) => {
        assert.deepEqual(request.params, { limit: 100, cursor: "next-1" });
        return { status: 200, data: answers.pathways };
      },
    };
    const bundle = { authData, meta: { page: 1 } };
    const rows = await perform("pathway_list")(z, bundle);
    assert.deepEqual(rows, [
      { id: answers.pathways.pathways[0].pathway_id, name: "Renewal reminder" },
    ]);
    assert.deepEqual(stored, [""]);
  });
});
