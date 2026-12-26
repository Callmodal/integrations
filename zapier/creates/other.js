"use strict";
const { callApi, idempotencyKey } = require("../lib/client");
const fields = require("../lib/fields");

const sendSms = {
  key: "send_sms",
  noun: "Text",
  display: { label: "Send SMS", description: "Sends a text message from one of your numbers." },
  operation: {
    perform: async (z, bundle) => {
      const input = bundle.inputData;
      const { data } = await callApi(z, bundle, {
        method: "POST",
        path: "/v1/sms/send",
        body: fields.compact({
          user_number: input.user_number,
          agent_number: input.agent_number,
          agent_message: input.agent_message,
          objective: input.objective,
          pathway_id: input.pathway_id,
          media_urls: input.media_urls,
          channel: input.media_urls?.length ? "mms" : undefined,
          new_conversation: input.new_conversation,
          request_data: input.request_data,
          metadata: input.metadata,
        }),
        idempotencyKey: idempotencyKey(bundle),
      });
      return { id: data.message_id, ...data };
    },
    inputFields: [
      {
        key: "consent_notice",
        type: "copy",
        helpText:
          "**You are responsible for consent.** Text only people who agreed to receive messages from you. Numbers on your do-not-call list, including people who replied STOP, are refused. US numbers need an active 10DLC campaign or toll-free verification.",
      },
      {
        key: "user_number",
        label: "To Number",
        type: "string",
        required: true,
        helpText: "In E.164 form, for example `+14155550123`.",
      },
      {
        key: "agent_number",
        label: "From Number",
        type: "string",
        required: true,
        dynamic: "number_list.id.name",
        helpText: "One of your numbers that can text.",
      },
      {
        key: "agent_message",
        label: "Message",
        type: "text",
        required: true,
        helpText: "Up to 1,600 characters.",
      },
      {
        key: "objective",
        label: "Reply Instructions",
        type: "text",
        helpText:
          "How the agent should answer replies. Use this or a pathway, not both. With neither, the number's own SMS settings decide.",
      },
      {
        key: "pathway_id",
        label: "Reply Pathway",
        type: "string",
        dynamic: "pathway_list.id.name",
      },
      {
        key: "media_urls",
        label: "Media URLs",
        type: "string",
        list: true,
        helpText: "Up to 10 public links. Adding any sends an MMS.",
      },
      {
        key: "new_conversation",
        label: "Start a New Conversation",
        type: "boolean",
        helpText: "Close the open conversation with this person first.",
      },
      { key: "request_data", label: "Variables", dict: true },
      { key: "metadata", label: "Metadata", dict: true },
      fields.idempotencyKeyField,
    ],
    sample: {
      id: "0193b0a4-6f20-7b11-8c40-6d2e1f3a9b77",
      conversation_id: "0193b0a4-6f1e-7c3a-9a51-2f0d7c1e5b10",
      message_id: "0193b0a4-6f20-7b11-8c40-6d2e1f3a9b77",
      status: "queued",
      segments: 1,
    },
  },
};

const stopCall = {
  key: "stop_call",
  noun: "Call",
  display: {
    label: "Stop Call",
    description: "Cancels a call that is not answered yet, or hangs up a call in progress.",
  },
  operation: {
    perform: async (z, bundle) => {
      const { call_id } = bundle.inputData;
      const result = await callApi(z, bundle, {
        method: "POST",
        path: `/v1/calls/${encodeURIComponent(call_id)}/stop`,
      });
      return { id: call_id, call_id, ...result };
    },
    inputFields: [{ key: "call_id", label: "Call ID", type: "string", required: true }],
    sample: {
      id: "0193c5d2-7b1e-7a10-9a52-1f3b0d4e6a77",
      call_id: "0193c5d2-7b1e-7a10-9a52-1f3b0d4e6a77",
      status: "success",
      message: "Call stopped.",
    },
  },
};

