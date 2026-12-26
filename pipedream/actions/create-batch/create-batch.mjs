import { ConfigurationError } from "@pipedream/platform";
import app from "../../callmodal.app.mjs";
import {
  callSettings,
  compact,
  CONSENT_CALLS,
  parseJson,
  requireOneRunner,
} from "../../common/utils.mjs";

export default {
  key: "callmodal-create-batch",
  name: "Create Batch",
  description:
    "Call a list of people with the same agent, with pacing and calling hours. You are responsible for the consent of everyone in the batch. [See the documentation](https://docs.callmodal.com/guides/batches/)",
  version: "0.0.1",
  type: "action",
  annotations: { destructiveHint: false, openWorldHint: true, readOnlyHint: false },
  props: {
    app,
    consentNotice: { type: "alert", alertType: "warning", content: CONSENT_CALLS },
    consentAttestation: {
      type: "boolean",
      label: "Everyone in This Batch Agreed to Be Called",
      description:
        "Your statement to CallModal that every person in the batch gave the consent the law requires. Choose true only if it is: CallModal refuses the batch otherwise, unless your organization turned this check off.",
    },
    callObjects: {
      type: "string[]",
      label: "People to Call",
      description:
        'One JSON object per person with `phone_number` and, if you like, `external_id` and `request_data`, for example `{"phone_number": "+14155550123", "request_data": {"first_name": "Dana"}}`. An expression may return an array of objects.',
    },
    label: {
      type: "string",
      label: "Label",
      description: "A name for the batch",
      optional: true,
    },
    task: { propDefinition: [app, "task"] },
    pathwayId: { propDefinition: [app, "pathwayId"] },
    pathwayVersion: { propDefinition: [app, "pathwayVersion"] },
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
    startAt: {
      type: "string",
      label: "Start At",
      description: "ISO 8601 time. Empty starts right away.",
      optional: true,
    },
    endAt: {
      type: "string",
      label: "Stop At",
      description: "ISO 8601 time after which no new calls are placed",
      optional: true,
    },
    windowDays: {
      type: "string[]",
      label: "Calling Window: Days",
      description:
        "When calls may be placed. Without a window: every day from 08:00 to 21:00. CallModal's stricter state rules apply on top.",
      optional: true,
      options: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
    },
    windowStart: {
      type: "string",
      label: "Calling Window: Start",
      description: "24-hour time such as `09:00`",
      optional: true,
    },
    windowEnd: {
      type: "string",
      label: "Calling Window: End",
      description: "24-hour time such as `19:00`",
      optional: true,
    },
    timezoneMode: {
      type: "string",
      label: "Whose Clock the Window Follows",
      description: "Empty means each person's local time",
      optional: true,
      options: [
        { label: "Each person's local time", value: "callee" },
        { label: "The time zone below", value: "fixed" },
      ],
    },
    timezone: {
      type: "string",
      label: "Time Zone",
      description:
        "An IANA zone such as `America/New_York`. Required for a fixed clock; otherwise used for numbers whose zone is unknown.",
      optional: true,
    },
    respectHolidays: {
      type: "boolean",
      label: "Skip US Federal Holidays",
      description: "Place no calls on US federal holidays",
      optional: true,
    },
    maxConcurrency: {
      type: "integer",
      label: "Calls at Once",
      description: "The most calls of this batch in progress at the same time",
      optional: true,
    },
    callsPerMinute: {
      type: "integer",
      label: "Calls per Minute",
      description: "From 1 to 6000",
      optional: true,
    },
    dedupe: {
      type: "boolean",
      label: "Skip Repeated Numbers",
      description: "Empty means true",
      optional: true,
    },
    testMode: {
      type: "boolean",
      label: "Test Mode",
      description: "Check the batch without calling anyone",
      optional: true,
    },
    idempotencyKey: { propDefinition: [app, "idempotencyKey"] },
  },
  async run({ $ }) {
    requireOneRunner({ Task: this.task, Pathway: this.pathwayId });
    const window = [this.windowDays?.length, this.windowStart, this.windowEnd].filter(Boolean);
    if (window.length !== 0 && window.length !== 3) {
      throw new ConfigurationError("A calling window needs its days, start and end.");
    }
    const callObjects = parseJson(this.callObjects, "People to Call").map((row, index) => {
      const { phone_number, external_id, request_data } = parseJson(row, `Person ${index + 1}`);
      return compact({ phone_number, external_id, request_data });
    });
    const response = await this.app.request({
      $,
      method: "POST",
      path: "/v2/batches/create",
      idempotencyKey: this.app.keyOrNew(this.idempotencyKey),
      data: {
        ...compact({
          label: this.label,
          schedule: compact({
            start_at: this.startAt,
            end_at: this.endAt,
            windows:
              window.length === 3
                ? [{ days: this.windowDays, start: this.windowStart, end: this.windowEnd }]
                : undefined,
            timezone_mode: this.timezoneMode,
            timezone: this.timezone,
            respect_holidays: this.respectHolidays,
            max_concurrency: this.maxConcurrency,
            calls_per_minute: this.callsPerMinute,
          }),
          dedupe: this.dedupe,
          test_mode: this.testMode,
        }),
        global: { ...callSettings(this), consent_attestation: this.consentAttestation },
        call_objects: callObjects,
      },
    });
    $.export("$summary", `Batch with ${response.calls_total} calls created (${response.batch_id})`);
    return response;
  },
};
