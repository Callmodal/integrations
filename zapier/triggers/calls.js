"use strict";
const { hookTrigger } = require("../lib/hook");
const { callRecord, getCall, listCalls } = require("../lib/records");
const samples = require("../lib/samples");

const LEFT_MESSAGE = new Set(["leave_message", "leave_message_and_sms"]);

const callCompleted = hookTrigger({
  key: "call_completed",
  noun: "Call",
  label: "Call Completed",
  description:
    "Triggers when a call has ended and its summary, analysis and other post-call processing are finished.",
  eventType: "call.completed",
  sample: samples.callCompleted,
  load: async (z, bundle, event, verified) => {
    if (verified) {
      return { id: event.data.call_id, ...event.data };
    }
    const call = await getCall(z, bundle, event.call_id);
    return call.completed ? callRecord(call) : null;
  },
  list: async (z, bundle) =>
    (await listCalls(z, bundle, { completed: true, limit: 3 })).map((call) => callRecord(call)),
});

const callAnalyzed = hookTrigger({
  key: "call_analyzed",
  noun: "Call",
  label: "Call Analyzed",
  description:
    "Triggers when a call's summary, disposition or analysis results are ready. Calls without any of them do not trigger it.",
  eventType: "call.analysis_ready",
  sample: samples.callAnalyzed,
  load: async (z, bundle, event) => callRecord(await getCall(z, bundle, event.call_id)),
  list: async (z, bundle) =>
    (await listCalls(z, bundle, { completed: true, limit: 25 }))
      .filter((call) => call.summary || call.disposition_tag)
      .slice(0, 3)
      .map((call) => callRecord(call)),
});

const inboundCallStarted = hookTrigger({
  key: "inbound_call_started",
  noun: "Call",
  label: "Inbound Call Started",
  description: "Triggers when someone calls one of your numbers and the agent picks up.",
  eventType: "call.started",
  sample: samples.inboundCallStarted,
  load: async (z, bundle, event) => {
    if (event.data?.data?.direction !== "inbound") {
      return null;
    }
    const call = await getCall(z, bundle, event.call_id);
    return call.inbound ? callRecord(call) : null;
  },
  list: async (z, bundle) =>
    (await listCalls(z, bundle, { inbound: true, limit: 3 })).map((call) => callRecord(call)),
});

const voicemailLeft = hookTrigger({
  key: "voicemail_left",
  noun: "Voicemail",
  label: "Voicemail Left",
  description: "Triggers when a call reaches voicemail and the agent leaves its message.",
  eventType: "call.voicemail",
  sample: samples.voicemailLeft,
  load: async (z, bundle, event) => {
    if (!LEFT_MESSAGE.has(event.data?.data?.action)) {
      return null;
    }
    const call = await getCall(z, bundle, event.call_id);
    return call.voicemail?.detected ? callRecord(call) : null;
  },
  list: async (z, bundle) =>
    (await listCalls(z, bundle, { answered_by: "voicemail", limit: 25 }))
      .filter((call) => call.voicemail?.message_left)
      .slice(0, 3)
      .map((call) => callRecord(call)),
});

/** Polling fallback: needs no webhook endpoint (an organization has 20) and only the `calls:read` scope. */
const callCompletedPolling = {
  key: "call_completed_polling",
  noun: "Call",
  display: {
    label: "Call Completed (Scheduled Check)",
    description:
      "Triggers when a call is finished, by checking CallModal on your Zap's schedule instead of receiving a webhook.",
  },
  operation: {
    type: "polling",
    perform: async (z, bundle) =>
      (await listCalls(z, bundle, { completed: true, limit: 100 })).map((call) => callRecord(call)),
    sample: samples.callRecord,
  },
};

module.exports = {
  callAnalyzed,
  callCompleted,
  callCompletedPolling,
  inboundCallStarted,
  voicemailLeft,
};
