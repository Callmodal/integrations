import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
import { base, component, contract, execute, MakeError, project, readFile } from "./app.mjs";
import { render } from "./iml.mjs";

const { answers, errorBody, events, triggers } = contract;
const { call_id: callId } = answers.call;
const modules = Object.keys(project.components.module);
const run = (name, parameters, ...list) =>
  execute(component("module", name).code.communication, { parameters, answers: list });
const values = (object) => Object.entries(object).map(([key, value]) => ({ key, value }));
const ENDPOINT = "0193c5d9-5e6f-7a80-9b1c-2d3e4f5a6b7c";

/** Shared trigger → webhook, module and the answer of its lookup. */
const INSTANT = {
  call_completed: ["callCompleted", "watchCompletedCalls", answers.call],
  call_analyzed: ["callAnalyzed", "watchAnalyzedCalls", answers.call],
  inbound_call_started: ["inboundCallStarted", "watchInboundCalls", answers.inboundCall],
  voicemail_left: ["voicemailLeft", "watchVoicemails", answers.voicemailCall],
  sms_received: ["smsReceived", "watchIncomingTexts", answers.conversation],
  batch_completed: ["batchCompleted", "watchCompletedBatches", answers.batch],
};

/** The names of all parameters, nested ones included. */
function names(parameters) {
  return [parameters].flat().flatMap((parameter) => {
    const options = Array.isArray(parameter.options) ? parameter.options : [];
    const nested = options.flatMap((option) => names(option.nested ?? []));
    return [...(parameter.type === "banner" ? [] : [parameter.name]), ...nested];
  });
}

describe("project", () => {
  it("lists files that exist, and every module in a group", () => {
    for (const components of Object.values(project.components)) {
      for (const { codeFiles } of Object.values(components)) {
        for (const path of Object.values(codeFiles)) {
          assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
        }
      }
    }
    const grouped = readFile(project.generalCodeFiles.groups).flatMap((group) => group.modules);
    assert.deepEqual(grouped.sort(), [...modules].sort());
  });

  it("links every trigger to its webhook and every other module to the connection", () => {
    assert.deepEqual(Object.keys(INSTANT).sort(), Object.keys(triggers).sort());
    for (const name of modules) {
      const { metadata } = component("module", name);
      if (metadata.moduleType === "instant_trigger") {
        assert.ok(project.components.webhook[metadata.webhook], name);
      } else {
        assert.ok(project.components.connection[metadata.connection], name);
      }
    }
  });

  it("hides the API key in logs", () => {
    const connection = component("connection", "callmodal").code;
    assert.equal(connection.params[0].type, "password");
    const hooks = Object.keys(project.components.webhook).flatMap((name) => {
      const { attach, detach } = component("webhook", name).code;
      return [attach, detach];
    });
    for (const spec of [base, connection.communication, ...hooks]) {
      assert.deepEqual(spec.log.sanitize, ["request.headers.authorization"]);
    }
  });

  it("sends only parameters that its form has", () => {
    for (const name of [
      "sendCall",
      "createBatch",
      "sendSms",
      "addDoNotCallNumber",
      "upsertContactMemory",
    ]) {
      const { communication, mappableParams } = component("module", name).code;
      const used = JSON.stringify(communication).matchAll(/pick\(parameters, ([^)]*)\)/g);
      const picked = [...used].flatMap(([, list]) =>
        list.split(", ").map((key) => key.slice(1, -1)),
      );
      const offered = names(mappableParams);
      for (const key of picked) {
        assert.ok(offered.includes(key), `${name}: ${key}`);
      }
    }
  });

  it("says who is responsible for consent wherever it contacts people", () => {
    for (const name of ["sendCall", "createBatch", "sendSms", "makeApiCall"]) {
      const [banner] = component("module", name).code.mappableParams;
      assert.equal(banner.type, "banner");
      assert.match(banner.text, /You are responsible for consent/);
    }
  });
});

