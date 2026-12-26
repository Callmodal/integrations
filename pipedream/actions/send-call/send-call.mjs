import app from "../../callmodal.app.mjs";
import { callSettings, compact, CONSENT_CALLS, requireOneRunner } from "../../common/utils.mjs";

export default {
  key: "callmodal-send-call",
  name: "Send Call",
  description:
    "Place a phone call by an AI agent, now or at a time you choose. You are responsible for the consent of the person you call. [See the documentation](https://docs.callmodal.com/api-reference/calls/)",
  version: "0.0.1",
  type: "action",
  annotations: { destructiveHint: false, openWorldHint: true, readOnlyHint: false },
  props: {
    app,
    consentNotice: { type: "alert", alertType: "warning", content: CONSENT_CALLS },
    phoneNumber: {
      propDefinition: [app, "phoneNumber"],
      description:
        "The number to call, for example `+14155550123`. Call only people who agreed to be called.",
    },
    task: { propDefinition: [app, "task"] },
    pathwayId: { propDefinition: [app, "pathwayId"] },
    pathwayVersion: { propDefinition: [app, "pathwayVersion"] },
    personaId: {
      type: "string",
      label: "Persona ID",
      description:
        "Run this persona. Fill in exactly one of Task, Pathway, Persona ID or Agent ID.",
      optional: true,
    },
    agentId: {
      type: "string",
      label: "Agent ID",
      description: "Run this agent",
      optional: true,
    },
    from: {
      propDefinition: [app, "fromNumber"],
      description: "One of your voice numbers. Empty uses your organization's default number.",
      optional: true,
    },
    voice: { propDefinition: [app, "voice"] },
    firstSentence: { propDefinition: [app, "firstSentence"] },
    maxDuration: { propDefinition: [app, "maxDuration"] },
    record: { propDefinition: [app, "record"] },
    guardRails: { propDefinition: [app, "guardRails"] },
    voicemailAction: { propDefinition: [app, "voicemailAction"] },
    voicemailMessage: { propDefinition: [app, "voicemailMessage"] },
    requestData: { propDefinition: [app, "requestData"] },
    analysisSchema: { propDefinition: [app, "analysisSchema"] },
    language: {
      type: "string",
      label: "Language",
      description: "A language code such as `en` or `es`",
      optional: true,
    },
    waitForGreeting: {
      type: "boolean",
      label: "Wait for a Greeting",
      description: "Stay silent until the person speaks",
      optional: true,
    },
    transferPhoneNumber: {
      type: "string",
      label: "Transfer Number",
      description: "Where a task agent may transfer the call",
      optional: true,
    },
    startTime: {
      type: "string",
      label: "Start Time",
      description: "When to call, in ISO 8601, at most 90 days ahead. Empty calls now.",
      optional: true,
    },
    timezone: {
      type: "string",
      label: "Time Zone",
      description:
        "An IANA zone such as `America/New_York`, used for calling windows and a start time without an offset",
      optional: true,
    },
    externalId: {
      type: "string",
      label: "External ID",
      description: "Your own ID for this call, up to 256 characters",
      optional: true,
    },
    metadata: { propDefinition: [app, "metadata"] },
    summaryPrompt: {
      type: "string",
      label: "Summary Instructions",
      description: "How to write the summary after the call",
      optional: true,
    },
    dispositions: {
      type: "string[]",
      label: "Dispositions",
      description: "Tags to choose from after the call, in capitals, for example `INTERESTED`",
      optional: true,
    },
    memoryEnabled: {
      type: "boolean",
      label: "Use Contact Memory",
      description: "Load what CallModal remembers about this person and update it after the call",
      optional: true,
    },
    testMode: {
      type: "boolean",
      label: "Test Mode",
      description: "Call the simulator instead of a real phone. Works with test keys only.",
      optional: true,
    },
    idempotencyKey: { propDefinition: [app, "idempotencyKey"] },
  },
  async run({ $ }) {
    requireOneRunner({
      Task: this.task,
      Pathway: this.pathwayId,
      "Persona ID": this.personaId,
      "Agent ID": this.agentId,
    });
    const response = await this.app.request({
      $,
      method: "POST",
      path: "/v1/calls",
      idempotencyKey: this.app.keyOrNew(this.idempotencyKey),
      data: {
        phone_number: this.phoneNumber,
        ...callSettings(this),
        ...compact({
          persona_id: this.personaId,
          agent_id: this.agentId,
          language: this.language,
          wait_for_greeting: this.waitForGreeting,
          transfer_phone_number: this.transferPhoneNumber,
          start_time: this.startTime,
          timezone: this.timezone,
          external_id: this.externalId,
          metadata: this.metadata,
          summary_prompt: this.summaryPrompt,
          dispositions: this.dispositions,
          memory_enabled: this.memoryEnabled,
          test_mode: this.testMode,
        }),
      },
    });
    $.export("$summary", `Call to ${this.phoneNumber} accepted (${response.call_id})`);
    return response;
  },
};
