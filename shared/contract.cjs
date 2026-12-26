"use strict";
/**
 * Test support shared by the connectors: sample events, sample API answers, webhook signing, and a check of each
 * mocked request against operations.json (which validate_operations.py checks against the OpenAPI document).
 * Test-only: no connector ships or imports this file at run time.
 */
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { operations, triggers } = require("./operations.json");
const events = require("./fixtures/events.json");
const signatureVector = require("./fixtures/signature.json");

const API_KEY = "cm_test_connectorfixture0000000000000000";
const SECRET = "whsec_test";
const BASE_URL = "https://api.callmodal.com";

const PATTERNS = Object.entries(operations).map(([id, operation]) => ({
  id,
  operation,
  pattern: new RegExp(`^${operation.path.replace(/\{[^}]+\}/g, "[^/]+")}$`),
}));

function onlyKeys(value, allowed, where) {
  for (const key of Object.keys(value)) {
    assert.ok(allowed.includes(key), `${where}: '${key}' is not in operations.json`);
  }
}

/**
 * Fail unless the request is one operations.json declares; returns the operation id.
 * @param {{method: string, path: string, query?: object, body?: any, headers?: Record<string, any>}} request
 */
function checkRequest(request) {
  const method = request.method.toUpperCase();
  const match = PATTERNS.find(
    (entry) => entry.operation.method === method && entry.pattern.test(request.path),
  );
  assert.ok(match, `${method} ${request.path} is not in operations.json`);
  const { id, operation } = match;
  onlyKeys(request.query ?? {}, operation.query ?? [], `${id} query`);
  if (request.body !== undefined && request.body !== null && request.body !== "") {
    onlyKeys(request.body, operation.body ?? [], `${id} body`);
    for (const [field, keys] of Object.entries(operation.nested ?? {})) {
      for (const item of [request.body[field] ?? []].flat()) {
        onlyKeys(item, keys, `${id} body.${field}`);
      }
    }
    for (const [field, keys] of Object.entries(operation.send_call_fields ?? {})) {
      const extra = Object.keys(operation.undeclared_fields ?? {})
        .filter((name) => name.startsWith(`${field}.`))
        .map((name) => name.slice(field.length + 1));
      for (const item of [request.body[field] ?? []].flat()) {
        onlyKeys(item, [...keys, ...extra], `${id} body.${field}`);
      }
    }
  }
  const headers = Object.fromEntries(
    Object.entries(request.headers ?? {}).map(([key, value]) => [key.toLowerCase(), String(value)]),
  );
  assert.equal(headers.authorization, `Bearer ${API_KEY}`, `${id}: Authorization header`);
  if (operation.idempotency_key) {
    assert.match(
      headers["idempotency-key"] ?? "",
      /^[\x20-\x7e]{1,255}$/,
      `${id}: Idempotency-Key`,
    );
  }
  return id;
}

/** The headers of a real delivery of `rawBody`, signed with every given secret. */
function signedHeaders(
  rawBody,
  { secrets = [SECRET], timestamp = Math.floor(Date.now() / 1000) } = {},
) {
  const event = JSON.parse(rawBody);
  const signatures = secrets.map(
    (secret) =>
      `v1=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`,
  );
  return {
    "Content-Type": "application/json",
    "X-CM-Event-Id": event.id,
    "X-CM-Event-Type": event.type,
    "X-CM-Timestamp": String(timestamp),
    "X-CM-Signature": [`t=${timestamp}`, ...signatures].join(","),
  };
}

const outboundCall = events["call.completed"].data;
const inboundCall = {
  ...outboundCall,
  direction: "inbound",
  inbound: true,
  completed: false,
  status: "in-progress",
};
const voicemailCall = {
  ...outboundCall,
  answered_by: "voicemail",
  end_reason: "voicemail_left",
  voicemail: { detected: true, action_taken: "leave_message", message_left: true },
};
const { phase, updated_at, ...batchRow } = events["batch.completed"].data;
const batch = { ...batchRow, label: "December renewals", started_at: batchRow.created_at };
const smsEvent = events["sms.received"];
const inboundMessage = {
  id: smsEvent.data.message_id,
  direction: "inbound",
  role: "user",
  body: "Can we move it to Wednesday?",
  media_urls: [],
  status: "received",
  segments: 1,
  price: 0,
  error: null,
  created_at: smsEvent.created_at,
};
const conversation = {
  id: smsEvent.conversation_id,
  channel: "sms",
  status: "active",
  agent_number: "+14155550100",
  user_number: "+14155550123",
  runner_type: "objective",
  metadata: {},
  request_data: {},
  message_count: 2,
  last_message: {
    id: inboundMessage.id,
    direction: "inbound",
    role: "user",
    body: inboundMessage.body,
    status: "received",
    created_at: inboundMessage.created_at,
  },
  last_message_at: inboundMessage.created_at,
  created_at: smsEvent.created_at,
};
const pagination = { next_cursor: null, has_more: false };

