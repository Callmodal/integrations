import app from "../../callmodal.app.mjs";
import { withoutTranscript } from "../../common/utils.mjs";

export default {
  key: "callmodal-get-call",
  name: "Get Call",
  description:
    "Get one call by its ID, without its transcript. [See the documentation](https://docs.callmodal.com/api-reference/calls/)",
  version: "0.0.1",
  type: "action",
  annotations: { destructiveHint: false, openWorldHint: true, readOnlyHint: true },
  props: {
    app,
    callId: { propDefinition: [app, "callId"] },
  },
  async run({ $ }) {
    const call = withoutTranscript(await this.app.getCall(this.callId, $));
    $.export("$summary", `Call ${this.callId} is ${call.status}`);
    return call;
  },
};
