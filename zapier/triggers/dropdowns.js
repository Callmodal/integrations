"use strict";
/** Hidden triggers that fill the Pathway and phone number dropdowns. */
const { callApi } = require("../lib/client");

const pathwayList = {
  key: "pathway_list",
  noun: "Pathway",
  display: { label: "List Pathways", description: "Fills the Pathway dropdown.", hidden: true },
  operation: {
    type: "polling",
    canPaginate: true,
    perform: async (z, bundle) => {
      const cursor = bundle.meta.page ? await z.cursor.get() : undefined;
      if (bundle.meta.page && !cursor) {
        return [];
      }
      const { pathways, next_cursor } = await callApi(z, bundle, {
        path: "/v1/pathway",
        params: { limit: 100, ...(cursor && { cursor }) },
      });
      await z.cursor.set(next_cursor ?? "");
      return pathways.map(({ pathway_id, name }) => ({ id: pathway_id, name }));
    },
  },
};

const numberList = {
  key: "number_list",
  noun: "Phone Number",
  display: {
    label: "List Phone Numbers",
    description: "Fills the phone number dropdowns.",
    hidden: true,
  },
  operation: {
    type: "polling",
    perform: async (z, bundle) => {
      const { inbound_numbers } = await callApi(z, bundle, {
        path: "/v1/inbound",
        params: { limit: 1000 },
      });
      return inbound_numbers.map(({ phone_number, label }) => ({
        id: phone_number,
        name: label ? `${label} (${phone_number})` : phone_number,
      }));
    },
  },
};

module.exports = { numberList, pathwayList };
