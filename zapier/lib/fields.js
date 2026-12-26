"use strict";
/** Input fields several steps share, and the helpers that turn Zapier input into API bodies. */

const CONSENT_CALLS =
  "**You are responsible for consent.** Calls with an AI voice to consumers need the person's prior express consent (written consent for marketing), and other telemarketing and recording laws may apply. CallModal refuses numbers on your do-not-call list; it checks single calls against calling hours only when your organization turned that on.";

const idempotencyKeyField = {
  key: "idempotency_key",
  label: "Idempotency Key",
  type: "string",
  helpText:
    "Map a value that is unique to this event, for example the record ID of the trigger. If the same step runs again within 24 hours with the same key and input, CallModal returns the first result instead of doing it twice. Left empty, a replayed Zap run is a new request.",
};

const guardRailsField = {
  key: "guard_rails",
  label: "Compliance Guard Rails",
  type: "string",
  list: true,
  choices: {
    "tcpa:ai_disclosure": "AI disclosure: say early that this is an AI assistant",
    "tcpa:self_introduction": "Self introduction: name the business it calls for",
    "tcpa:recording_disclosure": "Recording disclosure: say the call may be recorded",
    "tcpa:opt_out": "Opt out: act when the person asks not to be contacted",
  },
  helpText:
    "Added on top of your organization's default guard rails. Which disclosures the law requires for your calls is for you to decide.",
};

const pathwayFields = [
  {
    key: "pathway_id",
    label: "Pathway",
    type: "string",
    dynamic: "pathway_list.id.name",
    helpText: "Run this Conversational Pathway. Use either a pathway or a task, not both.",
  },
  {
    key: "pathway_version",
    label: "Pathway Version",
    type: "string",
    helpText: "A version number, `production` or `staging`. Empty means production.",
  },
];

const callSettingsFields = [
  {
    key: "from",
    label: "From Number",
    type: "string",
    dynamic: "number_list.id.name",
    helpText: "One of your voice numbers. Empty uses your organization's default number.",
  },
  {
    key: "voice",
    label: "Voice",
    type: "string",
    helpText: "A voice name or ID. Empty uses your organization's default voice.",
  },
  {
    key: "first_sentence",
    label: "First Sentence",
    type: "text",
    helpText: "Spoken word for word when the person answers. Empty lets the agent write it.",
  },
  {
    key: "max_duration",
    label: "Maximum Length (Minutes)",
    type: "number",
    helpText: "From 0.5 to 240. Empty means 30.",
  },
  {
    key: "record",
    label: "Record the Call",
    type: "boolean",
    helpText:
      "Many places require everyone on the call to agree to recording. You are responsible for that consent; the recording disclosure guard rail announces it.",
  },
  guardRailsField,
  {
    key: "voicemail_action",
    label: "If Voicemail Answers",
    type: "string",
    choices: {
      hangup: "Hang up",
      leave_message: "Leave the message below",
      ignore: "Keep talking",
    },
    helpText: "Empty means hang up.",
  },
  {
    key: "voicemail_message",
    label: "Voicemail Message",
    type: "text",
    helpText:
      "Used when the voicemail action is to leave a message. `{{name}}` style variables work.",
  },
  {
    key: "request_data",
    label: "Variables",
    dict: true,
    helpText: "Values the agent can use as `{{name}}` in the task, first sentence or pathway.",
  },
  {
    key: "analysis_schema",
    label: "Data to Extract",
    dict: true,
    helpText:
      "Questions answered from the transcript after the call. Left: a field name such as `demo_booked`. Right: its type, such as `boolean`, `string` or `number`.",
  },
];

function isEmpty(value) {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (typeof value === "object" && Object.keys(value).length === 0)
  );
}

/** The object without its empty values, so that the API applies its own defaults. */
function compact(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => !isEmpty(value)));
}

/** A pathway version is a number or a label. */
function version(value) {
  return /^\d+$/.test(String(value ?? "")) ? Number(value) : value;
}

/** The Send Call fields that `pathwayFields` and `callSettingsFields` describe. */
function callSettings(input) {
  return compact({
    task: input.task,
    pathway_id: input.pathway_id,
    pathway_version: input.pathway_id ? version(input.pathway_version) : undefined,
    from: input.from,
    voice: input.voice,
    first_sentence: input.first_sentence,
    max_duration: input.max_duration,
    record: input.record,
    guard_rails: (input.guard_rails ?? []).map((type) => ({ type })),
    voicemail: compact({ action: input.voicemail_action, message: input.voicemail_message }),
    request_data: input.request_data,
    analysis_schema: input.analysis_schema,
  });
}

/** Fail with a clear message unless exactly one of the runners is set. */
function requireOneRunner(z, input, keys) {
  if (keys.filter((key) => !isEmpty(input[key])).length !== 1) {
    throw new z.errors.Error(`Fill in exactly one of: ${keys.join(", ")}.`, "RUNNER_CONFLICT", 400);
  }
}

module.exports = {
  CONSENT_CALLS,
  callSettings,
  callSettingsFields,
  compact,
  idempotencyKeyField,
  pathwayFields,
  requireOneRunner,
};
