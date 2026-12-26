import app from "../../callmodal.app.mjs";

export default {
  key: "callmodal-stop-call",
  name: "Stop Call",
  description:
    "Cancel a call that is not answered yet, or hang up a call in progress. [See the documentation](https://docs.callmodal.com/api-reference/calls/)",
  version: "0.0.1",
  type: "action",
  annotations: { destructiveHint: true, openWorldHint: true, readOnlyHint: false },
  props: {
    app,
    callId: { propDefinition: [app, "callId"] },
  },
  async run({ $ }) {
    const response = await this.app.request({
      $,
      method: "POST",
      path: `/v1/calls/${encodeURIComponent(this.callId)}/stop`,
    });
    $.export("$summary", `Call ${this.callId} stopped`);
    return { call_id: this.callId, ...response };
  },
};
