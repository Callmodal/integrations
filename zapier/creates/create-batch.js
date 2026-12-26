"use strict";
const { callApi, idempotencyKey } = require("../lib/client");
const fields = require("../lib/fields");

const DAYS = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

function parseRow(z, row, index) {
  let variables;
  if (row.row_variables) {
    try {
      variables = JSON.parse(row.row_variables);
    } catch {
      throw new z.errors.Error(
        `Row ${index + 1}: Variables is not valid JSON.`,
        "INVALID_INPUT",
        400,
      );
    }
  }
  return fields.compact({
    phone_number: row.phone_number,
    external_id: row.external_id,
    request_data: variables,
  });
}

function windows(z, input) {
  const { window_days, window_start, window_end } = input;
  if (!window_days?.length && !window_start && !window_end) {
    return undefined;
  }
  if (!window_days?.length || !window_start || !window_end) {
    throw new z.errors.Error(
      "A calling window needs its days, start and end.",
      "INVALID_INPUT",
      400,
    );
  }
  return [{ days: window_days, start: window_start, end: window_end }];
}

const perform = async (z, bundle) => {
  const input = bundle.inputData;
  fields.requireOneRunner(z, input, ["task", "pathway_id"]);
  const schedule = fields.compact({
    start_at: input.start_at,
    end_at: input.end_at,
    timezone: input.timezone,
    timezone_mode: input.timezone_mode,
    windows: windows(z, input),
    max_concurrency: input.max_concurrency,
    calls_per_minute: input.calls_per_minute,
    respect_holidays: input.respect_holidays,
  });
  const body = {
    ...fields.compact({
      label: input.label,
      schedule,
      dedupe: input.dedupe,
      test_mode: input.test_mode,
    }),
    global: { ...fields.callSettings(input), consent_attestation: input.consent_attestation },
    call_objects: input.call_objects.map((row, index) => parseRow(z, row, index)),
  };
  const result = await callApi(z, bundle, {
    method: "POST",
    path: "/v2/batches/create",
    body,
    idempotencyKey: idempotencyKey(bundle),
  });
  return { id: result.batch_id, ...result };
};

module.exports = {
  key: "create_batch",
  noun: "Batch",
  display: {
    label: "Create Batch",
    description: "Calls a list of people with the same agent, with pacing and calling hours.",
  },
  operation: {
    perform,
    inputFields: [
      { key: "consent_notice", type: "copy", helpText: fields.CONSENT_CALLS },
      {
        key: "consent_attestation",
        label: "Everyone in This Batch Agreed to Be Called",
        type: "boolean",
        required: true,
        helpText:
          "Your statement to CallModal that every person in the batch gave the consent the law requires. Choose Yes only if it is true: CallModal refuses the batch otherwise, unless your organization turned this check off.",
      },
      {
        key: "call_objects",
        label: "People to Call",
        children: [
          {
            key: "phone_number",
            label: "Phone Number",
            type: "string",
            required: true,
            helpText: "For example `+14155550123`.",
          },
          { key: "external_id", label: "External ID", type: "string" },
          {
            key: "row_variables",
            label: "Variables (JSON)",
            type: "string",
            helpText: 'This person\'s variables as JSON, for example `{"first_name": "Dana"}`.',
          },
        ],
      },
      { key: "label", label: "Label", type: "string", helpText: "A name for the batch." },
      {
        key: "task",
        label: "Task",
        type: "text",
        helpText: "What the agent should do. Fill in exactly one of Task or Pathway.",
      },
      ...fields.pathwayFields,
      ...fields.callSettingsFields,
      {
        key: "start_at",
        label: "Start At",
        type: "datetime",
        helpText: "Empty starts right away.",
      },
      {
        key: "end_at",
        label: "Stop At",
        type: "datetime",
        helpText: "No new calls are placed after this time.",
      },
      {
        key: "window_days",
        label: "Calling Window: Days",
        type: "string",
        list: true,
        choices: DAYS,
        helpText:
          "When calls may be placed. Without a window: every day from 08:00 to 21:00. CallModal's stricter state rules apply on top.",
      },
      {
        key: "window_start",
        label: "Calling Window: Start",
        type: "string",
        helpText: "24-hour time such as `09:00`.",
      },
      {
        key: "window_end",
        label: "Calling Window: End",
        type: "string",
        helpText: "24-hour time such as `19:00`.",
      },
      {
        key: "timezone_mode",
        label: "Whose Clock the Window Follows",
        type: "string",
        choices: { callee: "Each person's local time", fixed: "The time zone below" },
        helpText: "Empty means each person's local time.",
      },
      {
        key: "timezone",
        label: "Time Zone",
        type: "string",
        helpText:
          "An IANA zone such as `America/New_York`. Required for a fixed clock; otherwise used for numbers whose zone is unknown.",
      },
      {
        key: "respect_holidays",
        label: "Skip US Federal Holidays",
        type: "boolean",
      },
      { key: "max_concurrency", label: "Calls at Once", type: "integer" },
      {
        key: "calls_per_minute",
        label: "Calls per Minute",
        type: "integer",
        helpText: "From 1 to 6000.",
      },
      {
        key: "dedupe",
        label: "Skip Repeated Numbers",
        type: "boolean",
        helpText: "Empty means yes.",
      },
      {
        key: "test_mode",
        label: "Test Mode",
        type: "boolean",
        helpText: "Check the batch without calling anyone.",
      },
      fields.idempotencyKeyField,
    ],
    sample: {
      id: "0193c5d4-3d4e-7f50-8b62-7c8d9e0f1a2b",
      batch_id: "0193c5d4-3d4e-7f50-8b62-7c8d9e0f1a2b",
      status: "success",
      message: "Batch created successfully.",
      calls_total: 2,
      validation: { skipped: 0 },
    },
  },
};
