"use strict";
const { callApi } = require("./lib/client");

const test = async (z, bundle) => {
  const { data } = await callApi(z, bundle, { path: "/v1/me" });
  return {
    org_id: data.org.id,
    org_name: data.org.name,
    key_prefix: data.api_key?.prefix ?? data.principal_type,
  };
};

module.exports = {
  type: "custom",
  test,
  connectionLabel: "{{org_name}} ({{key_prefix}})",
  fields: [
    {
      key: "apiKey",
      label: "API Key",
      type: "password",
      required: true,
      helpText:
        "Create a key in the CallModal dashboard under **Settings → API keys**. It needs the `org:read` scope for the connection test, plus the scopes of the steps you use. `cm_test_` keys cannot place live calls or send texts.",
    },
    {
      key: "webhookSecret",
      label: "Webhook Signing Secret",
      type: "password",
      required: false,
      helpText:
        "Your organization's `whsec_...` secret. When set, every instant trigger checks the signature of each event and refuses events that fail. When empty, instant triggers ignore the event's content and read the record from the CallModal API instead. The secret is shown once, when it is rotated.",
    },
  ],
};