/** Sample success bodies in the shapes openapi.json declares. */
const answers = {
  me: {
    data: {
      principal_type: "api_key",
      user: null,
      api_key: {
        id: "0193c5d0-2c3d-7e4f-9a51-6b7c8d9e0f1a",
        prefix: "cm_test_conn",
        scopes: ["*"],
        environment: "test",
      },
      org: {
        id: outboundCall.org_id,
        name: "Acme Dental",
        slug: "acme-dental",
        plan_id: "build",
        status: "active",
      },
      role: null,
      scopes: ["*"],
      permissions: [],
    },
  },
  endpoint: (url, eventTypes) => ({
    data: {
      id: "0193c5d9-5e6f-7a80-9b1c-2d3e4f5a6b7c",
      url,
      description: "",
      event_types: eventTypes,
      enabled: true,
      phi_allowed: false,
      created_at: smsEvent.created_at,
      updated_at: smsEvent.created_at,
    },
  }),
  callSent: { status: "success", message: "Call queued.", call_id: outboundCall.call_id },
  callStopped: { status: "success", message: "Call stopped." },
  call: outboundCall,
  inboundCall,
  voicemailCall,
  callList: (calls) => ({
    status: "success",
    calls: calls.map(
      ({
        transcripts,
        concatenated_transcript,
        pathway_logs,
        variables,
        analysis,
        citations,
        ...item
      }) => item,
    ),
    count: calls.length,
    total_count: calls.length,
    next_cursor: null,
  }),
  transcript: {
    status: "success",
    call_id: outboundCall.call_id,
    concatenated_transcript: outboundCall.concatenated_transcript,
    transcripts: outboundCall.transcripts,
  },
  smsSent: {
    data: {
      conversation_id: conversation.id,
      message_id: inboundMessage.id,
      status: "queued",
      segments: 1,
    },
  },
  conversation: { data: conversation },
  conversations: { data: [conversation], pagination },
  messages: { data: [inboundMessage], pagination },
  batch,
  batchCreated: {
    status: "success",
    batch_id: batch.batch_id,
    message: "Batch created successfully.",
    calls_total: 2,
    validation: { skipped: 0 },
  },
  batches: { status: "success", batches: [batch], next_cursor: null },
  dncEntry: {
    data: {
      id: "0193c5da-6f70-7b91-8c2d-3e4f5a6b7c8d",
      phone_number: "+14155550123",
      reason: "Asked not to be called again.",
      source: "api",
      call_id: null,
      expires_at: null,
      created_at: smsEvent.created_at,
      updated_at: smsEvent.created_at,
    },
  },
  memory: {
    data: {
      id: "0193c5db-7081-7ca2-9d3e-4f5a6b7c8d9e",
      contact: { id: "0193c5db-7081-7ca2-9d3e-4f5a6b7c8d9f", phone_number: "+14155550123" },
      persona_id: null,
      enabled: true,
      summary: "",
      facts: {},
      open_items: [],
      created_at: smsEvent.created_at,
      updated_at: smsEvent.created_at,
    },
  },
  pathways: {
    status: "success",
    pathways: [{ pathway_id: "0193c5dc-8192-7db3-8e4f-5a6b7c8d9e0f", name: "Renewal reminder" }],
    next_cursor: null,
  },
  numbers: {
    status: "success",
    inbound_numbers: [
      { phone_number: "+14155550100", label: "Main line", capabilities: ["voice", "sms"] },
    ],
  },
};

/** Error bodies of both API envelopes (legacy and `data`). */
function errorBody(code, message, extra = {}, legacy = true) {
  const errors = [{ error: code, message, ...extra }];
  const request_id = "req_0192f3a4b5c67d8e9f0a1b2c3d4e5f60";
  return legacy
    ? { status: "error", message, errors, request_id }
    : { data: null, errors, request_id };
}

module.exports = {
  API_KEY,
  BASE_URL,
  SECRET,
  answers,
  checkRequest,
  errorBody,
  events,
  operations,
  signatureVector,
  signedHeaders,
  triggers,
};
