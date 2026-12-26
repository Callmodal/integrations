import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, it } from "node:test";
import nock from "nock";
import { signatureProblem } from "../common/signature.mjs";
import { contract, deploySource, httpEvent, mockApi } from "./helpers.mjs";

const { answers, events, triggers, SECRET } = contract;
const ENDPOINT = "0193c5d9-5e6f-7a80-9b1c-2d3e4f5a6b7c";
const { call_id: CALL } = answers.call;
const CONVERSATION = answers.conversation.data.id;

const folders = (await readdir(new URL("../sources", import.meta.url), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && entry.name !== "common")
  .map(({ name }) => name);
const sources = Object.fromEntries(
  await Promise.all(
    folders.map(async (name) => [name, (await import(`../sources/${name}/${name}.mjs`)).default]),
  ),
);

const callAnswer = (answer) => ({ path: `/v1/calls/${CALL}`, answer });
const callList = (...calls) => ({ path: "/v1/calls", answer: answers.callList(calls) });
/** Per instant source: its trigger, the requests that load its record, and the list its history comes from. */
const instant = {
  "new-call-completed-instant": ["call_completed", [], callList(answers.call)],
  "new-call-analyzed-instant": [
    "call_analyzed",
    [callAnswer(answers.call)],
    callList(answers.call),
  ],
  "new-inbound-call-started-instant": [
    "inbound_call_started",
    [callAnswer(answers.inboundCall)],
    callList(answers.inboundCall),
  ],
  "new-voicemail-left-instant": [
    "voicemail_left",
    [callAnswer(answers.voicemailCall)],
    callList(answers.voicemailCall, answers.call),
  ],
  "new-sms-received-instant": [
    "sms_received",
    [
      { path: `/v1/sms/conversations/${CONVERSATION}`, answer: answers.conversation },
      { path: `/v1/sms/conversations/${CONVERSATION}/messages`, answer: answers.messages },
    ],
    { path: "/v1/sms/conversations", answer: answers.conversations },
  ],
  "new-batch-completed-instant": [
    "batch_completed",
    [{ path: `/v2/batches/${answers.batch.batch_id}`, answer: answers.batch }],
    { path: "/v2/batches/list", answer: answers.batches },
  ],
};

beforeEach(() => nock.disableNetConnect());
afterEach(() => {
  assert.deepEqual(nock.pendingMocks(), []);
  nock.cleanAll();
});

describe("definitions", () => {
  it("covers every shared trigger", () => {
    const covered = Object.values(instant).map(([trigger]) => trigger);
    assert.deepEqual(covered.sort(), Object.keys(triggers).sort());
  });

  for (const [name, source] of Object.entries(sources)) {
    it(`${name} follows the registry's naming`, () => {
      assert.equal(source.key, `callmodal-${name}`);
      assert.equal(source.type, "source");
      assert.equal(source.dedupe, "unique");
      assert.match(source.name, name.endsWith("-instant") ? /^New .*\(Instant\)$/ : /^New /);
    });
  }
});

describe("instant sources", () => {
  for (const [name, [trigger, lookup, list]] of Object.entries(instant)) {
    const eventType = triggers[trigger].event_type;

    it(`${name} creates its endpoint and removes it`, async () => {
      const source = deploySource(sources[name]);
      const requests = mockApi(
        {
          method: "POST",
          path: "/v1/webhooks/endpoints",
          status: 201,
          answer: answers.endpoint("https://eo1.m.pipedream.test", [eventType]),
        },
        { method: "DELETE", path: `/v1/webhooks/endpoints/${ENDPOINT}`, status: 404 },
      );
      await source.hook("activate");
      assert.deepEqual(requests[0].body, {
        url: "https://eo1.m.pipedream.test",
        description: "Pipedream source",
        event_types: [eventType],
      });
      assert.equal(source.store.get("endpointId"), ENDPOINT);
      await source.hook("deactivate");
      assert.equal(source.store.get("endpointId"), null);
    });

    it(`${name} emits what its sample shows`, async () => {
      const source = deploySource(sources[name]);
      mockApi(...lookup);
      await source.run(httpEvent(events[eventType]));
      assert.equal(source.responses[0].status, 200);
      assert.equal(source.emitted.length, 1);
      const [{ record, meta }] = source.emitted;
      assert.deepEqual(record, sources[name].sampleEmit);
      assert.ok(meta.id && meta.summary && meta.ts);
    });

    it(`${name} emits past records under the ids their events would have`, async () => {
      const source = deploySource(sources[name]);
      mockApi(list);
      await source.hook("deploy");
      assert.equal(source.emitted.length, 1);
      mockApi(...lookup);
      await source.run(httpEvent(events[eventType]));
      assert.equal(source.emitted[1].meta.id, source.emitted[0].meta.id);
    });

    it(`${name} ignores test events and other event types`, async () => {
      const source = deploySource(sources[name]);
      await source.run(httpEvent({ ...events[eventType], data: { test: true } }));
      await source.run(httpEvent({ ...events[eventType], type: "billing.low_balance" }));
      assert.deepEqual(source.emitted, []);
      assert.deepEqual(
        source.responses.map(({ status }) => status),
        [200, 200],
      );
    });
  }

  it("reads the call from the API when the account has no secret", async () => {
    const source = deploySource(sources["new-call-completed-instant"], { secret: "" });
    mockApi(callAnswer(answers.call));
    await source.run(httpEvent(events["call.completed"], {}));
    assert.equal("transcripts" in source.emitted[0].record, false);
    mockApi(callAnswer(answers.inboundCall));
    await source.run(httpEvent(events["call.completed"], {}));
    assert.equal(source.emitted.length, 1);
  });

  it("skips outbound starts and voicemails without a message", async () => {
    const outbound = structuredClone(events["call.started"]);
    outbound.data.data.direction = "outbound";
    const started = deploySource(sources["new-inbound-call-started-instant"]);
    await started.run(httpEvent(outbound));
    const hangup = structuredClone(events["call.voicemail"]);
    hangup.data.data.action = "hangup";
    const voicemail = deploySource(sources["new-voicemail-left-instant"]);
    await voicemail.run(httpEvent(hangup));
    assert.deepEqual([...started.emitted, ...voicemail.emitted], []);
  });

  it("answers 500 when the lookup fails, so that CallModal delivers again", async () => {
    const source = deploySource(sources["new-call-analyzed-instant"]);
    const answer = contract.errorBody("NOT_FOUND", "Not found.");
    mockApi({ path: `/v1/calls/${CALL}`, status: 404, answer });
    await assert.rejects(source.run(httpEvent(events["call.analysis_ready"])), /NOT_FOUND/);
    assert.equal(source.responses[0].status, 500);
  });
});

describe("signatures", () => {
  const event = events["call.completed"];
  const body = JSON.stringify(event);

  it("matches CallModal's documented example", () => {
    const { signatureVector: vector } = contract;
    const check = (raw) =>
      signatureProblem(raw, vector.x_cm_signature, vector.secret, vector.timestamp);
    assert.equal(check(vector.body), null);
    assert.match(check(`${vector.body} `) ?? "", /No signature/);
  });

  it("accepts either secret during a rotation and answers 401 to anything else", async () => {
    const source = deploySource(sources["new-call-completed-instant"]);
    const rotated = contract.signedHeaders(body, { secrets: ["whsec_new", SECRET] });
    await source.run(httpEvent(event, rotated));
    assert.equal(source.emitted.length, 1);
    const old = Math.floor(Date.now() / 1000) - 301;
    const refused = [
      {},
      { "X-CM-Signature": "v1=abc" },
      contract.signedHeaders(body, { secrets: ["whsec_other"] }),
      contract.signedHeaders(body, { timestamp: old }),
    ];
    for (const headers of refused) {
      await assert.rejects(source.run(httpEvent(event, headers)));
      assert.equal(source.responses.at(-1).status, 401);
    }
    assert.equal(source.emitted.length, 1);
  });
});

describe("polling sources", () => {
  it("emits each completed call once", async () => {
    const source = deploySource(sources["new-completed-call"]);
    const next = { ...answers.call, call_id: "next" };
    const requests = mockApi(callList(answers.call), callList(next, answers.call));
    await source.run();
    await source.run();
    assert.deepEqual(
      source.emitted.map(({ meta }) => meta.id),
      [CALL, "next"],
    );
    assert.deepEqual(source.emitted[0].record, sources["new-completed-call"].sampleEmit);
    assert.deepEqual(requests[0].query, { completed: "true", limit: "100" });
  });

  it("limits the history of the first run", async () => {
    const source = deploySource(sources["new-completed-call"]);
    const calls = Array.from({ length: 30 }, (_, i) => ({ ...answers.call, call_id: `c${i}` }));
    mockApi(callList(...calls), callList(...calls));
    await source.run();
    assert.equal(source.emitted.length, 10);
    assert.equal(source.emitted.at(-1).meta.id, "c0");
    await source.run();
    assert.equal(source.emitted.length, 10);
  });

  it("emits completed batches only", async () => {
    const source = deploySource(sources["new-completed-batch"]);
    const running = { ...answers.batch, batch_id: "running", status: "in_progress" };
    const batches = [running, answers.batch];
    mockApi({ path: "/v2/batches/list", answer: { batches, next_cursor: null } });
    await source.run();
    assert.deepEqual(
      source.emitted.map(({ record }) => record),
      [sources["new-completed-batch"].sampleEmit],
    );
  });
});
