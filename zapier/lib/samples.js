"use strict";
/** Trigger samples: the example Call Object, batch phase and ids of CallModal's webhooks reference. */
const { batchRecord, callRecord, smsRecord } = require("./records");
const events = require("./sample-events.json");

function withEvent(record, event) {
  return {
    ...record,
    event_id: event.id,
    event_type: event.type,
    event_created_at: event.created_at,
  };
}

const call = events["call.completed"].data;
const inbound = {
  direction: "inbound",
  inbound: true,
  completed: false,
  status: "in-progress",
  end_at: null,
  end_reason: null,
};
const voicemail = {
  answered_by: "voicemail",
  end_reason: "voicemail_left",
  voicemail: { detected: true, action_taken: "leave_message", message_left: true },
};
const sms = events["sms.received"];

module.exports = {
  callCompleted: withEvent({ id: call.call_id, ...call }, events["call.completed"]),
  callAnalyzed: withEvent(callRecord(call), events["call.analysis_ready"]),
  inboundCallStarted: withEvent(callRecord(call, inbound), events["call.started"]),
  voicemailLeft: withEvent(callRecord(call, voicemail), events["call.voicemail"]),
  batchCompleted: withEvent(
    batchRecord({ label: "December renewals", ...events["batch.completed"].data }),
    events["batch.completed"],
  ),
  smsReceived: withEvent(
    smsRecord(
      {
        id: sms.conversation_id,
        user_number: "+14155550123",
        agent_number: "+14155550100",
        channel: "sms",
        metadata: {},
      },
      {
        id: sms.data.message_id,
        body: "Can we move it to Wednesday?",
        created_at: sms.created_at,
      },
    ),
    sms,
  ),
  callRecord: callRecord(call),
  transcript: {
    id: call.call_id,
    call_id: call.call_id,
    concatenated_transcript: call.concatenated_transcript,
    transcripts: call.transcripts,
  },
};
