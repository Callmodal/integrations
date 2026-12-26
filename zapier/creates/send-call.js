"use strict";
const { callApi, idempotencyKey } = require("../lib/client");
const fields = require("../lib/fields");

const perform = async (z, bundle) => {
  const input = bundle.inputData;
  fields.requireOneRunner(z, input, ["task", "pathway_id", "persona_id", "agent_id"]);
  const body = {
    phone_number: input.phone_number,
    ...fields.callSettings(input),
    ...fields.compact({
      persona_id: input.persona_id,
      agent_id: input.agent_id,
      language: input.language,
      wait_for_greeting: input.wait_for_greeting,
      transfer_phone_number: input.transfer_phone_number,
      start_time: input.start_time,
      timezone: input.timezone,
      external_id: input.external_id,
      metadata: input.metadata,
      summary_prompt: input.summary_prompt,
      dispositions: input.dispositions,
      memory_enabled: input.memory_enabled,
      test_mode: input.test_mode,
    }),
  };
  const result = await callApi(z, bundle, {
    method: "POST",
    path: "/v1/calls",
    body,
    idempotencyKey: idempotencyKey(bundle),
  });
  return { id: result.call_id, ...result };
};

module.exports = {
  key: "send_call",
  noun: "Call",
  display: {
    label: "Send Call",
    description: "Places a phone call by an AI agent, now or at a time you choose.",
  },
  operation: {
    perform,
    inputFields: [
      { key: "consent_notice", type: "copy", helpText: fields.CONSENT_CALLS },
      {
        key: "phone_number",
        label: "Phone Number",
        type: "string",
        required: true,
        helpText:
          "The number to call, for example `+14155550123`. Call only people who agreed to be called.",
      },
      {
        key: "task",
        label: "Task",
        type: "text",
        helpText:
          "What the agent should do, in plain language. Fill in exactly one of Task, Pathway, Persona ID or Agent ID.",
      },
      ...fields.pathwayFields,
      { key: "persona_id", label: "Persona ID", type: "string", helpText: "Run this persona." },
      { key: "agent_id", label: "Agent ID", type: "string", helpText: "Run this agent." },
      ...fields.callSettingsFields,
      {
        key: "language",
        label: "Language",
        type: "string",
        helpText: "A language code such as `en` or `es`. Empty uses CallModal's default.",
      },
      {
        key: "wait_for_greeting",
        label: "Wait for a Greeting",
        type: "boolean",
        helpText: "Stay silent until the person speaks.",
      },
      {
        key: "transfer_phone_number",
        label: "Transfer Number",
        type: "string",
        helpText: "Where a task agent may transfer the call.",
      },
      {
        key: "start_time",
        label: "Start Time",
        type: "datetime",
        helpText: "Schedule the call, at most 90 days ahead. Empty calls now.",
      },
      {
        key: "timezone",
        label: "Time Zone",
        type: "string",
        helpText:
          "An IANA zone such as `America/New_York`, used for calling windows, `{{now}}` and a start time without an offset.",
      },
      {
        key: "external_id",
        label: "External ID",
        type: "string",
        helpText: "Your own ID for this call, up to 256 characters.",
      },
      {
        key: "metadata",
        label: "Metadata",
        dict: true,
        helpText: "Returned with the call and its webhooks. The agent never sees it.",
      },
      {
        key: "summary_prompt",
        label: "Summary Instructions",
        type: "text",
        helpText: "How to write the summary after the call.",
      },
      {
        key: "dispositions",
        label: "Dispositions",
        type: "string",
        list: true,
        helpText: "Tags to choose from after the call, in capitals, for example `INTERESTED`.",
      },
      {
        key: "memory_enabled",
        label: "Use Contact Memory",
        type: "boolean",
        helpText: "Load what CallModal remembers about this person and update it after the call.",
      },
      {
        key: "test_mode",
        label: "Test Mode",
        type: "boolean",
        helpText: "Call the simulator instead of a real phone. Works with test keys only.",
      },
      fields.idempotencyKeyField,
    ],
    sample: {
      id: "0193c5d2-7b1e-7a10-9a52-1f3b0d4e6a77",
      call_id: "0193c5d2-7b1e-7a10-9a52-1f3b0d4e6a77",
      status: "success",
      message: "Call queued.",
    },
  },
};