describe("connection", () => {
  const { communication } = component("connection", "callmodal").code;
  const parameters = { apiKey: contract.API_KEY };

  it("is tested with GET /v1/me and named after the organization", () => {
    const options = { parameters, answers: [{ answer: answers.me }], inherit: false };
    const { result, requests } = execute(communication, options);
    assert.equal(requests[0].operation, "me_get");
    assert.equal(result.value, "Acme Dental (cm_test_conn)");
  });

  it("refuses a wrong key", () => {
    const answer = errorBody("AUTH_FAILURE", "Invalid API key.", {}, false);
    const options = { parameters, answers: [{ status: 401, answer }], inherit: false };
    assert.throws(() => execute(communication, options), { type: "InvalidAccessTokenError" });
  });
});

describe("instant triggers", () => {
  for (const [trigger, [hook, moduleName, answer]] of Object.entries(INSTANT)) {
    const event = events[triggers[trigger].event_type];
    const webhook = component("webhook", hook).code;
    const accepts = (body) => Boolean(render(webhook.communication.condition, { body }));

    it(`${moduleName} registers its webhook and removes it`, () => {
      assert.equal(component("module", moduleName).metadata.webhook, hook);
      const url = "https://hook.make.test/abc";
      const created = { status: 201, answer: answers.endpoint(url, [event.type]) };
      const attach = execute(webhook.attach, {
        webhook: { url },
        answers: [created],
        inherit: false,
      });
      assert.equal(attach.requests[0].body.url, url);
      assert.deepEqual(attach.requests[0].body.event_types, [event.type]);
      assert.deepEqual(attach.result, { externalHookId: ENDPOINT });
      const detach = execute(webhook.detach, {
        webhook: attach.result,
        answers: [{ answer: { data: { deleted: true } } }],
        inherit: false,
      });
      assert.equal(detach.requests[0].path, `/v1/webhooks/endpoints/${ENDPOINT}`);
    });

    it(`${moduleName} reads the record from the API and outputs what its sample shows`, () => {
      assert.equal(accepts(event), true);
      assert.equal(accepts({ ...event, type: "billing.low_balance" }), false);
      assert.equal(accepts({ ...event, data: { ...event.data, test: true } }), false);
      const payload = render(webhook.communication.output, { body: event });
      const { communication, samples, interface: fields } = component("module", moduleName).code;
      const { result } = execute(communication, { payload, answers: [{ answer }] });
      assert.deepEqual(JSON.parse(JSON.stringify(result)), samples);
      assert.deepEqual(Object.keys(result), names(fields));
      assert.equal(JSON.stringify(result).includes("concatenated_transcript"), false);
    });
  }

  it("ignores outbound starts and voicemails without a message", () => {
    const outbound = structuredClone(events["call.started"]);
    outbound.data.data.direction = "outbound";
    const hangup = structuredClone(events["call.voicemail"]);
    hangup.data.data.action = "hangup";
    for (const [hook, body] of [
      ["inboundCallStarted", outbound],
      ["voicemailLeft", hangup],
    ]) {
      const { condition } = component("webhook", hook).code.communication;
      assert.equal(Boolean(render(condition, { body })), false);
    }
  });

  it("says when a newer text hides the announced one", () => {
    const { communication } = component("module", "watchIncomingTexts").code;
    const newer = structuredClone(answers.conversation);
    newer.data.last_message.id = "newer";
    const payload = events["sms.received"];
    const { result } = execute(communication, { payload, answers: [{ answer: newer }] });
    assert.equal(result.body_available, false);
    assert.equal(result.body, "");
  });
});

describe("scheduled triggers", () => {
  it("reads completed calls and orders them by when they ended", () => {
    const answer = answers.callList([answers.call]);
    const { result, requests } = run("pollCompletedCalls", { limit: 10 }, { answer });
    assert.deepEqual(requests[0].query, { completed: true, limit: 100 });
    assert.equal(result[0].trigger.id, callId);
    assert.equal(result[0].trigger.date, answers.call.end_at);
    const { epoch } = component("module", "pollCompletedCalls").code;
    const start = execute(epoch, { answers: [{ answer }] }).result;
    assert.deepEqual(Object.keys(start[0].output), ["label", "date"]);
  });

  it("reads completed batches only", () => {
    const running = { ...answers.batch, batch_id: "running", status: "in_progress" };
    const answer = { batches: [running, answers.batch], next_cursor: null };
    const { result } = run("pollCompletedBatches", { limit: 10 }, { answer });
    assert.deepEqual(
      result.map(({ trigger }) => trigger.id),
      [answers.batch.batch_id],
    );
    const { epoch } = component("module", "pollCompletedBatches").code;
    assert.equal(execute(epoch, { answers: [{ answer }] }).result.length, 1);
  });
});

