"use strict";
const { callApi } = require("./client");

const MESSAGE_PAGES = 10;

/**
 * A Call Object without its transcript fields, with the `id` Zapier needs. Records read back from the API leave
 * transcripts out so that an organization in HIPAA mode, whose webhooks carry none, does not get them here either;
 * the Get Transcript search returns them when a Zap asks for them.
 */
function callRecord(call, extra = {}) {
  const { transcripts, concatenated_transcript, pathway_logs, ...rest } = call;
  return { id: call.call_id, ...rest, ...extra };
}

async function getCall(z, bundle, callId) {
  return callApi(z, bundle, { path: `/v1/calls/${encodeURIComponent(callId)}` });
}

async function listCalls(z, bundle, params) {
  return (await callApi(z, bundle, { path: "/v1/calls", params })).calls;
}

function smsRecord(conversation, message) {
  return {
    id: message.id,
    conversation_id: conversation.id,
    from: conversation.user_number,
    to: conversation.agent_number,
    body: message.body,
    media_urls: message.media_urls ?? [],
    channel: conversation.channel,
    received_at: message.created_at,
    metadata: conversation.metadata,
  };
}

/** The text a `sms.received` event announces. The event has ids only, and messages are listed oldest first. */
async function getInboundSms(z, bundle, conversationId, messageId) {
  const path = `/v1/sms/conversations/${encodeURIComponent(conversationId)}`;
  const conversation = (await callApi(z, bundle, { path })).data;
  let cursor;
  for (let page = 0; page < MESSAGE_PAGES; page += 1) {
    const params = { limit: 100, ...(cursor && { cursor }) };
    const { data, pagination } = await callApi(z, bundle, { path: `${path}/messages`, params });
    const message = data.find((item) => item.id === messageId);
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
  throw new z.errors.Error(
    `The text ${messageId} was not found in conversation ${conversationId}.`,
    "NOT_FOUND",
    404,
  );
}

async function getBatch(z, bundle, batchId) {
  const batch = await callApi(z, bundle, { path: `/v2/batches/${encodeURIComponent(batchId)}` });
  return batchRecord(batch);
}

/** The counters and times of a batch (list and detail answers share them). */
function batchRecord(batch) {
  const { batch_id, label, status, created_at, started_at, completed_at, ...rest } = batch;
  const { calls_total, calls_dispatched, calls_completed, calls_successful, calls_failed } = rest;
  return {
    id: batch_id,
    batch_id,
    label,
    status,
    calls_total,
    calls_dispatched,
    calls_completed,
    calls_successful,
    calls_failed,
    created_at,
    started_at,
    completed_at,
  };
}

module.exports = {
  batchRecord,
  callRecord,
  getBatch,
  getCall,
  getInboundSms,
  listCalls,
  smsRecord,
};
