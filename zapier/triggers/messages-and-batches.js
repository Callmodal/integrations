"use strict";
const { callApi } = require("../lib/client");
const { hookTrigger } = require("../lib/hook");
const { batchRecord, getBatch, getInboundSms, smsRecord } = require("../lib/records");
const samples = require("../lib/samples");

const smsReceived = hookTrigger({
  key: "sms_received",
  noun: "Text",
  label: "SMS Received",
  description: "Triggers when someone texts one of your numbers.",
  eventType: "sms.received",
  sample: samples.smsReceived,
  load: async (z, bundle, event) =>
    getInboundSms(z, bundle, event.conversation_id, event.data.message_id),
  list: async (z, bundle) => {
    const { data } = await callApi(z, bundle, {
      path: "/v1/sms/conversations",
      params: { channel: "sms", limit: 25 },
    });
    return data
      .filter((conversation) => conversation.last_message?.direction === "inbound")
      .slice(0, 3)
      .map((conversation) => smsRecord(conversation, conversation.last_message));
  },
});

async function completedBatches(z, bundle, take) {
  const { batches } = await callApi(z, bundle, { path: "/v2/batches/list", params: { take } });
  return batches.filter((batch) => batch.status === "completed").map(batchRecord);
}

const batchCompleted = hookTrigger({
  key: "batch_completed",
  noun: "Batch",
  label: "Batch Completed",
  description: "Triggers when every call of a batch has been placed or skipped.",
  eventType: "batch.completed",
  sample: samples.batchCompleted,
  load: async (z, bundle, event, verified) => {
    const batch = await getBatch(z, bundle, event.batch_id);
    return verified || batch.status === "completed" ? batch : null;
  },
  list: async (z, bundle) => (await completedBatches(z, bundle, 25)).slice(0, 3),
});

const batchCompletedPolling = {
  key: "batch_completed_polling",
  noun: "Batch",
  display: {
    label: "Batch Completed (Scheduled Check)",
    description:
      "Triggers when a batch is finished, by checking CallModal on your Zap's schedule instead of receiving a webhook.",
  },
  operation: {
    type: "polling",
    perform: async (z, bundle) => completedBatches(z, bundle, 100),
    sample: samples.batchCompleted,
  },
};

module.exports = { batchCompleted, batchCompletedPolling, smsReceived };