describe("actions", () => {
  const idempotency = (request) => request.headers["idempotency-key"];

  it("sendCall sends the call with its compliance fields", () => {
    const { result, requests } = run(
      "sendCall",
      {
        phone_number: "+14155550123",
        runner: "task",
        task: "Remind {{first_name}}.",
        record: true,
        guard_rails: [{ type: "tcpa:ai_disclosure" }],
        voicemail: { action: "leave_message", message: "Please call us back." },
        request_data: values({ first_name: "Dana" }),
        analysis_schema: values({ demo_booked: "boolean" }),
        idempotency_key: "row-17",
      },
      { answer: answers.callSent },
    );
    assert.deepEqual(requests[0].body, {
      phone_number: "+14155550123",
      task: "Remind {{first_name}}.",
      record: true,
      guard_rails: [{ type: "tcpa:ai_disclosure" }],
      voicemail: { action: "leave_message", message: "Please call us back." },
      request_data: { first_name: "Dana" },
      analysis_schema: { demo_booked: "boolean" },
    });
    assert.equal(idempotency(requests[0]), "row-17");
    assert.equal(result.call_id, callId);
  });

  it("makes an idempotency key when the user gives none", () => {
    const { requests } = run(
      "sendCall",
      { phone_number: "+14155550123", runner: "agent", agent_id: "a" },
      { answer: answers.callSent },
    );
    assert.match(idempotency(requests[0]), /^make-[0-9a-f]{64}$/);
    assert.deepEqual(requests[0].body, { phone_number: "+14155550123", agent_id: "a" });
  });

  it("createBatch passes rows, schedule and the attestation on as given", () => {
    const parameters = {
      consent_attestation: true,
      runner: "task",
      task: "Remind {{first_name}}.",
      guard_rails: [{ type: "tcpa:opt_out" }],
      call_objects: [
        { phone_number: "+14155550123", request_data: { first_name: "Dana" } },
        { phone_number: "+14155550124" },
      ],
      schedule: { windows: [{ days: ["mon"], start: "09:00", end: "17:00" }] },
    };
    const first = run("createBatch", parameters, { answer: answers.batchCreated });
    assert.deepEqual(first.requests[0].body, {
      call_objects: parameters.call_objects,
      schedule: parameters.schedule,
      global: {
        task: "Remind {{first_name}}.",
        guard_rails: [{ type: "tcpa:opt_out" }],
        consent_attestation: true,
      },
    });
    const refusal = { status: 400, answer: errorBody("INVALID_INPUT", "Consent is required.") };
    const declined = { ...parameters, consent_attestation: false };
    assert.throws(() => run("createBatch", declined, refusal), /Consent is required/);
    const { mappableParams } = component("module", "createBatch").code;
    const consent = mappableParams.find(({ name }) => name === "consent_attestation");
    assert.equal(consent.required, true);
    assert.equal("default" in consent, false);
  });

  it("sendSms sends a text, as MMS when it has media", () => {
    const text = { user_number: "+14155550123", agent_number: "+14155550100", agent_message: "Hi" };
    const sms = run("sendSms", text, { answer: answers.smsSent });
    assert.deepEqual(sms.requests[0].body, { ...text, channel: "sms" });
    assert.equal(sms.result.status, "queued");
    const media = { ...text, media_urls: ["https://acme.test/map.png"] };
    assert.equal(
      run("sendSms", media, { answer: answers.smsSent }).requests[0].body.channel,
      "mms",
    );
  });

  it("stopCall, getCall and getTranscript address one call", () => {
    const input = { call_id: callId };
    assert.equal(run("stopCall", input, { answer: answers.callStopped }).result.call_id, callId);
    assert.equal("transcripts" in run("getCall", input, { answer: answers.call }).result, false);
    const transcript = run("getTranscript", input, { answer: answers.transcript }).result;
    assert.equal(transcript.transcripts.length, 2);
  });

  it("addDoNotCallNumber adds a number and reports a listed one as a duplicate", () => {
    const input = { phone_number: "+14155550123", reason: "Asked" };
    const added = run("addDoNotCallNumber", input, { status: 201, answer: answers.dncEntry });
    assert.deepEqual(added.requests[0].body, input);
    const listed = { status: 409, answer: errorBody("CONFLICT", "Already listed.", {}, false) };
    assert.throws(() => run("addDoNotCallNumber", input, listed), { type: "DuplicateDataError" });
  });

  it("upsertContactMemory makes only the requests it needs and returns the final memory", () => {
    const answer = { answer: answers.memory };
    const input = {
      phone_number: "+14155550123",
      facts: values({ preferred_time: "mornings" }),
      open_items: [{ text: "Send the forms" }],
      summary: "Patient.",
      idempotency_key: "k",
    };
    const all = run("upsertContactMemory", input, answer, answer, answer, answer, answer);
    assert.deepEqual(
      all.requests.map((request) => request.operation),
      ["memory_create", "memory_facts", "memory_open_items", "memory_summary", "memory_get"],
    );
    assert.equal(idempotency(all.requests[1]), "k:facts");
    assert.equal(all.result.id, answers.memory.data.id);
    const short = run("upsertContactMemory", { phone_number: "+14155550123" }, answer, answer);
    assert.equal(short.left, 0);
  });

  it("searchCalls pages until the limit or the end", () => {
    const page = (id, next_cursor) => ({
      answer: { ...answers.callList([{ ...answers.call, call_id: id }]), next_cursor },
    });
    const input = { side: "to", to_number: "+14155550123" };
    const all = run("searchCalls", input, page("a", "c2"), page("b", null));
    assert.deepEqual(
      all.result.map(({ output }) => output.call_id),
      ["a", "b"],
    );
    assert.deepEqual(all.requests[1].query, {
      to_number: "+14155550123",
      limit: 100,
      cursor: "c2",
    });
    assert.equal(run("searchCalls", { ...input, limit: 1 }, page("a", "c2")).result.length, 1);
  });

  it("makeApiCall passes the request on", () => {
    const input = {
      url: "v1/calls",
      method: "GET",
      headers: [],
      qs: values({ limit: "1" }),
    };
    const { result, requests } = run("makeApiCall", input, { answer: { calls: [] } });
    assert.deepEqual(requests[0].query, { limit: "1" });
    assert.equal(result.statusCode, 200);
  });

  it("fills the pathway and number lists", () => {
    const rpc = (name, answer) =>
      execute(component("rpc", name).code.communication, { answers: [{ answer }] }).result;
    assert.equal(rpc("listPathways", answers.pathways)[0].output.label, "Renewal reminder");
    assert.deepEqual(rpc("listNumbers", answers.numbers)[0].output, {
      label: "Main line (+14155550100)",
      value: "+14155550100",
    });
  });
});

describe("errors", () => {
  for (const [code, status, type] of [
    ["NUMBER_BLOCKED", 403, "DataError"],
    ["FORBIDDEN", 403, "RuntimeError"],
    ["INVALID_INPUT", 400, "DataError"],
    ["AUTH_FAILURE", 401, "InvalidAccessTokenError"],
    ["INSUFFICIENT_CREDITS", 402, "RuntimeError"],
    ["RATE_LIMITED", 429, "RateLimitError"],
    ["DESTINATION_FREQUENCY_CAP", 429, "DataError"],
    ["SERVICE_UNAVAILABLE", 503, "ConnectionError"],
  ]) {
    it(`turns ${code} into ${type}`, () => {
      const answer = errorBody(code, "Refused.");
      assert.throws(
        () => run("getCall", { call_id: callId }, { status, answer }),
        (error) => {
          assert.ok(error instanceof MakeError);
          assert.equal(error.type, type);
          assert.match(
            error.message,
            new RegExp(`\\[${status}\\] ${code}: Refused\\. \\(request req_`),
          );
          return true;
        },
      );
    });
  }
});
