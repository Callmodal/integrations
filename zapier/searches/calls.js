"use strict";
const { callApi } = require("../lib/client");
const { callRecord, listCalls } = require("../lib/records");
const samples = require("../lib/samples");

const callIdField = { key: "call_id", label: "Call ID", type: "string", required: true };

const getCall = {
  key: "get_call",
  noun: "Call",
  display: { label: "Find Call by ID", description: "Finds one call by its ID." },
  operation: {
    perform: async (z, bundle) => {
      const path = `/v1/calls/${encodeURIComponent(bundle.inputData.call_id)}`;
      const call = await callApi(z, bundle, { path, allow: [404] });
      return call ? [callRecord(call)] : [];
    },
    inputFields: [callIdField],
    sample: samples.callRecord,
  },
};

const findCallsByPhone = {
  key: "find_calls_by_phone",
  noun: "Call",
  display: {
    label: "Find Calls by Phone Number",
    description: "Finds the most recent calls to or from a phone number.",
  },
  operation: {
    perform: async (z, bundle) => {
      const { phone_number, side = "both", limit = 10 } = bundle.inputData;
      const size = Math.min(Math.max(Number(limit) || 10, 1), 100);
      const filters = side === "both" ? ["to_number", "from_number"] : [side];
      const pages = await Promise.all(
        filters.map((name) => listCalls(z, bundle, { [name]: phone_number, limit: size })),
      );
      const unique = new Map(pages.flat().map((call) => [call.call_id, call]));
      return [...unique.values()]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, size)
        .map((call) => callRecord(call));
    },
    inputFields: [
      {
        key: "phone_number",
        label: "Phone Number",
        type: "string",
        required: true,
        helpText: "In E.164 form, for example `+14155550123`.",
      },
      {
        key: "side",
        label: "Match",
        type: "string",
        choices: {
          both: "Calls to or from the number",
          to_number: "Calls to the number",
          from_number: "Calls from the number",
        },
        default: "both",
      },
      {
        key: "limit",
        label: "Maximum Results",
        type: "integer",
        default: "10",
        helpText: "From 1 to 100, newest first.",
      },
    ],
    sample: samples.callRecord,
  },
};

const getTranscript = {
  key: "get_transcript",
  noun: "Transcript",
  display: { label: "Get Transcript", description: "Gets the transcript of a call." },
  operation: {
    perform: async (z, bundle) => {
      const path = `/v1/calls/${encodeURIComponent(bundle.inputData.call_id)}/transcript`;
      const transcript = await callApi(z, bundle, { path, allow: [404] });
      if (!transcript) {
        return [];
      }
      const { call_id, concatenated_transcript, transcripts } = transcript;
      return [{ id: call_id, call_id, concatenated_transcript, transcripts }];
    },
    inputFields: [callIdField],
    sample: samples.transcript,
  },
};

module.exports = { findCallsByPhone, getCall, getTranscript };
