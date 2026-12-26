import { ConfigurationError } from "@pipedream/platform";

export const CONSENT_CALLS =
  "**You are responsible for consent.** Calls with an AI voice to consumers need the person's prior express consent (written consent for marketing), and other telemarketing and recording laws may apply. CallModal refuses numbers on your do-not-call list; it checks single calls against calling hours only when your organization turned that on.";

export const CONSENT_SMS =
  "**You are responsible for consent.** Text only people who agreed to receive messages from you. Numbers on your do-not-call list, including people who replied STOP, are refused. US numbers need an active 10DLC campaign or toll-free verification.";

function isEmpty(value) {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (typeof value === "object" && Object.keys(value).length === 0)
  );
}

/** The object without its empty values, so that the API applies its own defaults. */
export function compact(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => !isEmpty(value)));
}

/** A value that may arrive as JSON text (typed in) or as data (from an expression). */
export function parseJson(value, name) {
  if (typeof value !== "string") {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch {
    throw new ConfigurationError(`${name} is not valid JSON.`);
  }
}

/** Fail with a clear message unless exactly one of the runners is set. */
export function requireOneRunner(runners) {
  if (Object.values(runners).filter((value) => !isEmpty(value)).length !== 1) {
    throw new ConfigurationError(`Fill in exactly one of: ${Object.keys(runners).join(", ")}.`);
  }
}

/** The Send Call fields a single call and the shared settings of a batch have in common. */
export function callSettings(props) {
  const version = props.pathwayId && props.pathwayVersion;
  return compact({
    task: props.task,
    pathway_id: props.pathwayId,
    pathway_version: /^\d+$/.test(version ?? "") ? Number(version) : version,
    from: props.from,
    voice: props.voice,
    first_sentence: props.firstSentence,
    max_duration: props.maxDuration,
    record: props.record,
    guard_rails: (props.guardRails ?? []).map((type) => ({ type })),
    voicemail: compact({ action: props.voicemailAction, message: props.voicemailMessage }),
    request_data: props.requestData,
    analysis_schema: props.analysisSchema,
  });
}

/**
 * A Call Object without its transcript fields. Records read back from the API leave transcripts out so that an
 * organization in HIPAA mode, whose webhooks carry none, does not get them here either; the Get Transcript action
 * returns them when a workflow asks for them.
 */
export function withoutTranscript(call) {
  const { transcripts, concatenated_transcript, pathway_logs, ...record } = call;
  return record;
}

export function smsRecord(conversation, message) {
  return {
    message_id: message.id,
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

/** A batch without its settings and call analysis. */
export function batchRecord(batch) {
  const { global: settings, schedule, status_webhook, analysis, ...record } = batch;
  return record;
}
