import app from "../../callmodal.app.mjs";

export default {
  key: "callmodal-get-transcript",
  name: "Get Transcript",
  description:
    "Get the transcript of a call. [See the documentation](https://docs.callmodal.com/api-reference/calls/)",
  version: "0.0.1",
  type: "action",
  annotations: { destructiveHint: false, openWorldHint: true, readOnlyHint: true },
  props: {
    app,
    callId: { propDefinition: [app, "callId"] },
  },
  async run({ $ }) {
    const transcript = await this.app.getTranscript(this.callId, $);
    $.export("$summary", `Transcript with ${transcript.transcripts.length} turns retrieved`);
    return transcript;
  },
};