const addToDnc = {
  key: "add_to_dnc",
  noun: "Do-Not-Call Entry",
  display: {
    label: "Add Number to Do-Not-Call List",
    description: "Stops your organization from calling or texting a number.",
  },
  operation: {
    perform: async (z, bundle) => {
      const { phone_number, reason, expires_at } = bundle.inputData;
      const created = await callApi(z, bundle, {
        method: "POST",
        path: "/v1/dnc",
        body: fields.compact({ phone_number, reason, expires_at }),
        idempotencyKey: idempotencyKey(bundle),
        allow: [409],
      });
      if (created) {
        return { ...created.data, already_listed: false };
      }
      // 409: the number is listed already. Return the entry that is there, with its own expiry.
      const { data } = await callApi(z, bundle, {
        path: "/v1/dnc",
        params: { phone: phone_number, limit: 1 },
      });
      if (!data[0]) {
        throw new z.errors.Error("The number could not be added. Try again.", "CONFLICT", 409);
      }
      return { ...data[0], already_listed: true };
    },
    inputFields: [
      {
        key: "phone_number",
        label: "Phone Number",
        type: "string",
        required: true,
        helpText: "In E.164 form, or 10 digits for a US number.",
      },
      { key: "reason", label: "Reason", type: "string", helpText: "Up to 500 characters." },
      {
        key: "expires_at",
        label: "Expires At",
        type: "datetime",
        helpText:
          "Empty blocks the number for good. A number that is already listed keeps its existing entry and expiry.",
      },
      fields.idempotencyKeyField,
    ],
    sample: {
      id: "0193c5da-6f70-7b91-8c2d-3e4f5a6b7c8d",
      phone_number: "+14155550123",
      reason: "Asked not to be called again.",
      source: "api",
      expires_at: null,
      already_listed: false,
    },
  },
};

const upsertMemory = {
  key: "upsert_memory",
  noun: "Contact Memory",
  display: {
    label: "Create or Update Contact Memory",
    description: "Finds or creates a contact's memory and adds what your agents should remember.",
  },
  operation: {
    perform: async (z, bundle) => {
      const input = bundle.inputData;
      const identifiers = fields.compact({
        phone_number: input.phone_number,
        email: input.email,
        external_id: input.external_id,
      });
      if (Object.keys(identifiers).length === 0) {
        throw new z.errors.Error(
          "Fill in a phone number, email or external ID.",
          "INVALID_INPUT",
          400,
        );
      }
      const key = idempotencyKey(bundle);
      const post = async (path, body, part) =>
        (
          await callApi(z, bundle, {
            method: "POST",
            path,
            body,
            idempotencyKey: `${key.slice(0, 240)}:${part}`,
          })
        ).data;
      let memory = await post(
        "/v1/memory",
        { ...identifiers, ...fields.compact({ name: input.name, persona_id: input.persona_id }) },
        "memory",
      );
      const path = `/v1/memory/${encodeURIComponent(memory.id)}`;
      if (Object.keys(input.facts ?? {}).length > 0) {
        memory = await post(`${path}/facts`, { set: input.facts }, "facts");
      }
      if (input.open_items?.length) {
        const add = input.open_items.map((text) => ({ text }));
        memory = await post(`${path}/open_items`, { add }, "open_items");
      }
      if (input.summary) {
        memory = await post(`${path}/summary`, { summary: input.summary }, "summary");
      }
      return memory;
    },
    inputFields: [
      {
        key: "phone_number",
        label: "Phone Number",
        type: "string",
        helpText: "At least one of phone number, email or external ID is needed.",
      },
      { key: "email", label: "Email", type: "string" },
      { key: "external_id", label: "External ID", type: "string" },
      {
        key: "name",
        label: "Name",
        type: "string",
        helpText: "Stored only when the contact has no name yet.",
      },
      {
        key: "facts",
        label: "Facts",
        dict: true,
        helpText:
          "For example `preferred_time` and `mornings`. An existing fact with the same name is replaced.",
      },
      {
        key: "open_items",
        label: "Open Items",
        type: "string",
        list: true,
        helpText: "Promised follow-ups to add.",
      },
      {
        key: "summary",
        label: "Summary",
        type: "text",
        helpText: "Replaces the whole summary, cut to 120 words. Empty leaves it as it is.",
      },
      {
        key: "persona_id",
        label: "Persona ID",
        type: "string",
        helpText: "Empty uses the memory shared by all agents.",
      },
      {
        ...fields.idempotencyKeyField,
        helpText: `${fields.idempotencyKeyField.helpText} Agents use memory only on calls where it is turned on.`,
      },
    ],
    sample: {
      id: "0193c5db-7081-7ca2-9d3e-4f5a6b7c8d9e",
      contact: {
        id: "0193c5db-7081-7ca2-9d3e-4f5a6b7c8d9f",
        phone_number: "+14155550123",
        name: "Jordan Lee",
      },
      enabled: true,
      facts: { preferred_time: "mornings" },
      summary: "",
      open_items: [],
    },
  },
};

module.exports = { addToDnc, sendSms, stopCall, upsertMemory };
