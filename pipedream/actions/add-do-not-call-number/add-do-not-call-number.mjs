import app from "../../callmodal.app.mjs";
import { compact } from "../../common/utils.mjs";

export default {
  key: "callmodal-add-do-not-call-number",
  name: "Add Do-Not-Call Number",
  description:
    "Stop your organization from calling or texting a number. [See the documentation](https://docs.callmodal.com/guides/compliance-tcpa/)",
  version: "0.0.1",
  type: "action",
  annotations: { destructiveHint: false, openWorldHint: true, readOnlyHint: false },
  props: {
    app,
    phoneNumber: { propDefinition: [app, "phoneNumber"] },
    reason: {
      type: "string",
      label: "Reason",
      description: "Up to 500 characters",
      optional: true,
    },
    expiresAt: {
      type: "string",
      label: "Expires At",
      description:
        "ISO 8601 time. Empty blocks the number for good. A number that is already listed keeps its existing entry and expiry.",
      optional: true,
    },
    idempotencyKey: { propDefinition: [app, "idempotencyKey"] },
  },
  async run({ $ }) {
    const created = await this.app.request({
      $,
      method: "POST",
      path: "/v1/dnc",
      idempotencyKey: this.app.keyOrNew(this.idempotencyKey),
      data: compact({
        phone_number: this.phoneNumber,
        reason: this.reason,
        expires_at: this.expiresAt,
      }),
      allow: [409],
    });
    if (created) {
      $.export("$summary", `${this.phoneNumber} added to the do-not-call list`);
      return { ...created.data, already_listed: false };
    }
    // 409: the number is listed already. Return the entry that is there, with its own expiry.
    const { data } = await this.app.request({
      $,
      path: "/v1/dnc",
      params: { phone: this.phoneNumber, limit: 1 },
    });
    if (!data[0]) {
      throw new Error("The number could not be added. Try again.");
    }
    $.export("$summary", `${this.phoneNumber} was already on the do-not-call list`);
    return { ...data[0], already_listed: true };
  },
};
